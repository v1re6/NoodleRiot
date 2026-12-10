/*
 * rig.js: the stick figure itself.
 *
 * The simulation only knows a capsule. This file hangs a body on it: head, two
 * arms and two legs made of verlet points joined by fixed-length segments.
 *
 *   In control: "muscles" pull every joint toward a pose (run cycle, guard,
 *               punch, aim...). They are springy on purpose, hence the wobble.
 *   Ragdoll:    muscles off. Gravity, momentum, joint lengths and collision
 *               with the scenery do the rest.
 */
(function (NR) {
  'use strict';

  const { C, ST } = NR;
  const THIGH = 17, SHIN = 17, UPPER = 15, FORE = 15;
  const LIMBS = [ // [root, middle joint, end, upper length, lower length]
    ['hip', 'kneeA', 'footA', THIGH, SHIN], ['hip', 'kneeB', 'footB', THIGH, SHIN],
    ['neck', 'elbowA', 'handA', UPPER, FORE], ['neck', 'elbowB', 'handB', UPPER, FORE]
  ];
  const JOINTS = ['head', 'kneeA', 'kneeB', 'footA', 'footB', 'elbowA', 'elbowB', 'handA', 'handB'];

  class Rig {
    constructor(f) {
      this.p = {};
      for (const k of ['neck', 'hip', ...JOINTS]) this.p[k] = { x: f.x, y: f.y, ox: f.x, oy: f.y };
      this.tail = Array.from({ length: 6 }, () => ({ x: f.x, y: f.y - 30, ox: f.x, oy: f.y - 30 }));
      this.phase = 0; this.dip = 0; this.dipV = 0; this.wasGround = 1; this.flash = 0;
      this.bx = f.x; this.by = f.y;
      this.blink = Math.random() * 200;
      for (let i = 0; i < 20; i++) this.step(f, null);
    }

    /** Advance one tick. `f` is the fighter from a snapshot. */
    step(f, world) {
      // After a teleport (respawn, new round) move everything along rigidly.
      const jx = f.x - this.bx, jy = f.y - this.by;
      if (Math.abs(jx) + Math.abs(jy) > 120) {
        for (const q of [...Object.values(this.p), ...this.tail]) { q.x += jx; q.y += jy; q.ox += jx; q.oy += jy; }
      }
      this.bx = f.x; this.by = f.y;
      if (this.flash > 0) this.flash--;
      this.blink++;
      if (f.st === ST.ACTIVE && Math.abs(NR.wrapAngle(f.a)) < 0.6) this.pose(f); else this.flop(f, world);
      this.stepTail(f);
    }

    /** Muscles on: drive the joints toward the pose for what the fighter is doing. */
    pose(f) {
      const P = this.p, rel = f.vx - (f.gx || 0), run = NR.clamp(Math.abs(rel) / C.RUN, 0, 1);

      // Landing compresses the legs, like a spring.
      if (f.g && !this.wasGround) this.dipV += 2.6;
      this.wasGround = f.g;
      this.dipV += -this.dip * 0.22; this.dipV *= 0.74; this.dip += this.dipV;
      const bob = f.g ? Math.abs(Math.sin(this.phase)) * 3 * run + Math.sin(this.blink * 0.06) * 0.8 : 0;

      const lean = f.a + NR.clamp(rel * 0.035, -0.3, 0.3) + (f.ak ? f.fc * 0.12 : 0);
      const hip = P.hip, neck = P.neck;
      set(hip, f.x - f.fc * run * 2, f.y + 5 + this.dip + bob);
      set(neck, hip.x + Math.sin(lean) * 21, hip.y - Math.cos(lean) * 21 + this.dip * 0.4);
      pull(P.head, neck.x + Math.sin(lean) * 13 + Math.cos(f.aim) * 2, neck.y - 13 + Math.sin(f.aim) * 2, 0.6, 0.5);

      // ---- legs
      const floor = f.y + C.HULL_H / 2 - 2;
      let a, b;
      if (f.g) {
        this.phase += rel * 0.052;
        const leg = (ph) => {
          const s = Math.sin(ph) * 17 * run, lift = Math.max(0, Math.cos(ph) * Math.sign(rel || 1)) * 13 * run;
          return { x: f.x + s, y: floor - lift };
        };
        a = leg(this.phase); b = leg(this.phase + Math.PI);
        if (run < 0.15) { a = { x: f.x + 9, y: floor }; b = { x: f.x - 9, y: floor }; }
      } else if (f.wl) {
        a = { x: f.x + f.wl * 11, y: f.y + 20 }; b = { x: f.x + f.wl * 10, y: f.y + 32 };
      } else {
        const up = NR.clamp(-f.vy / 10, -1, 1), back = -NR.clamp(f.vx, -7, 7);
        a = { x: f.x + f.fc * 9 + back * 0.6, y: f.y + 25 - up * 5 };
        b = { x: f.x - f.fc * 7 + back * 1.4, y: f.y + 32 + up * 3 };
      }
      let footGrip = f.g ? 0.72 : 0.3;
      if (f.ak === 'kick') {
        const e = NR.stabExtend(NR.WEAPONS.kick, f.at), r = 12 + 30 * Math.max(0, e);
        a = { x: hip.x + Math.cos(f.aa) * r, y: hip.y + Math.sin(f.aa) * r - 4 };
        footGrip = 0.8;
      }
      pull(P.footA, a.x, a.y, footGrip, 0.45);
      pull(P.footB, b.x, b.y, f.g ? 0.72 : 0.3, 0.45);

      // ---- arms
      const sx = neck.x, sy = neck.y + 3, w = NR.WEAPONS[f.w];
      let h1, h2, grip = 0.42;
      const at = (ang, d) => ({ x: sx + Math.cos(ang) * d, y: sy + Math.sin(ang) * d });
      if (f.ak && f.ak !== 'kick') {
        const aw = NR.WEAPONS[f.ak];
        grip = 0.85;
        if (f.ak === 'fists') {
          const e = NR.stabExtend(aw, f.at), big = f.cb === 3 ? 1.12 : 1;
          const jab = at(f.aa, 10 + 20 * e * big), guard = at(f.aa + 0.5 * f.fc, 12);
          [h1, h2] = f.cb % 2 ? [jab, guard] : [guard, jab];
        } else {
          const ang = NR.swingAngle(aw, f.at, f.aa, f.fc);
          const d = aw.stab ? 14 + 16 * NR.stabExtend(aw, f.at) : 23;
          h1 = at(ang, d); h2 = at(ang, d * 0.55);
        }
      } else if (w) {
        const kick = f.kk * 1.1;
        if (w.kind === 'gun') { h1 = at(f.aim, 20 - kick); h2 = w.len > 32 ? at(f.aim + 0.12 * f.fc, 29 - kick) : at(f.aim + 0.5 * f.fc, 14); grip = 0.75; }
        else if (w.kind === 'bomb') { h1 = at(f.aim - 0.9 * f.fc, 20); h2 = at(f.aim + 0.6 * f.fc, 16); }
        else { const ang = w.stab ? f.aim : NR.swingAngle(w, 0, f.aim, f.fc); h1 = at(ang, w.stab ? 14 : 20); h2 = w.reach > 62 ? at(ang, w.stab ? 26 : 11) : at(f.aim + 0.7 * f.fc, 13); grip = 0.6; }
      } else {
        // Empty hands: guard when idle, pump when running, flail when falling.
        const swing = Math.sin(this.phase) * 11 * run * f.fc;
        h1 = { x: sx + f.fc * (13 - run * 4) + swing, y: sy + 9 - run * 2 };
        h2 = { x: sx + f.fc * (8 - run * 6) - swing, y: sy + 12 - run * 2 };
        if (!f.g && !f.wl) {
          const t = this.blink * 0.45, fl = NR.clamp(f.vy / 12, 0, 1);
          h1 = { x: sx + 17 + Math.cos(t) * 5 * fl, y: sy - 4 - fl * 12 + Math.sin(t) * 6 * fl };
          h2 = { x: sx - 17 - Math.cos(t) * 5 * fl, y: sy - 4 - fl * 12 - Math.sin(t) * 6 * fl };
        }
      }
      pull(P.handA, h1.x, h1.y, grip, 0.42);
      pull(P.handB, h2.x, h2.y, grip, 0.42);

      // Knees bend forward, elbows bend down and back.
      const bend = Math.abs(rel) > 0.8 ? Math.sign(rel) : f.fc;
      LIMBS.forEach(([root, mid, end, l1, l2], i) => {
        const R = root === 'neck' ? { x: sx, y: sy } : hip, E = P[end];
        clampTo(R, E, l1 + l2 - 0.5);
        const k = ik(R, E, l1, l2, i < 2 ? -bend : f.fc);
        pull(P[mid], k.x, k.y, 0.7, 0.3);
      });
    }

    /** Muscles off: limbs hang from the tumbling capsule. */
    flop(f, world) {
      const P = this.p, s = Math.sin(f.a), c = Math.cos(f.a);
      const loc = (x, y) => [f.x + x * c - y * s, f.y + x * s + y * c];
      set(P.neck, ...loc(0, -15)); set(P.hip, ...loc(0, 7));
      for (const k of JOINTS) {
        const q = P[k], vx = (q.x - q.ox) * 0.97, vy = (q.y - q.oy) * 0.97;
        q.ox = q.x; q.oy = q.y; q.x += NR.clamp(vx, -30, 30); q.y += NR.clamp(vy, -30, 30) + 0.5;
      }
      const [hx, hy] = loc(0, -27);
      P.head.x += (hx - P.head.x) * 0.35; P.head.y += (hy - P.head.y) * 0.35;
      for (let n = 0; n < 5; n++) {
        for (const [root, mid, end, l1, l2] of LIMBS) { rod(P[root], P[mid], l1, true); rod(P[mid], P[end], l2, false); }
        rod(P.neck, P.head, 13, true);
        if (world) for (const k of JOINTS) collide(P[k], k === 'head' ? 9 : 4, world);
      }
      this.wasGround = 1; this.dip = this.dipV = 0;
    }

    /** Ribbon physics for the headband and scarf. */
    stepTail(f) {
      const neck = this.p.neck, head = this.p.head, scarf = (f.skin || NR.defaultSkin(f.slot)).h === 'scarf';
      const root = scarf ? { x: neck.x - f.fc * 3, y: neck.y - 2 } : { x: head.x - f.fc * 9, y: head.y - 3 };
      const T = this.tail;
      T[0].x = root.x; T[0].y = root.y;
      for (let i = 1; i < T.length; i++) {
        const q = T[i], vx = (q.x - q.ox) * 0.88, vy = (q.y - q.oy) * 0.88;
        q.ox = q.x; q.oy = q.y;
        q.x += vx - f.fc * 0.12 + Math.sin(this.blink * 0.12 + i) * 0.1; q.y += vy + 0.22;
      }
      for (let n = 0; n < 3; n++) for (let i = 1; i < T.length; i++) rod(T[i - 1], T[i], 6, i === 1);
    }
  }

  // ---- point helpers

  function set(q, x, y) { q.ox = q.x; q.oy = q.y; q.x = x; q.y = y; }

  /** Spring toward a target: `k` is stiffness, `keep` how much momentum survives. */
  function pull(q, tx, ty, k, keep) {
    const vx = (q.x - q.ox) * keep, vy = (q.y - q.oy) * keep;
    q.ox = q.x; q.oy = q.y;
    q.x += vx * (1 - k) + (tx - q.x) * k; q.y += vy * (1 - k) + (ty - q.y) * k;
  }

  function rod(a, b, len, pinA) {
    const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 0.01, diff = (d - len) / d;
    const m = pinA ? 1 : 0.5;
    b.x -= dx * diff * m; b.y -= dy * diff * m;
    if (!pinA) { a.x += dx * diff * 0.5; a.y += dy * diff * 0.5; }
  }

  function clampTo(r, e, max) {
    const dx = e.x - r.x, dy = e.y - r.y, d = Math.hypot(dx, dy);
    if (d > max) { e.x = r.x + (dx / d) * max; e.y = r.y + (dy / d) * max; }
  }

  /** Two-bone inverse kinematics: where the knee or elbow goes. */
  function ik(r, e, l1, l2, side) {
    const dx = e.x - r.x, dy = e.y - r.y, d = NR.clamp(Math.hypot(dx, dy), 1, l1 + l2 - 0.1);
    const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d), out = Math.sqrt(Math.max(0, l1 * l1 - along * along));
    return { x: r.x + (dx / d) * along - (dy / d) * out * side, y: r.y + (dy / d) * along + (dx / d) * out * side };
  }

  /** Push a point out of the scenery, with friction. world = { solids, planks }. */
  function collide(q, r, world) {
    for (const s of world.solids) {
      const l = q.x - (s.x - r), t = q.y - (s.y - r), R = s.x + s.w + r - q.x, b = s.y + s.h + r - q.y;
      if (l <= 0 || t <= 0 || R <= 0 || b <= 0) continue;
      const m = Math.min(l, t, R, b);
      if (m === t) { q.y -= t; q.x = NR.lerp(q.x, q.ox, 0.25); } else if (m === l) q.x -= l; else if (m === R) q.x += R; else q.y += b;
    }
    for (const p of world.planks) {
      if (p.gone || q.x < p.x || q.x > p.x + p.w) continue;
      const depth = q.y + r - p.y;
      if (depth > 0 && depth < 14) { q.y -= depth; q.x = NR.lerp(q.x, q.ox, 0.25); }
    }
  }

  NR.Rig = Rig;
  NR.LIMBS = LIMBS;
})(globalThis.NR);
