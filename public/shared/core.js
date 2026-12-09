/*
 * core.js: constants and small maths helpers.
 *
 * Everything in /shared runs unchanged in two places: the browser (local
 * matches, menus, client-side prediction) and Node (the host server). To keep
 * that simple, and so index.html also works when double-clicked, these are
 * plain scripts that hang their exports on one global object called NR.
 */
globalThis.NR = globalThis.NR || {};

(function (NR) {
  'use strict';

  NR.PROTOCOL = 2; // bump when the network message format changes

  NR.C = {
    TICK: 60,              // simulation steps per second
    DT: 1000 / 60,         // milliseconds per step (what Matter.js is fed)
    W: 1600, H: 900,       // logical stage size; rendering scales to fit
    KILL_PAD_X: 260,       // how far off the side of the stage is fatal
    KILL_Y: 1060,          // how far down is fatal

    HULL_W: 24,            // a fighter's physics capsule
    HULL_H: 72,
    SHOULDER_Y: -13,       // where arms attach, relative to the capsule centre

    GRAVITY: 0.55,         // px per step, per step
    RUN: 6.3,
    JUMP: 13.4,
    MAX_SPEED: 30,         // keeps fast bodies from tunnelling through floors

    COUNTDOWN: 110,        // ticks at round start during which input is locked
    ROUND_END_HOLD: 170,   // ticks between a round being decided and the next
    OVERTIME: 75 * 60,     // rounds mode: after this everyone slowly loses health
    RESPAWN: 100,          // lives mode: ticks between death and respawn
    RAGDOLL_KB: 9.5        // knockback at or above this knocks a fighter over
  };

  /** Fighter states. */
  NR.ST = { ACTIVE: 0, RAGDOLL: 1, DEAD: 2, GONE: 3 };

  /** Input bitmask. One input frame is { m: bitmask, a: aim angle }. */
  NR.BTN = { L: 1, R: 2, U: 4, D: 8, ATK: 16, GRAB: 32, ASSIST: 64 };

  /** The four fighters. Each has a colour and a distinct bit of headgear. */
  NR.LOOKS = [
    { name: 'Chili',  color: '#ff4b3e', gear: 'headband' },
    { name: 'Nori',   color: '#3f7cff', gear: 'scarf' },
    { name: 'Yuzu',   color: '#ffc21a', gear: 'mohawk' },
    { name: 'Wasabi', color: '#2fc26e', gear: 'propeller' }
  ];

  NR.clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  NR.lerp = (a, b, t) => a + (b - a) * t;

  /** Wrap an angle to [-PI, PI]. */
  NR.wrapAngle = (a) => {
    a = (a + Math.PI) % (Math.PI * 2);
    return a < 0 ? a + Math.PI : a - Math.PI;
  };
  NR.lerpAngle = (a, b, t) => a + NR.wrapAngle(b - a) * t;

  /** Small seeded random generator (mulberry32), so matches can be replayed. */
  NR.rng = (seed) => {
    let s = seed >>> 0;
    return () => {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };

  /**
   * Closest approach of segment P (p0->p1) and segment Q (q0->q1).
   * Returns { d, s }: the distance, and how far along P it happens (0..1).
   */
  NR.segSeg = (p0x, p0y, p1x, p1y, q0x, q0y, q1x, q1y) => {
    const ux = p1x - p0x, uy = p1y - p0y, vx = q1x - q0x, vy = q1y - q0y;
    const wx = p0x - q0x, wy = p0y - q0y;
    const a = ux * ux + uy * uy, b = ux * vx + uy * vy, c = vx * vx + vy * vy;
    const d = ux * wx + uy * wy, e = vx * wx + vy * wy;
    const det = a * c - b * b;
    let s = det > 1e-6 ? NR.clamp((b * e - c * d) / det, 0, 1) : 0;
    let t = c > 1e-6 ? NR.clamp((b * s + e) / c, 0, 1) : 0;
    s = a > 1e-6 ? NR.clamp((b * t - d) / a, 0, 1) : 0;
    const dx = wx + ux * s - vx * t, dy = wy + uy * s - vy * t;
    return { d: Math.hypot(dx, dy), s };
  };

  /**
   * Segment against a rotated box (centre, half extents, angle).
   * Returns null, or { t, nx, ny } with the entry time and surface normal.
   */
  NR.segBox = (x0, y0, x1, y1, cx, cy, hw, hh, ang) => {
    const c = Math.cos(ang || 0), s = Math.sin(ang || 0);
    const ox = (x0 - cx) * c + (y0 - cy) * s, oy = -(x0 - cx) * s + (y0 - cy) * c;
    const dx = (x1 - x0) * c + (y1 - y0) * s, dy = -(x1 - x0) * s + (y1 - y0) * c;
    let tmin = 0, tmax = 1, nx = 0, ny = 0;
    if (Math.abs(dx) < 1e-9) { if (Math.abs(ox) > hw) return null; }
    else {
      let a = (-hw - ox) / dx, b = (hw - ox) / dx, n = -1;
      if (a > b) { const k = a; a = b; b = k; n = 1; }
      if (a > tmin) { tmin = a; nx = n; ny = 0; }
      if (b < tmax) tmax = b;
      if (tmin > tmax) return null;
    }
    if (Math.abs(dy) < 1e-9) { if (Math.abs(oy) > hh) return null; }
    else {
      let a = (-hh - oy) / dy, b = (hh - oy) / dy, n = -1;
      if (a > b) { const k = a; a = b; b = k; n = 1; }
      if (a > tmin) { tmin = a; nx = 0; ny = n; }
      if (b < tmax) tmax = b;
      if (tmin > tmax) return null;
    }
    return { t: tmin, nx: nx * c - ny * s, ny: nx * s + ny * c };
  };
})(globalThis.NR);
