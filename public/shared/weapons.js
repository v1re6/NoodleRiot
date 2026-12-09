/*
 * weapons.js: every weapon is a row of numbers. To add one, add a row here and
 * a drawing for it in client/art.js; the simulation and bots pick it up.
 *
 * kind 'melee':  swings an arc (or thrusts, if stab) once per press.
 *   wind / act / rec   ticks of wind-up, damaging swing, and recovery
 *   arc                radians swept; reach is measured from the shoulder
 *   uses               hits before it breaks
 * kind 'gun':    fires projectiles of type `shot`.
 *   cd                 ticks between shots; auto = hold to keep firing
 * kind 'bomb':   attack lights the fuse and throws it.
 *
 * thr = damage when the weapon itself is thrown at someone.
 * w/h = size of the physics body while it lies on the floor.
 */
(function (NR) {
  'use strict';

  NR.WEAPONS = {
    // --- bare hands (never spawned) ---
    fists:   { name: 'Fists', kind: 'melee', stab: true, dmg: 7, kb: 4.2, reach: 44, rad: 12, wind: 3, act: 5, rec: 8, uses: Infinity },
    kick:    { name: 'Kick', kind: 'melee', stab: true, dmg: 5, kb: 12, reach: 50, rad: 13, wind: 6, act: 6, rec: 16, uses: Infinity },

    // --- melee ---
    bat:     { name: 'Bat', kind: 'melee', dmg: 16, kb: 13, reach: 66, rad: 9, arc: 2.5, wind: 6, act: 7, rec: 13, uses: 10, thr: 14, w: 54, h: 9, odds: 10 },
    blade:   { name: 'Cleaver', kind: 'melee', dmg: 23, kb: 6.5, reach: 60, rad: 9, arc: 2.2, wind: 4, act: 5, rec: 11, uses: 9, thr: 28, w: 46, h: 12, odds: 10 },
    spear:   { name: 'Skewer', kind: 'melee', stab: true, dmg: 18, kb: 8, reach: 100, rad: 9, wind: 6, act: 6, rec: 13, uses: 10, thr: 34, w: 88, h: 7, odds: 8 },
    mallet:  { name: 'Mallet', kind: 'melee', dmg: 32, kb: 19, reach: 70, rad: 15, arc: 3.0, wind: 14, act: 7, rec: 20, uses: 6, thr: 20, slow: 0.82, w: 58, h: 22, odds: 7 },

    // --- guns ---
    pistol:  { name: 'Pepperbox', kind: 'gun', shot: 'bullet', dmg: 14, kb: 4, speed: 26, spread: 0.03, n: 1, cd: 14, ammo: 10, recoil: 1.2, len: 30, thr: 12, w: 28, h: 14, odds: 11 },
    scatter: { name: 'Scattergun', kind: 'gun', shot: 'pellet', dmg: 7, kb: 3.1, speed: 23, spread: 0.2, n: 7, cd: 38, ammo: 5, recoil: 8, len: 44, thr: 14, w: 48, h: 12, odds: 8 },
    rattler: { name: 'Rattler', kind: 'gun', shot: 'bullet', auto: true, dmg: 6, kb: 2.3, speed: 24, spread: 0.1, n: 1, cd: 5, ammo: 34, recoil: 0.8, len: 36, thr: 12, w: 38, h: 15, odds: 8 },
    disc:    { name: 'Lid Flinger', kind: 'gun', shot: 'disc', dmg: 20, kb: 8, speed: 14, spread: 0.02, n: 1, cd: 26, ammo: 6, recoil: 2, len: 38, thr: 12, w: 42, h: 15, odds: 8 },
    rocket:  { name: 'Kettle Cannon', kind: 'gun', shot: 'rocket', dmg: 46, kb: 17, speed: 9, spread: 0.01, n: 1, cd: 55, ammo: 3, recoil: 7, len: 46, thr: 16, slow: 0.88, w: 58, h: 18, odds: 5 },

    // --- throwable ---
    bomb:    { name: 'Dumpling Bomb', kind: 'bomb', dmg: 52, kb: 18, fuse: 95, ammo: 1, thr: 8, w: 22, h: 22, round: true, odds: 11 }
  };

  NR.WEAPON_IDS = Object.keys(NR.WEAPONS);
  NR.SPAWNABLE = NR.WEAPON_IDS.filter((k) => NR.WEAPONS[k].odds);

  /** How projectiles behave once fired. */
  NR.SHOTS = {
    bullet: { r: 3, life: 70, grav: 0.02 },
    pellet: { r: 3, life: 20, grav: 0.04 },
    disc:   { r: 9, life: 170, grav: 0, bounces: 5 },
    rocket: { r: 8, life: 150, grav: 0, accel: 1.035, blast: 135 },
    icicle: { r: 9, life: 200, grav: 0.4, dmg: 26, kb: 7 }
  };

  /** The total length of a melee attack, in ticks. */
  NR.swingLength = (w) => w.wind + w.act + w.rec;

  /**
   * Where a melee weapon points `t` ticks into a swing. The simulation uses it
   * for hit detection and the renderer for drawing, so what you see is what hits.
   * `fc` is the facing direction, 1 or -1.
   */
  NR.swingAngle = (w, t, aim, fc) => {
    if (w.stab) return aim;
    const from = -w.arc * 0.6, to = w.arc * 0.4, rest = -0.7;
    let off;
    if (t < w.wind) off = NR.lerp(rest, from, t / w.wind);
    else if (t < w.wind + w.act) off = NR.lerp(from, to, (t - w.wind) / w.act);
    else off = NR.lerp(to, rest, Math.pow((t - w.wind - w.act) / w.rec, 2));
    return aim + off * fc;
  };

  /** How far a thrust is extended, 0..1. */
  NR.stabExtend = (w, t) => {
    if (t < w.wind) return -0.25 * (t / w.wind);
    if (t < w.wind + w.act) return Math.min(1, ((t - w.wind + 1) / w.act) * 1.6);
    return Math.max(0, 1 - (t - w.wind - w.act) / w.rec);
  };
})(globalThis.NR);
