/*
 * ai.js: computer opponents.
 *
 * A bot produces the same input frame a human does, { m: buttons, a: aim }, and
 * has no other way to affect the game. Each tick it
 *   1. (every few ticks) picks a goal: an enemy, or a weapon to go and fetch,
 *   2. finds a route over the platforms with a breadth-first search,
 *   3. steers along it, staying clear of ledges and hazards,
 *   4. attacks when its current weapon would plausibly connect.
 */
(function (NR) {
  'use strict';

  const C = NR.C, ST = NR.ST, BTN = NR.BTN;

  NR.SKILLS = {
    easy:   { label: 'Easy',   react: 26, aimErr: 0.22, swing: 0.10, trigger: 0.05, lead: 0 },
    normal: { label: 'Normal', react: 14, aimErr: 0.10, swing: 0.22, trigger: 0.14, lead: 0.5 },
    hard:   { label: 'Hard',   react: 7,  aimErr: 0.04, swing: 0.45, trigger: 0.35, lead: 0.9 }
  };

  class Bot {
    constructor(id, skill, seed) {
      this.id = id;
      this.s = NR.SKILLS[skill] || NR.SKILLS.normal;
      this.rand = NR.rng(seed);
      this.aim = 0; this.err = 0;
      this.target = null; this.goal = null; this.dest = null;
      this.wait = Math.floor(this.rand() * 10);
      this.jumpHold = 0; this.strafe = 1; this.stuck = 0; this.lastX = 0;
    }

    /** @returns {{m:number, a:number}} this tick's input */
    think(sim) {
      const f = sim.fighter(this.id);
      if (!f || f.st !== ST.ACTIVE || sim.locked) return { m: 0, a: f ? f.aim : 0 };
      if (--this.wait <= 0) { this.wait = this.s.react; this.decide(sim, f); }

      let m = this.steer(sim, f);
      m |= this.fight(sim, f, m);
      // Jump is a press, so hold it for a moment and then let go.
      if (m & BTN.U) { if (this.jumpHold <= 0) this.jumpHold = 18; }
      if (this.jumpHold > 0) { this.jumpHold--; if (this.jumpHold > 1) m |= BTN.U; else m &= ~BTN.U; }
      return { m, a: this.aim };
    }

    decide(sim, f) {
      const p = f.body.position;
      const foes = sim.fighters.filter((o) => o !== f && o.st < ST.DEAD);
      const cost = (o) => Math.hypot(o.body.position.x - p.x, (o.body.position.y - p.y) * 1.6);
      foes.sort((a, b) => cost(a) - cost(b));
      this.target = foes[0] || null;
      this.err = (this.rand() - 0.5) * 2 * this.s.aimErr;
      if (this.rand() < 0.25) this.strafe = -this.strafe;

      // Unarmed? Go shopping, unless a fight is already on top of us.
      this.goal = null;
      const w = NR.WEAPONS[f.weapon];
      if (!w && !(this.target && cost(this.target) < 90)) {
        let best = 750;
        for (const it of sim.items) {
          if (it.fuse || it.ammo <= 0 || it.chute && it.body.position.y < 150) continue;
          const d = cost(it);
          if (d < best && this.under(sim, it.body.position.x, it.body.position.y)) { best = d; this.goal = it; }
        }
      }
    }

    // ------------------------------------------------------------- navigation

    /** Every surface that can be stood on right now. */
    surfaces(sim) {
      if (sim.navTick === sim.tick) return sim.nav;
      const out = [];
      for (const s of sim.solids) out.push({ x0: s.x, x1: s.x + s.w, y: s.y, thin: false });
      for (const p of sim.planks) out.push({ x0: p.x, x1: p.x + p.w, y: p.y, thin: true, off: p.gone > 0 });
      for (const h of sim.stage.hazards) if (h.type === 'lava') {
        const soon = Math.min(NR.hazardAt(h, sim.tick).y, NR.hazardAt(h, sim.tick + 50).y, NR.hazardAt(h, sim.tick + 100).y);
        for (const s of out) if (s.y > soon - 26) s.hot = true;
      }
      sim.nav = out; sim.navTick = sim.tick; // shared between all bots this tick
      return out;
    }

    /** The surface directly below a point. */
    under(sim, x, y) {
      let best = null;
      for (const s of this.surfaces(sim)) if (!s.off && x > s.x0 - 12 && x < s.x1 + 12 && s.y >= y - 8 && (!best || s.y < best.y)) best = s;
      return best;
    }

    canReach(sim, a, b) {
      const up = a.y - b.y;
      const lift = (C.JUMP * C.JUMP) / (2 * sim.gravity) - 12;
      if (up > lift) return false;
      const gap = Math.max(0, b.x0 - a.x1, a.x0 - b.x1);
      if (!b.thin && up > 10 && gap === 0) return a.x0 < b.x0 - 30 || a.x1 > b.x1 + 30;
      const air = (C.JUMP / sim.gravity) * C.RUN; // distance covered on the way up
      return gap < air * (up > 0 ? 1.75 - up / lift : 1.75) * 0.85;
    }

    /** First hop on the shortest route from surface a to surface b. */
    route(sim, a, b) {
      const all = this.surfaces(sim), from = new Map([[a, null]]), queue = [a];
      while (queue.length) {
        const s = queue.shift();
        if (s === b) {
          let hop = s;
          while (from.get(hop) && from.get(hop) !== a) hop = from.get(hop);
          return hop;
        }
        for (const n of all) if (!n.off && !from.has(n) && (!n.hot || n === b && a.hot) && this.canReach(sim, s, n)) { from.set(n, s); queue.push(n); }
      }
      return null;
    }

    nearestSafe(sim, f) {
      const p = f.body.position;
      let best = null, bd = Infinity;
      for (const s of this.surfaces(sim)) {
        if (s.off || s.hot) continue;
        const dx = Math.max(0, s.x0 - p.x, p.x - s.x1), dy = s.y - p.y;
        const d = dx + (dy < 0 ? -dy * 2.2 : dy * 0.5);
        if (d < bd) { bd = d; best = s; }
      }
      return best;
    }

    steer(sim, f) {
      const p = f.body.position, feet = p.y + C.HULL_H / 2, v = f.body.velocity;
      const right = (dx) => (dx > 7 ? BTN.R : dx < -7 ? BTN.L : 0);
      const here = f.ground ? this.under(sim, p.x, feet - 4) : null;

      // In the air: drift to wherever we meant to land.
      if (!here) {
        let d = this.dest;
        if (!d || d.off || (v.y > 0 && feet > d.y + 12)) {
          d = this.under(sim, p.x, feet);
          if (!d || d.hot) d = this.nearestSafe(sim, f);
        }
        if (!d) return 0;
        const x = NR.clamp(p.x, d.x0 + 22, d.x1 - 22);
        let m = right(x - p.x);
        if (f.wallT > 0 && feet > d.y - 10 && v.y > -2) m |= BTN.U; // wall jump back up
        return m;
      }

      // Pick a destination point and, if it is on another surface, the next hop.
      let gx = C.W / 2, goalS = null, keep = 0;
      if (here.hot) goalS = this.nearestSafe(sim, f);
      else if (this.goal && sim.items.includes(this.goal)) {
        const q = this.goal.body.position; gx = q.x; goalS = this.under(sim, q.x, q.y);
      } else if (this.target) {
        const q = this.target.body.position;
        gx = q.x; goalS = this.under(sim, q.x, q.y);
        const w = NR.WEAPONS[f.weapon || 'fists'];
        keep = w.kind === 'melee' ? w.reach * 0.6 : w.kind === 'bomb' ? 280 : 250;
      }
      if (!goalS) { goalS = here; gx = NR.clamp(gx, here.x0 + 40, here.x1 - 40); }

      let m = 0;
      this.dest = here;
      if (goalS === here) {
        const dx = gx - p.x;
        if (Math.abs(dx) > keep + 20) m = right(dx);
        else if (keep > 100) m = Math.abs(dx) < keep - 90 ? right(-dx) : this.strafe > 0 ? BTN.R : BTN.L;
        // A hop now and then makes bots harder to line up.
        if (this.rand() < 0.006) m |= BTN.U;
      } else {
        const hop = this.route(sim, here, goalS);
        if (hop && hop !== here) m = this.takeHop(p, here, hop, right);
        else if (Math.abs(gx - p.x) > 40) m = right(gx - p.x);
      }

      const jumping = m & BTN.U;
      if (!jumping) m = this.mindLedge(p, v, here, m, sim.stage.ice ? 16 : 7);
      m = this.avoidHazards(sim, f, m);

      // Pressing against something without moving: jump over it.
      if (m & (BTN.L | BTN.R) && Math.abs(p.x - this.lastX) < 0.8) this.stuck++; else this.stuck = 0;
      this.lastX = p.x;
      if (this.stuck > 8) { m |= BTN.U; this.stuck = 0; }
      return m;
    }

    /** Buttons that lead from surface `a` toward neighbouring surface `b`. */
    takeHop(p, a, b, right) {
      this.dest = b;
      const lo = Math.max(a.x0, b.x0), hi = Math.min(a.x1, b.x1);
      if (b.y < a.y - 10) { // up
        if (b.thin && hi - lo > 30) {
          const x = NR.clamp(p.x, lo + 16, hi - 16);
          return Math.abs(x - p.x) < 12 ? BTN.U : right(x - p.x);
        }
        // Not overhead: run to the near edge and leap.
        const side = (b.x0 + b.x1) / 2 > (a.x0 + a.x1) / 2 ? 1 : -1;
        const edge = side > 0 ? Math.min(a.x1 - 16, b.x0 - 18) : Math.max(a.x0 + 16, b.x1 + 18);
        if ((edge - p.x) * side < 26) return BTN.U | (side > 0 ? BTN.R : BTN.L);
        return right(edge - p.x);
      }
      // down or level
      if (a.thin && hi - lo > 30 && b.y > a.y + 10) {
        const x = NR.clamp(p.x, lo + 14, hi - 14);
        return Math.abs(x - p.x) < 12 ? BTN.D : right(x - p.x);
      }
      const side = (b.x0 + b.x1) / 2 > p.x ? 1 : -1;
      const edge = side > 0 ? a.x1 : a.x0, gap = side > 0 ? b.x0 - a.x1 : a.x0 - b.x1;
      let m = side > 0 ? BTN.R : BTN.L;
      if (gap > 20 && (edge - p.x) * side < 30) m |= BTN.U;
      return m;
    }

    /** Do not walk off the edge unless the next surface is that way. */
    mindLedge(p, v, here, m, look) {
      const ahead = p.x + v.x * look;
      if (this.dest !== here && this.dest && !(this.dest.y < here.y - 10)) {
        const side = m & BTN.R ? 1 : -1;
        if (((this.dest.x0 + this.dest.x1) / 2 - p.x) * side > 0) return m;
      }
      if (m & BTN.R && ahead > here.x1 - 14) return (m & ~BTN.R) | (v.x > 2 ? BTN.L : 0);
      if (m & BTN.L && ahead < here.x0 + 14) return (m & ~BTN.L) | (v.x < -2 ? BTN.R : 0);
      if (ahead > here.x1 - 4 && v.x > 1) return m | BTN.L;
      if (ahead < here.x0 + 4 && v.x < -1) return m | BTN.R;
      return m;
    }

    avoidHazards(sim, f, m) {
      const p = f.body.position;
      for (const h of sim.stage.hazards) {
        if (h.type === 'icicles' || h.type === 'lava') continue;
        const z = NR.hazardAt(h, sim.tick + 16);
        if (z.r) {
          const dx = p.x - z.x, dy = p.y - z.y;
          if (Math.hypot(dx, dy) < z.r + 78) return (m & ~(BTN.L | BTN.R | BTN.U)) | (dx > 0 ? BTN.R : BTN.L);
        } else if (z.warn > 0.35 || z.on) {
          if (z.h > z.w && Math.abs(p.x - z.x - z.w / 2) < 60) return (m & ~(BTN.L | BTN.R)) | (p.x > z.x + z.w / 2 ? BTN.R : BTN.L);
          if (z.w > z.h && z.on && Math.abs(p.y - z.y) < 60) return m | BTN.U;
        }
      }
      for (const s of sim.shots) { // falling icicles
        if (s.k === 'icicle' && Math.abs(s.x - p.x) < 34 && s.y < p.y) return (m & ~(BTN.L | BTN.R)) | (p.x > s.x ? BTN.R : BTN.L);
      }
      return m;
    }

    // ----------------------------------------------------------------- combat

    fight(sim, f, move) {
      const p = f.body.position;
      let m = 0;

      // Grab anything good within arm's reach.
      if (!f.weapon && !f.atk) {
        const it = sim.nearestItem(f, 52);
        if (it && it.ammo > 0 && !(it.fuse && it.fuse < 40) && this.rand() < 0.2) return f.prev & BTN.GRAB ? 0 : BTN.GRAB;
      }
      const t = this.target;
      if (!t || t.st >= ST.DEAD) {
        this.aim = NR.lerpAngle(this.aim, move & BTN.L ? Math.PI : move & BTN.R ? 0 : this.aim, 0.2);
        return 0;
      }
      const w = NR.WEAPONS[f.weapon || 'fists'];
      let dx = t.body.position.x - p.x, dy = t.body.position.y - 4 - (p.y + C.SHOULDER_Y);
      const dist = Math.hypot(dx, dy);
      let lob = 0;
      if (w.kind === 'gun' && w.speed) {
        const time = (dist / w.speed) * this.s.lead;
        dx += t.body.velocity.x * time; dy += t.body.velocity.y * time * 0.5;
      } else if (w.kind === 'bomb') lob = -Math.min(0.6, dist / 900) * Math.sign(dx || 1);
      const want = Math.atan2(dy, dx) + this.err + (lob ? lob * Math.sign(dx || 1) * (dx > 0 ? 1 : -1) : 0);
      this.aim = NR.wrapAngle(NR.lerpAngle(this.aim, want, 0.28));
      const onTarget = Math.abs(NR.wrapAngle(want - this.aim)) < 0.2;
      const fresh = !(f.prev & BTN.ATK); // attacks fire on press, so release in between
      if (t.inv > 0 || !onTarget) return 0;

      if (w.kind === 'melee') {
        if (dist < w.reach + 14 && !f.atk && this.rand() < this.s.swing) {
          if (!f.weapon && this.rand() < 0.22) m |= BTN.GRAB; // kick
          else if (fresh) m |= BTN.ATK;
        } else if (f.weapon && dist > 220 && dist < 420 && this.rand() < 0.002) m |= BTN.GRAB; // surprise throw
      } else if (dist < (w.shot === 'pellet' ? 330 : 950) && !sim.rayBlocked(p.x, p.y + C.SHOULDER_Y, t.body.position.x, t.body.position.y)) {
        const tooClose = (w.shot === 'rocket' || w.kind === 'bomb') && dist < 150;
        if (w.auto) { if (this.rand() < 0.75) m |= BTN.ATK; }
        else if (fresh && !tooClose && (w.kind !== 'bomb' || dist < 560) && this.rand() < this.s.trigger) m |= BTN.ATK;
      }
      return m;
    }
  }

  NR.Bot = Bot;
})(globalThis.NR);
