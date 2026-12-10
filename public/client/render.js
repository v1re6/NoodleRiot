/*
 * render.js: draws a snapshot. It does not care whether the snapshot came from a
 * local simulation or over the network.
 */
(function (NR) {
  'use strict';

  const { C, ST, art } = NR;
  const INK = art.INK, WHITE = '#fffaf0';
  const DISPLAY = '"Bowlby One", Impact, sans-serif', BODY = '"Barlow Semi Condensed", "Arial Narrow", sans-serif';

  class Renderer {
    constructor(canvas) {
      this.canvas = canvas; this.g = canvas.getContext('2d', { alpha: false });
      this.fx = new NR.Fx();
      this.cam = { x: C.W / 2, y: C.H / 2, z: 1 };
      this.backdrops = new Map();
      this.rigs = new Map();
      this.acc = 0; this.hurt = {};
      this.resize();
      addEventListener('resize', () => this.resize());
    }

    resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.vw = innerWidth; this.vh = innerHeight; this.dpr = dpr;
      this.canvas.width = Math.round(this.vw * dpr); this.canvas.height = Math.round(this.vh * dpr);
      this.fit = Math.min(this.vw / C.W, this.vh / C.H);
      this.backdrops.clear();
    }

    /** Stage art is painted once into an offscreen canvas and then just copied. */
    backdrop(id) {
      let b = this.backdrops.get(id);
      if (!b) {
        // Large enough to cover any window shape at full zoom-out.
        const scale = Math.min(1.6, this.fit * this.dpr * 1.12);
        const mx = Math.min(650, Math.max(0, (this.vw / this.fit - C.W) / 2) + 90), my = Math.min(650, Math.max(0, (this.vh / this.fit - C.H) / 2) + 90);
        const c = document.createElement('canvas');
        c.width = Math.ceil((C.W + mx * 2) * scale); c.height = Math.ceil((C.H + my * 2) * scale);
        const g = c.getContext('2d', { alpha: false });
        g.scale(scale, scale); g.translate(mx, my);
        art.stageBackdrop(g, id);
        b = { c, x: -mx, y: -my, w: C.W + mx * 2, h: C.H + my * 2 };
        if (this.backdrops.size > 2) this.backdrops.clear();
        this.backdrops.set(id, b);
      }
      return b;
    }

    /** Forget figures and effects, e.g. at the start of a round. */
    reset() { this.rigs.clear(); this.fx.clear(); this.hurt = {}; this.cam = { x: C.W / 2, y: C.H / 2, z: 1 }; this.lastTick = 0; }

    toScreen(x, y) { const s = this.fit * this.cam.z; return { x: (x - this.cam.x) * s + this.vw / 2 - (this.shift || 0), y: (y - this.cam.y) * s + this.vh / 2 }; }

    handleEvents(events, info) {
      const ctx = { color: (id) => NR.skinColor(NR.rosterSkin(info.roster.find((r) => r.id === id))), rig: (id) => this.rigs.get(id) };
      for (const e of events) {
        this.fx.event(e, ctx);
        if (e.t === 'hit') this.hurt[e.id] = 80;
      }
    }

    /**
     * @param {object} snap  snapshot to draw
     * @param {object} info  match info: stage, roster, rules, wins, round
     * @param {object} o     { dt (ms), hud, me (own fighter id online), shift (px, menu layout), frozen }
     */
    draw(snap, info, o) {
      const g = this.g, stage = NR.STAGES[info.stage], tick = snap.tick;
      for (const f of snap.f) { const r = info.roster.find((q) => q.id === f.id); f.slot = r ? r.slot : 0; f.skin = NR.rosterSkin(r); }
      const planks = stage.planks.map((def, i) => ({ def, w: def.w, shake: Math.max(0, snap.pl[i]), gone: snap.pl[i] < 0, ...NR.plankAt(def, tick) }));
      const world = { solids: stage.solids.map(([x, y, w, h]) => ({ x, y, w, h })), planks };

      // Limbs and particles run at the simulation's 60 Hz whatever the display does.
      if (!o.frozen) this.acc = Math.min(this.acc + o.dt, 100);
      while (this.acc >= C.DT) {
        this.acc -= C.DT;
        for (const f of snap.f) {
          if (f.st === ST.GONE) { this.rigs.delete(f.id); continue; }
          if (!this.rigs.has(f.id)) this.rigs.set(f.id, new NR.Rig(f));
          this.rigs.get(f.id).step(f, world);
          if (this.hurt[f.id] > 0) this.hurt[f.id]--;
        }
        this.fx.step();
        this.stepCamera(snap);
      }

      this.shift = o.shift || 0;
      const shake = NR.settings.shake ? this.fx.shake : 0;
      const s = this.fit * this.cam.z * this.dpr;
      const ox = (Math.random() - 0.5) * shake, oy = (Math.random() - 0.5) * shake;
      g.setTransform(s, 0, 0, s, (this.vw / 2 - this.shift) * this.dpr - (this.cam.x + ox) * s, (this.vh / 2) * this.dpr - (this.cam.y + oy) * s);
      const b = this.backdrop(info.stage);
      if (this.shift) { g.fillStyle = INK; g.fillRect(-3000, -3000, 8000, 8000); }
      g.drawImage(b.c, b.x, b.y, b.w, b.h);

      art.belts(g, stage, tick);
      for (const h of stage.hazards) art.hazardBack(g, h, tick);
      for (const p of planks) if (!p.gone) art.plank(g, info.stage, p, tick);
      for (const p of snap.p) art.prop(g, p);
      for (const i of snap.i) art.item(g, i);
      for (const pass of [ST.DEAD, ST.ACTIVE]) for (const f of snap.f) {
        const rig = this.rigs.get(f.id);
        if (!rig || (f.st === ST.DEAD) !== (pass === ST.DEAD)) continue;
        // The capsule moves every frame but limbs only every tick; carry them along.
        g.save(); g.translate(NR.clamp(f.x - rig.bx, -40, 40), NR.clamp(f.y - rig.by, -40, 40));
        art.fighter(g, f, rig, tick); g.restore();
      }
      for (const q of snap.b) art.shot(g, q, tick);
      for (const h of stage.hazards) art.hazardFront(g, h, tick);
      this.fx.draw(g);
      if (o.hud) this.tags(g, snap, info, o);
      this.fx.drawTexts(g);

      g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      if (o.hud) { this.hud(g, snap, info); this.banner(g, snap, info); }
      this.sounds(tick, o);
    }

    /** Gently frame whoever is still fighting. */
    stepCamera(snap) {
      let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
      for (const f of snap.f) if (f.st < ST.DEAD) { x0 = Math.min(x0, f.x); x1 = Math.max(x1, f.x); y0 = Math.min(y0, f.y); y1 = Math.max(y1, f.y); }
      if (x1 < x0) { x0 = 400; x1 = 1200; y0 = 250; y1 = 650; }
      const want = NR.clamp(Math.min(C.W / (x1 - x0 + 760), C.H / (y1 - y0 + 520)), 1, 1.28);
      const c = this.cam;
      c.z += (want - c.z) * 0.035;
      // Never show past the stage unless the window shape demands it.
      const halfW = Math.min(C.W / 2, this.vw / this.fit / c.z / 2), halfH = Math.min(C.H / 2, this.vh / this.fit / c.z / 2);
      c.x += (NR.clamp((x0 + x1) / 2, halfW, C.W - halfW) - c.x) * 0.06;
      c.y += (NR.clamp((y0 + y1) / 2 - 20, halfH, C.H - halfH) - c.y) * 0.06;
      c.x = NR.clamp(c.x, halfW, C.W - halfW); c.y = NR.clamp(c.y, halfH, C.H - halfH);
    }

    /** Names at the start, health while being hit, and arrows for anyone off screen. */
    tags(g, snap, info, o) {
      g.textAlign = 'center'; g.lineJoin = 'round';
      for (const f of snap.f) {
        if (f.st >= ST.DEAD) continue;
        const color = NR.skinColor(f.skin), r = info.roster.find((q) => q.id === f.id);
        const top = f.y - 62;
        if (snap.tick < C.COUNTDOWN + 60 || f.inv) {
          g.font = `700 21px ${BODY}`; g.lineWidth = 6; g.strokeStyle = INK; g.strokeText(r.name, f.x, top); g.fillStyle = WHITE; g.fillText(r.name, f.x, top);
        } else if (this.hurt[f.id] > 0) {
          g.fillStyle = INK; g.fillRect(f.x - 29, top - 4, 58, 11); g.fillStyle = color; g.fillRect(f.x - 26, top - 1, 52 * (f.hp / 100), 5);
        } else if (o.me === f.id) {
          g.fillStyle = color; g.strokeStyle = INK; g.lineWidth = 5; g.beginPath(); g.moveTo(f.x - 8, top - 4); g.lineTo(f.x + 8, top - 4); g.lineTo(f.x, top + 6); g.closePath(); g.stroke(); g.fill();
        }
        if (f.y < -40 || f.x < -20 || f.x > C.W + 20) {
          const x = NR.clamp(f.x, 40, C.W - 40), y = NR.clamp(f.y, 120, C.H - 40);
          art.portrait(g, f.skin, x, y, 1.3);
        }
      }
    }

    hud(g, snap, info) {
      const k = NR.clamp(this.vw / 1280, 0.55, 1.35), w = 236 * k, h = 58 * k, gap = 12 * k;
      let x = (this.vw - info.roster.length * (w + gap) + gap) / 2;
      const y = 14 * k;
      for (const r of [...info.roster].sort((a, b) => a.slot - b.slot)) {
        const f = snap.f.find((q) => q.id === r.id), skin = NR.rosterSkin(r), color = NR.skinColor(skin);
        if (!f) continue;
        const out = f.st >= ST.DEAD && !(info.rules.mode === 'lives' && f.lv > 0);
        g.globalAlpha = out ? 0.5 : 1;
        g.fillStyle = INK; g.fillRect(x, y, w, h);
        g.fillStyle = color; g.fillRect(x, y, 7 * k, h);
        art.portrait(g, skin, x + 35 * k, y + 32 * k, 1.12 * k);
        const tx = x + 64 * k;
        g.textAlign = 'left'; g.fillStyle = WHITE; g.font = `700 ${16 * k}px ${BODY}`;
        g.fillText(clip(g, r.name, 92 * k), tx, y + 19 * k);
        // Round wins or lives
        g.textAlign = 'right';
        const n = info.rules.mode === 'lives' ? f.lv : info.wins[r.id] || 0, max = info.rules.target;
        if (max <= 5) for (let i = 0; i < max; i++) {
          g.beginPath(); g.arc(x + w - (13 + i * 14) * k, y + 14 * k, 4.6 * k, 0, 7);
          const on = info.rules.mode === 'lives' ? i < n : i >= max - n;
          g.fillStyle = on ? '#ffc21a' : '#4a4157'; g.fill();
        } else { g.fillStyle = '#ffc21a'; g.font = `700 ${15 * k}px ${BODY}`; g.fillText(info.rules.mode === 'lives' ? `×${n}` : `${n}/${max}`, x + w - 9 * k, y + 19 * k); }
        // Health
        const bw = w - 74 * k;
        g.fillStyle = '#3a3147'; g.fillRect(tx, y + 25 * k, bw, 11 * k);
        this.trail = this.trail || {};
        const t = this.trail[r.id] = Math.max(f.hp, NR.lerp(this.trail[r.id] === undefined ? f.hp : this.trail[r.id], f.hp, 0.05));
        g.fillStyle = WHITE; g.fillRect(tx, y + 25 * k, (bw * t) / 100, 11 * k);
        g.fillStyle = color; g.fillRect(tx, y + 25 * k, (bw * f.hp) / 100, 11 * k);
        // Weapon
        g.textAlign = 'left'; g.font = `500 ${14 * k}px ${BODY}`; g.fillStyle = '#c9bfd6';
        const wp = NR.WEAPONS[f.w];
        g.fillText(out ? 'Out' : wp ? `${wp.name}${wp.kind === 'gun' ? (f.am > 0 ? `  ${f.am}` : '  empty') : ''}` : 'Fists', tx, y + 51 * k);
        g.globalAlpha = 1;
        x += w + gap;
      }
    }

    banner(g, snap, info) {
      const t = snap.tick, k = NR.clamp(this.vw / 1280, 0.45, 1.5);
      let big = null, small = null, age = 0, color = WHITE;
      if (t < 62) { age = t; big = info.rules.mode === 'lives' ? 'Last one standing' : `Round ${info.round}`; small = NR.STAGES[info.stage].name + '. ' + NR.STAGES[info.stage].blurb; }
      else if (t < C.COUNTDOWN) { age = t - 62; big = 'Ready'; }
      else if (t < C.COUNTDOWN + 42) { age = t - C.COUNTDOWN; big = 'Fight!'; color = '#ffc21a'; }
      const ot = info.rules.mode === 'rounds' ? C.OVERTIME : C.OVERTIME * 4;
      if (!snap.over && t > ot && t < ot + 130) { age = t - ot; big = 'Overtime'; small = 'Everyone is losing health. Finish it.'; color = '#ff4b3e'; }
      if (snap.over) {
        this.overAt = this.overAt && this.overAt <= t ? this.overAt : t; age = t - this.overAt;
        const r = info.roster.find((q) => q.id === snap.win);
        big = r ? `${r.name} wins` : 'Draw'; color = r ? NR.skinColor(NR.rosterSkin(r)) : WHITE;
        small = r ? (info.rules.mode === 'rounds' ? 'Takes the round' : 'Last one standing') : 'Nobody takes the round';
      } else this.overAt = 0;
      if (!big) return;
      const pop = age < 9 ? 1.5 - age * 0.055 : 1, cy = this.vh * 0.36;
      g.save(); g.translate(this.vw / 2, cy); g.scale(pop, pop);
      g.textAlign = 'center'; g.lineJoin = 'round';
      let size = 92 * k; g.font = `${size}px ${DISPLAY}`;
      const wide = g.measureText(big).width; if (wide > this.vw * 0.86) { size *= (this.vw * 0.86) / wide; g.font = `${size}px ${DISPLAY}`; }
      g.lineWidth = 20 * k; g.strokeStyle = INK; g.strokeText(big, 0, 0); g.fillStyle = color; g.fillText(big, 0, 0);
      if (small) { g.font = `700 ${27 * k}px ${BODY}`; g.lineWidth = 8 * k; g.strokeText(small, 0, 44 * k); g.fillStyle = WHITE; g.fillText(small, 0, 44 * k); }
      g.restore();
    }

    sounds(tick, o) {
      const was = this.lastTick || 0; this.lastTick = tick;
      if (!o.hud || tick < was) return;
      for (const [at, name] of [[2, 'tick'], [62, 'tick'], [C.COUNTDOWN, 'go']]) if (was < at && tick >= at) NR.audio.play(name);
    }
  }

  function clip(g, s, w) {
    if (g.measureText(s).width <= w) return s;
    while (s.length > 1 && g.measureText(s + '…').width > w) s = s.slice(0, -1);
    return s + '…';
  }

  NR.Renderer = Renderer;
})(globalThis.NR);
