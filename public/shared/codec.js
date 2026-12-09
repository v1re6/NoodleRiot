/*
 * codec.js: packing snapshots for the network, and blending between two of them.
 *
 * A snapshot is a set of lists of small objects. On the wire each object becomes
 * an array of its fields in a fixed order, rounded, which cuts the size by more
 * than half while staying readable JSON that can be inspected in browser devtools.
 */
(function (NR) {
  'use strict';

  // [field, decimal places]; null means "send as is"
  const SHAPES = {
    f: [['id', null], ['x', 1], ['y', 1], ['a', 2], ['vx', 1], ['vy', 1], ['hp', 0], ['st', 0], ['aim', 2], ['fc', 0], ['w', null], ['am', 0],
      ['ak', null], ['at', 0], ['aa', 2], ['g', 0], ['gx', 1], ['lv', 0], ['inv', 0], ['fu', 0], ['cb', 0], ['kk', 0], ['wl', 0], ['rs', 0]],
    i: [['id', null], ['k', null], ['x', 1], ['y', 1], ['a', 2], ['c', 0], ['fu', 0], ['e', 0]],
    p: [['id', null], ['k', null], ['x', 1], ['y', 1], ['a', 2]],
    b: [['id', null], ['k', null], ['x', 1], ['y', 1], ['vx', 1], ['vy', 1]]
  };
  const POW = [1, 10, 100, 1000];

  NR.packSnap = (s) => {
    const out = { k: s.tick, o: s.over, w: s.win, pl: s.pl };
    for (const key in SHAPES) {
      out[key] = s[key].map((e) => SHAPES[key].map(([name, dp]) => (dp === null ? e[name] : Math.round(e[name] * POW[dp]) / POW[dp])));
    }
    return out;
  };

  NR.unpackSnap = (d) => {
    const s = { tick: d.k, over: d.o, win: d.w, pl: d.pl };
    for (const key in SHAPES) {
      s[key] = d[key].map((arr) => {
        const e = {};
        SHAPES[key].forEach(([name], i) => { e[name] = arr[i]; });
        return e;
      });
    }
    return s;
  };

  /** Blend two snapshots. Things that jumped a long way (respawns) are not smeared. */
  NR.lerpSnap = (a, b, t) => {
    if (a === b || t <= 0) return a;
    if (t >= 1) return b;
    const out = { tick: NR.lerp(a.tick, b.tick, t), over: b.over, win: b.win, pl: b.pl };
    for (const key in SHAPES) {
      const old = new Map(a[key].map((e) => [e.id, e]));
      out[key] = [];
      for (const e of b[key]) {
        const o = old.get(e.id);
        if (!o) { if (t > 0.5) out[key].push(e); continue; }
        const n = Object.assign({}, t < 0.5 ? o : e);
        if (Math.abs(e.x - o.x) + Math.abs(e.y - o.y) < 260) {
          n.x = NR.lerp(o.x, e.x, t); n.y = NR.lerp(o.y, e.y, t);
          if (e.a !== undefined) n.a = NR.lerpAngle(o.a, e.a, t);
        }
        if (e.aim !== undefined) n.aim = NR.lerpAngle(o.aim, e.aim, t);
        if (e.ak && e.ak === o.ak && e.at >= o.at) n.at = NR.lerp(o.at, e.at, t);
        out[key].push(n);
      }
    }
    return out;
  };
})(globalThis.NR);
