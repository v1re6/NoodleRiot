/*
 * local.js: LOCAL MODE. The whole match runs in this browser tab; nothing here
 * touches the network. Also runs the bots-only fight behind the menus.
 *
 * LocalGame and OnlineGame (net.js) expose the same small interface, which is
 * all main.js needs: update(dt), view(), takeEvents(), info, plus callbacks.
 */
(function (NR) {
  'use strict';

  const { C } = NR;

  class LocalGame {
    /**
     * @param {Array} o.roster  match roster; humans also have { device, mouse }
     * @param {function} o.aimFrom  fighter snapshot -> screen position of its shoulder
     */
    constructor({ roster, rules, stage, aimFrom, onRound, onEnd }) {
      this.roster = roster;
      this.match = new NR.Match({ roster, rules, stage });
      this.info = this.match.info();
      this.aimFrom = aimFrom; this.onRound = onRound || (() => {}); this.onEnd = onEnd || (() => {});
      this.prev = this.cur = this.match.sim.snapshot();
      this.events = []; this.acc = 0; this.freeze = 0; this.slow = 0;
      this.paused = false; this.me = null;
    }

    update(dt) {
      if (this.paused || this.match.done) return;
      if (this.slow > 0) { this.slow -= dt; dt *= 0.35; } // slow motion on the deciding blow
      this.acc = Math.min(this.acc + dt, 120);
      while (this.acc >= C.DT && !this.match.done) {
        this.acc -= C.DT;
        if (this.freeze > 0) { this.freeze--; continue; } // a few frozen frames sell a heavy hit
        this.tick();
      }
    }

    tick() {
      const inputs = {};
      for (const r of this.roster) {
        if (r.bot) continue;
        const f = this.cur.f.find((q) => q.id === r.id);
        inputs[r.id] = NR.input.read(r.device, r.mouse && f ? this.aimFrom(f) : null);
      }
      if (!this.roster.every((r) => r.bot)) NR.input.endTick();

      const what = this.match.step(inputs);
      if (what === 'round') {
        this.info = this.match.info(); this.prev = this.cur = this.match.sim.snapshot(); this.events = [];
        this.onRound(this.info); return;
      }
      for (const e of this.match.sim.drainEvents()) {
        this.events.push(e);
        if (e.t === 'hit' && e.kb >= C.RAGDOLL_KB) this.freeze = 4;
        if (e.t === 'roundover') this.slow = 900;
      }
      this.prev = this.cur; this.cur = this.match.sim.snapshot();
      if (what === 'end') this.onEnd(this.match.done);
    }

    view() { return NR.lerpSnap(this.prev, this.cur, this.freeze ? 1 : this.acc / C.DT); }
    takeEvents() { const e = this.events; this.events = []; return e; }
    stop() {}
  }

  NR.LocalGame = LocalGame;
})(globalThis.NR);
