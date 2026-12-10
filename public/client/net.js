/*
 * net.js: ONLINE MODE, client side. The host's server.js runs the real match;
 * this file sends inputs and turns what comes back into smooth motion.
 *
 *   Other players   are drawn slightly in the past, blended between the two
 *                   snapshots either side of that moment (interpolation).
 *   Your fighter    is simulated here immediately with the same code the server
 *                   uses (prediction). Each snapshot says which of your inputs
 *                   the server has applied; we rewind to its answer and replay
 *                   the rest, then blend away whatever small difference remains.
 *   Your melee hits are checked by the server against where opponents were on
 *                   your screen (lag compensation; see Sim.hullHit).
 */
(function (NR) {
  'use strict';

  const { C, ST } = NR;
  const { Body, Bodies, Composite } = globalThis.Matter;

  /** "192.168.1.5", "host:4000" or "https://tunnel.example" -> WebSocket URL, or null. */
  NR.serverUrl = (text, port) => {
    let s = String(text || '').trim();
    if (!s) return null;
    const secure = /^(https|wss):/i.test(s), schemed = /^[a-z]+:\/\//i.test(s);
    s = s.replace(/^[a-z]+:\/\//i, '').replace(/[/?#].*$/, '');
    if (!/:\d+$/.test(s) && !(schemed && secure)) s += ':' + (Number(port) || 3000);
    try { return new URL((secure ? 'wss://' : 'ws://') + s + '/play').href; } catch (e) { return null; }
  };

  class Connection {
    /**
     * @param {object} on    handlers: welcome, lobby, round, snap, end, error, closed
     * @param {object} skin  how this player wants to look (the server cleans it)
     */
    constructor(url, name, on, skin) {
      this.on = on; this.id = null; this.ping = 0; this.open = false;
      const ws = this.ws = new WebSocket(url);
      this.timer = setTimeout(() => { if (!this.open) this.fail('No answer from that address. Check that the host is running and the port is open.'); }, 8000);
      ws.onopen = () => this.send({ t: 'hello', v: NR.PROTOCOL, name, skin: skin || null });
      ws.onclose = () => this.fail(this.open ? 'Lost connection to the host.' : 'Could not connect. Check the address and that the host is running.');
      ws.onmessage = (ev) => this.receive(JSON.parse(ev.data));
    }
    send(o) { if (this.ws.readyState === 1) this.ws.send(JSON.stringify(o)); }
    receive(d) {
      if (d.t === 's') { if (this.on.snap) this.on.snap(d); return; }
      if (d.t === 'welcome') {
        this.open = true; this.id = d.id; clearTimeout(this.timer);
        this.pinger = setInterval(() => this.send({ t: 'ping', c: performance.now() }), 1000);
      }
      if (d.t === 'pong') { const ms = performance.now() - d.c; this.ping = this.ping ? this.ping * 0.7 + ms * 0.3 : ms; this.send({ t: 'rtt', ms: Math.round(this.ping) }); return; }
      if (d.t === 'error') { this.fail(d.msg); return; }
      if (this.on[d.t]) this.on[d.t](d);
    }
    fail(msg) { if (this.dead) return; this.close(); if (this.on.closed) this.on.closed(msg); }
    close() { this.dead = true; clearTimeout(this.timer); clearInterval(this.pinger); this.ws.onclose = this.ws.onmessage = null; this.ws.close(); }
  }
  NR.Connection = Connection;

  class OnlineGame {
    constructor({ conn, aimFrom, onRound }) {
      this.conn = conn; this.aimFrom = aimFrom; this.onRound = onRound;
      this.info = null; this.paused = false;
    }

    /** The server has started a round. */
    startRound(d) {
      this.info = d.info;
      this.roundId = d.round;
      this.me = d.info.roster.some((r) => r.id === this.conn.id && !r.bot) ? this.conn.id : null;
      this.snaps = []; this.pending = []; this.events = []; this.later = [];
      this.seq = d.seq || 0; this.renderTick = 0; this.delay = 5; this.jitter = 0; this.acc = 0;
      this.err = { x: 0, y: 0 }; this.predicting = false; this.shown = null; this.ownPrev = this.ownCur = null;
      this.pred = null;
      if (this.me !== null) {
        const own = d.info.roster.filter((r) => r.id === this.me);
        this.pred = new NR.Sim({ stage: d.info.stage, roster: own, rules: d.info.rules, authoritative: false });
        this.predProps = new Map();
      }
      this.onRound(d.info);
    }

    /** A snapshot has arrived. */
    onSnap(d) {
      if (!this.info || d.r !== this.roundId) return;
      const snap = NR.unpackSnap(d.d), now = performance.now();
      if (this.snaps.length) {
        // Track how unevenly snapshots arrive and buffer just enough to hide it.
        const last = this.snaps[this.snaps.length - 1];
        const late = Math.abs((now - this.lastAt) - (snap.tick - last.tick) * C.DT) / C.DT;
        this.jitter = NR.lerp(this.jitter, late, 0.08);
        this.delay = NR.lerp(this.delay, NR.clamp(3 + this.jitter * 2.2, 3.5, 14), 0.05);
      } else this.renderTick = snap.tick - this.delay;
      this.lastAt = now;
      this.snaps.push(snap);
      if (this.snaps.length > 40) this.snaps.shift();
      for (const e of d.e || []) this.later.push({ tick: snap.tick, e });
      if (this.pred && d.me) this.reconcile(snap, d);
    }

    /** Adopt the server's version of our fighter, then replay unconfirmed inputs. */
    reconcile(snap, d) {
      const sim = this.pred, old = this.ownCur;
      this.pending = this.pending.filter((p) => p.s > d.a);
      this.canPredict = d.me[5] === ST.ACTIVE;
      if (!this.canPredict) return;

      sim.tick = snap.tick;
      snap.pl.forEach((v, i) => { sim.planks[i].gone = v < 0 ? 4 : 0; sim.planks[i].shake = Math.max(0, v); });
      this.syncProps(snap);
      const f = sim.fighter(this.me);
      sim.importOwn(this.me, d.me);
      const own = snap.f.find((q) => q.id === this.me);
      sim.nearItem = snap.i.some((i) => Math.hypot(i.x - own.x, (i.y - own.y) * 0.8) < 62);
      for (const p of this.pending) sim.step({ [this.me]: p });
      sim.drainEvents(); // already played when first predicted

      this.ownCur = sim.snapshot().f[0];
      if (old && this.ownPrev) {
        const dx = this.ownCur.x - old.x, dy = this.ownCur.y - old.y;
        this.ownPrev = Object.assign({}, this.ownPrev, { x: this.ownPrev.x + dx, y: this.ownPrev.y + dy });
        if (Math.abs(dx) + Math.abs(dy) > 160) this.err = { x: 0, y: 0 }; else { this.err.x -= dx; this.err.y -= dy; }
      } else this.ownPrev = this.ownCur;
      f.rewind = 0;
    }

    /** Crates are solid, so prediction needs them, as fixed obstacles where last seen. */
    syncProps(snap) {
      const seen = new Set();
      for (const p of snap.p) {
        seen.add(p.id);
        let b = this.predProps.get(p.id);
        if (!b) {
          const s = NR.PROPS[p.k].size;
          b = Bodies.rectangle(p.x, p.y, s, s, { isStatic: true, collisionFilter: { category: 8, mask: 0xffff } });
          this.predProps.set(p.id, b); Composite.add(this.pred.world, b);
        }
        Body.setPosition(b, p); Body.setAngle(b, p.a);
      }
      for (const [id, b] of this.predProps) if (!seen.has(id)) { Composite.remove(this.pred.world, b); this.predProps.delete(id); }
    }

    update(dt) {
      if (!this.info || !this.snaps.length) return;
      // Advance the interpolation clock, steering it toward "delay" ticks behind the server.
      const serverNow = this.snaps[this.snaps.length - 1].tick + Math.min(12, (performance.now() - this.lastAt) / C.DT);
      this.renderTick += dt / C.DT;
      const off = serverNow - this.delay - this.renderTick;
      if (Math.abs(off) > 40) this.renderTick += off; else this.renderTick += off * 0.06;

      this.acc = Math.min(this.acc + dt, 150);
      while (this.acc >= C.DT) { this.acc -= C.DT; this.tick(); }

      while (this.later.length && this.later[0].tick <= this.renderTick) {
        const { e } = this.later.shift();
        const predicted = e.id === this.me && this.me !== null && ['jump', 'land', 'swing', 'shot'].includes(e.t);
        if (!predicted) this.events.push(e);
      }
    }

    tick() {
      if (this.me === null) return;
      const at = this.shown || { x: 800, y: 450 };
      const inp = this.paused ? { m: 0, a: null } : NR.input.readAny(this.aimFrom(at));
      NR.input.endTick();
      if (inp.a !== null) inp.a = Math.round(inp.a * 1000) / 1000;
      const frame = { s: ++this.seq, m: inp.m, a: inp.a };
      this.conn.send({ t: 'i', s: frame.s, m: frame.m, a: frame.a, v: Math.round(this.renderTick) });
      this.pending.push(frame);
      if (this.pending.length > 90) this.pending.shift();
      this.err.x *= 0.86; this.err.y *= 0.86;
      if (this.canPredict && this.ownCur) {
        this.pred.step({ [this.me]: frame });
        this.events.push(...this.pred.drainEvents());
        this.ownPrev = this.ownCur; this.ownCur = this.pred.snapshot().f[0];
      }
    }

    view() {
      const s = this.snaps;
      if (!s || !s.length) return null;
      let b = s.findIndex((q) => q.tick >= this.renderTick);
      if (b < 0) b = s.length - 1;
      const a = Math.max(0, b - 1), span = s[b].tick - s[a].tick;
      let v = NR.lerpSnap(s[a], s[b], span ? NR.clamp((this.renderTick - s[a].tick) / span, 0, 1) : 1);
      v = Object.assign({}, v, { f: v.f.map((f) => Object.assign({}, f)) });
      if (this.me === null) return v;

      const i = v.f.findIndex((f) => f.id === this.me);
      if (i < 0) return v;
      const use = !!(this.canPredict && this.ownCur && v.f[i].st !== ST.GONE);
      if (use) {
        const t = this.acc / C.DT, p = this.ownPrev, c = this.ownCur, srv = v.f[i];
        v.f[i] = Object.assign({}, c, { x: NR.lerp(p.x, c.x, t), y: NR.lerp(p.y, c.y, t), hp: srv.hp, lv: srv.lv, inv: srv.inv, fu: srv.fu });
      }
      // Switching between predicted and interpolated: carry the gap over and let it decay.
      if (use !== this.predicting) {
        this.predicting = use;
        if (this.shown) {
          this.err = { x: this.shown.x - v.f[i].x, y: this.shown.y - v.f[i].y };
          if (Math.abs(this.err.x) + Math.abs(this.err.y) > 220) this.err = { x: 0, y: 0 };
        }
      }
      v.f[i].x += this.err.x; v.f[i].y += this.err.y;
      this.shown = v.f[i];
      return v;
    }

    takeEvents() { const e = this.events || []; this.events = []; return e; }
    stop() {}
  }

  NR.OnlineGame = OnlineGame;
})(globalThis.NR);
