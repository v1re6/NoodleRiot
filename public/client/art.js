/*
 * art.js: everything that is drawn, as canvas paths. No image files.
 * Style: flat shapes in a few inks per stage, like a screen-printed poster,
 * with a dark outline around anything that matters to the fight.
 */
(function (NR) {
  'use strict';

  const INK = '#140f1c';
  const TAU = Math.PI * 2;

  /** Stage palettes: sky bands (far to near), block fill, block edge, plank colours. */
  const PAL = {
    yard:    { sky: ['#ffb25e', '#f98b55', '#e2625a'], far: '#b9455f', mid: '#7c2d58', block: '#2b1738', edge: '#ffd166', plank: '#ffd166', plank2: '#c97a2b' },
    slag:    { sky: ['#4a1426', '#621a2a', '#7c2430'], far: '#45101f', mid: '#2e0b18', block: '#1c0a15', edge: '#d9603b', plank: '#8f7f86', plank2: '#51424b' },
    ripcut:  { sky: ['#63a890', '#4b927f', '#3a7d70'], far: '#2c665f', mid: '#1f4e4c', block: '#3d2418', edge: '#e6a655', plank: '#e6a655', plank2: '#9a5c2c' },
    thinice: { sky: ['#d3f0f7', '#b4e1ef', '#95cfe5'], far: '#79b4d4', mid: '#5590bb', block: '#23447a', edge: '#f7feff', plank: '#e4fbff', plank2: '#7ec3e2' },
    orbit:   { sky: ['#171334', '#1c1740', '#221b4d'], far: '#33276b', mid: '#2a2158', block: '#453c78', edge: '#86e3d3', plank: '#86e3d3', plank2: '#3f8f92' }
  };

  const poly = (g, pts) => { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); };
  const disc = (g, x, y, r) => { g.beginPath(); g.arc(x, y, r, 0, TAU); };
  const rect = (g, c, x, y, w, h) => { g.fillStyle = c; g.fillRect(x, y, w, h); };

  // =================================================================== stages

  /** Paint the parts of a stage that never move. Covers well beyond its edges. */
  function stageBackdrop(g, id) {
    const p = PAL[id], s = NR.STAGES[id], r = NR.rng(id.length * 977 + id.charCodeAt(0));
    const X0 = -700, W = 3000;
    rect(g, p.sky[0], X0, -700, W, 2300);
    rect(g, p.sky[1], X0, 260, W, 1400);
    rect(g, p.sky[2], X0, 520, W, 1100);
    BACK[id](g, p, r, X0, W);
    for (let i = 0; i < s.solids.length; i++) block(g, p, id, s.solids[i], s.belts && s.belts[i]);
  }

  const BACK = {
    yard(g, p, r, X0, W) {
      g.fillStyle = '#ffd98a'; disc(g, 1180, 330, 120); g.fill();
      g.fillStyle = p.far;
      for (let x = X0; x < X0 + W;) { const w = 70 + r() * 110, h = 150 + r() * 260; g.fillRect(x, 760 - h, w, 900); x += w + r() * 16; }
      g.fillStyle = p.sky[2];
      for (let i = 0; i < 90; i++) g.fillRect(X0 + r() * W, 470 + r() * 330, 10, 14);
      // tower cranes
      g.strokeStyle = p.mid; g.lineWidth = 9;
      for (const [x, y, d] of [[350, 190, 1], [1330, 120, -1]]) {
        g.beginPath(); g.moveTo(x, 900); g.lineTo(x, y); g.moveTo(x - 110 * d, y + 18); g.lineTo(x + 380 * d, y + 18);
        g.moveTo(x - 70 * d, y + 18); g.lineTo(x, y - 46); g.lineTo(x + 300 * d, y + 18); g.stroke();
        rect(g, p.mid, x - 100 * d - 24, y + 18, 48, 46);
      }
      rect(g, p.mid, X0, 800, W, 900);
    },
    slag(g, p, r, X0, W) {
      g.fillStyle = p.far;
      for (const x of [-300, 60, 420, 1000, 1360, 1720]) { poly(g, [[x, 900], [x + 30, 250], [x + 150, 250], [x + 190, 900]]); g.fill(); g.fillRect(x + 18, 235, 144, 26); }
      rect(g, p.mid, X0, 150, W, 26); rect(g, p.mid, X0, 196, W, 10);
      for (let x = X0; x < X0 + W; x += 210) rect(g, p.mid, x, 0, 16, 206);
      // pouring ladles
      for (const x of [290, 1310]) {
        rect(g, '#ff7a1a', x - 7, 320, 14, 700); rect(g, '#ffd23e', x - 2, 320, 4, 700);
        g.fillStyle = p.mid; poly(g, [[x - 62, 240], [x + 62, 240], [x + 42, 332], [x - 42, 332]]); g.fill();
        g.strokeStyle = p.mid; g.lineWidth = 7; g.beginPath(); g.moveTo(x - 56, 244); g.lineTo(x, 176); g.lineTo(x + 56, 244); g.stroke();
      }
    },
    ripcut(g, p, r, X0, W) {
      const pine = (x, y, h, c) => { g.fillStyle = c; for (let i = 0; i < 4; i++) { const w = h * (0.14 + i * 0.07), t = y - h + i * h * 0.2; poly(g, [[x, t], [x + w, t + h * 0.36], [x - w, t + h * 0.36]]); g.fill(); } g.fillRect(x - h * 0.03, y - h * 0.1, h * 0.06, h * 0.2); };
      for (let x = X0; x < X0 + W; x += 58 + r() * 50) pine(x, 730, 260 + r() * 190, p.far);
      rect(g, p.far, X0, 700, W, 900);
      // log piles
      for (const [bx, n] of [[60, 4], [1370, 5], [760, 3]]) for (let row = 0; row < n; row++) for (let i = 0; i < n - row; i++) {
        const x = bx + i * 52 + row * 26, y = 780 - row * 45;
        g.fillStyle = p.mid; disc(g, x, y, 27); g.fill(); g.strokeStyle = p.far; g.lineWidth = 4; disc(g, x, y, 15); g.stroke(); disc(g, x, y, 5); g.stroke();
      }
      for (let x = X0; x < X0 + W; x += 130 + r() * 110) pine(x, 930, 260 + r() * 90, p.mid);
      rect(g, p.mid, X0, 850, W, 900);
      g.strokeStyle = INK; g.globalAlpha = 0.45; g.lineWidth = 8; g.beginPath(); g.moveTo(630, 432); g.lineTo(970, 432); g.stroke(); g.globalAlpha = 1;
    },
    thinice(g, p, r, X0, W) {
      const ridge = (base, h, step, c, cap) => {
        for (let x = X0; x < X0 + W; x += step * (0.7 + r() * 0.5)) {
          const k = h * (0.6 + r() * 0.5), w = step * 0.95;
          g.fillStyle = c; poly(g, [[x - w, base], [x, base - k], [x + w, base]]); g.fill();
          if (cap) { g.fillStyle = cap; poly(g, [[x, base - k], [x + w * 0.3, base - k * 0.7], [x + w * 0.08, base - k * 0.76], [x - w * 0.1, base - k * 0.66], [x - w * 0.3, base - k * 0.7]]); g.fill(); }
        }
        rect(g, c, X0, base - 2, W, 900);
      };
      ridge(720, 420, 300, p.far, '#f7feff'); ridge(860, 300, 230, p.mid, '#d3f0f7');
      // cave roof where the icicles form
      g.fillStyle = p.mid; g.beginPath(); g.moveTo(X0, -700); g.lineTo(X0, 20);
      for (let x = X0; x < X0 + W; x += 36) { g.lineTo(x + 18, 24 + r() * 62); g.lineTo(x + 36, 10 + r() * 14); }
      g.lineTo(X0 + W, -700); g.fill();
    },
    orbit(g, p, r, X0, W) {
      g.fillStyle = '#e9e4ff';
      for (let i = 0; i < 260; i++) { g.globalAlpha = 0.25 + r() * 0.7; const z = 1 + r() * 2.6; g.fillRect(X0 + r() * W, -500 + r() * 1700, z, z); }
      g.globalAlpha = 1;
      g.fillStyle = '#e0527a'; disc(g, 1120, 300, 190); g.fill();
      g.save(); disc(g, 1120, 300, 190); g.clip(); g.fillStyle = '#b63a72';
      for (const [y, h] of [[180, 26], [262, 46], [360, 22], [420, 50]]) g.fillRect(900, y, 460, h);
      g.restore();
      g.strokeStyle = '#ffb3a1'; g.lineWidth = 13; g.beginPath(); g.ellipse(1120, 300, 300, 54, -0.28, -0.12, Math.PI + 0.12); g.stroke();
      // derelict station
      g.fillStyle = p.far;
      g.fillRect(90, 560, 420, 34); g.fillRect(180, 470, 80, 220); g.fillRect(350, 500, 46, 160);
      for (const x of [110, 420]) for (let i = 0; i < 3; i++) g.fillRect(x, 400 + i * 48, 66, 40);
      rect(g, p.far, 300, 240, 8, 330); g.beginPath(); g.arc(304, 240, 40, 0.3, 2.6); g.fill();
      rect(g, p.mid, X0, 1010, W, 700);
    }
  };

  function block(g, p, id, [x, y, w, h], belt) {
    rect(g, INK, x - 5, y - 5, w + 10, h + 10);
    rect(g, p.block, x, y, w, h);
    g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
    g.globalAlpha = 0.16; g.fillStyle = g.strokeStyle = p.edge; g.lineWidth = 5;
    if (id === 'yard') for (let i = x; i < x + w; i += 76) { g.strokeRect(i + 14, y + 44, 44, 58); g.strokeRect(i + 14, y + 134, 44, 58); }
    else if (id === 'ripcut') for (let i = y + 48; i < y + h; i += 34) { g.beginPath(); g.moveTo(x, i); g.lineTo(x + w, i); g.stroke(); }
    else if (id === 'thinice') for (let i = x - 40; i < x + w; i += 84) { g.beginPath(); g.moveTo(i, y + h); g.lineTo(i + 60, y); g.stroke(); }
    else for (let i = x + 20; i < x + w; i += 48) { disc(g, i, y + 29, 4.5); g.fill(); }
    g.restore();
    if (!belt) rect(g, p.edge, x, y, w, id === 'thinice' ? 16 : 11);
  }

  /** Conveyor belts are animated, so they sit on top of the backdrop. */
  function belts(g, stage, tick) {
    for (const i in stage.belts || {}) {
      const [x, y, w] = stage.solids[i], v = stage.belts[i], run = tick > NR.C.COUNTDOWN ? tick - NR.C.COUNTDOWN : 0;
      rect(g, '#5d5a66', x, y, w, 15); rect(g, INK, x, y + 15, w, 4);
      g.save(); g.beginPath(); g.rect(x, y, w, 15); g.clip();
      g.fillStyle = '#f2b632'; const d = Math.sign(v), off = (((run * v) % 48) + 48) % 48;
      for (let k = x - 48 + off; k < x + w + 48; k += 48) { poly(g, [[k, y + 2], [k + 9, y + 2], [k + 9 + 8 * d, y + 7.5], [k + 9, y + 13], [k, y + 13], [k + 8 * d, y + 7.5]]); g.fill(); }
      g.restore();
    }
  }

  function plank(g, id, p, tick) {
    const c = PAL[id], h = NR.PLANK_H;
    let { x, y } = p;
    if (p.shake) { x += Math.sin(tick * 2.1) * 2.4; y += Math.cos(tick * 2.7) * 1.2; }
    rect(g, INK, x - 4, y - 4 + 4, p.w + 8, h + 4);
    rect(g, c.plank2, x, y, p.w, h); rect(g, c.plank, x, y, p.w, h * 0.55);
    if (p.def.crumble) {
      g.strokeStyle = '#4d8fb8'; g.lineWidth = 2.5; g.beginPath();
      for (let i = 24; i < p.w; i += 46) { g.moveTo(x + i, y); g.lineTo(x + i + 8, y + 6); g.lineTo(x + i + 2, y + h); }
      g.stroke();
    } else if (p.def.period) { g.fillStyle = INK; for (const k of [12, p.w - 12]) { disc(g, x + k, y + h * 0.55, 3.5); g.fill(); } }
  }

  // ================================================================== hazards

  function hazardBack(g, h, tick) {
    if (h.type !== 'ball') return;
    const z = NR.hazardAt(h, tick);
    g.strokeStyle = INK; g.lineWidth = 9; g.beginPath(); g.moveTo(h.x, h.y); g.lineTo(z.x, z.y); g.stroke();
    g.strokeStyle = '#8d8798'; g.lineWidth = 4; g.setLineDash([11, 7]); g.stroke(); g.setLineDash([]);
    g.fillStyle = INK; disc(g, z.x, z.y, z.r + 5); g.fill();
    g.fillStyle = '#4c4560'; disc(g, z.x, z.y, z.r); g.fill();
    g.fillStyle = '#7a7191'; disc(g, z.x - 12, z.y - 14, z.r * 0.48); g.fill();
  }

  function hazardFront(g, h, tick) {
    const z = NR.hazardAt(h, tick);
    if (h.type === 'saw') {
      g.save(); g.translate(z.x, z.y); g.rotate(tick * 0.32);
      const n = 14, path = (r) => { g.beginPath(); for (let i = 0; i < n; i++) { const a = (i / n) * TAU; g.lineTo(Math.cos(a) * r * 0.84, Math.sin(a) * r * 0.84); g.lineTo(Math.cos(a + 0.12) * r * 1.06, Math.sin(a + 0.12) * r * 1.06); } g.closePath(); };
      path(z.r + 5); g.fillStyle = INK; g.fill(); path(z.r); g.fillStyle = '#dfe3e8'; g.fill();
      g.fillStyle = '#a9b1bb'; disc(g, 0, 0, z.r * 0.56); g.fill(); g.fillStyle = '#ff4b3e'; disc(g, 0, 0, z.r * 0.26); g.fill();
      g.fillStyle = INK; g.fillRect(-4, -z.r * 0.14, 8, z.r * 0.28); g.restore();
    } else if (h.type === 'lava') {
      const wave = (dy, c, amp, sp) => {
        g.fillStyle = c; g.beginPath(); g.moveTo(-600, 1700);
        for (let x = -600; x <= 2200; x += 24) g.lineTo(x, z.y + dy + Math.sin(x * 0.014 + tick * sp) * amp + Math.sin(x * 0.031 - tick * sp * 1.4) * amp * 0.5);
        g.lineTo(2200, 1700); g.fill();
      };
      wave(-9, '#ffd23e', 5, 0.035); wave(0, '#ff8a1f', 5, 0.035); wave(34, '#e84a1c', 7, 0.022); wave(84, '#a92a1e', 8, 0.016);
    } else if (h.type === 'laser') {
      const tall = z.h > z.w;
      if (z.warn) {
        g.globalAlpha = 0.25 + 0.55 * (Math.sin(tick * (0.2 + z.warn * 0.5)) * 0.5 + 0.5);
        g.fillStyle = '#ff5c8a'; if (tall) g.fillRect(z.x + z.w / 2 - 1.5, z.y, 3, z.h); else g.fillRect(z.x - 600, z.y + z.h / 2 - 1.5, z.w + 1200, 3);
        g.globalAlpha = 1;
      }
      if (z.on) {
        const j = Math.sin(tick * 1.7) * 3;
        for (const [pad, c] of [[9 + j, 'rgba(255,60,120,.35)'], [0, '#ff3c78'], [-6, '#fff0f5']]) {
          g.fillStyle = c; if (tall) g.fillRect(z.x - pad, z.y, z.w + pad * 2, z.h); else g.fillRect(z.x - 600, z.y - pad, z.w + 1200, z.h + pad * 2);
        }
      }
    }
  }

  // ================================================================== weapons

  /** Fill a path with a dark outline around it. */
  const inked = (g, fill, lw = 5) => { g.lineJoin = 'round'; g.lineWidth = lw; g.strokeStyle = INK; g.stroke(); g.fillStyle = fill; g.fill(); };
  const bar = (g, c, x, y, w, h, r = 3) => { g.beginPath(); g.roundRect(x, y, w, h, r); inked(g, c); };

  /** Each drawing points along +x with the main hand at the origin. */
  const WEAPON_ART = {
    bat(g) { poly(g, [[-6, -2.5], [18, -4], [40, -7], [46, -4], [46, 4], [40, 7], [18, 4], [-6, 2.5]]); inked(g, '#d99550'); rect(g, '#ff4b3e', -5, -2.6, 13, 5.2); },
    blade(g) { poly(g, [[8, -8], [38, -9], [40, 5], [8, 6]]); inked(g, '#e8edf2'); rect(g, '#b3bec9', 9, 2, 30, 3); g.fillStyle = INK; disc(g, 34, -4, 2.4); g.fill(); bar(g, '#7a3f24', -8, -3.5, 17, 7); },
    spear(g) { bar(g, '#c98846', -28, -2.5, 82, 5, 2); poly(g, [[50, -8], [74, 0], [50, 8], [55, 0]]); inked(g, '#e8edf2'); g.fillStyle = '#ff4b3e'; disc(g, 40, 0, 7); inked(g, '#ff4b3e'); disc(g, 27, 0, 6); inked(g, '#ffc21a'); },
    mallet(g) { bar(g, '#c98846', -10, -3, 48, 6); bar(g, '#8a5bd6', 30, -19, 26, 38, 5); rect(g, '#b48bf0', 34, -15, 6, 30); },
    pistol(g) { bar(g, '#5d5a66', -3, 0, 9, 13); bar(g, '#f4f0e6', -4, -6, 30, 8); bar(g, '#ffc21a', 6, -8, 9, 11, 4); },
    scatter(g) { bar(g, '#8c4a28', -15, -2, 19, 9, 4); bar(g, '#5d5a66', 2, -6, 38, 5, 1); bar(g, '#5d5a66', 2, -1, 38, 5, 1); bar(g, '#d99550', 13, 1, 13, 7); },
    rattler(g) { bar(g, '#2f9e7b', 9, 2, 8, 17, 2); bar(g, '#5d5a66', -3, 0, 8, 12); bar(g, '#48c79e', -9, -7, 34, 10); bar(g, '#5d5a66', 24, -5, 10, 5, 1); },
    disc(g) { bar(g, '#5d5a66', -4, 0, 9, 12); bar(g, '#ef7fb0', -8, -6, 26, 9); g.beginPath(); g.ellipse(25, -5, 13, 5, 0, 0, TAU); inked(g, '#e8edf2'); },
    rocket(g) { bar(g, '#5d5a66', 2, 3, 8, 12); bar(g, '#e36b2c', -18, -10, 48, 17, 7); poly(g, [[28, -8], [42, -14], [42, 11], [28, 5]]); inked(g, '#f7b23b'); g.beginPath(); g.arc(2, -10, 8, Math.PI, 0); g.lineWidth = 4; g.strokeStyle = INK; g.stroke(); },
    bomb(g, o) {
      g.beginPath(); g.arc(0, 1, 12, 0, TAU); inked(g, '#f6ead2');
      g.strokeStyle = '#c9a877'; g.lineWidth = 2.2; for (const a of [-0.7, 0, 0.7]) { g.beginPath(); g.moveTo(a * 3, -10); g.quadraticCurveTo(a * 11, -6, a * 12, -1); g.stroke(); }
      g.strokeStyle = INK; g.lineWidth = 3; g.beginPath(); g.moveTo(0, -11); g.quadraticCurveTo(3, -17, 8, -17); g.stroke();
      if (o.fuse) {
        if (Math.floor(o.fuse / (o.fuse < 40 ? 3 : 8)) % 2) { g.globalAlpha = 0.6; g.fillStyle = '#ff4b3e'; disc(g, 0, 1, 12); g.fill(); g.globalAlpha = 1; }
        g.fillStyle = '#ffd23e'; disc(g, 8, -17, 3 + Math.random() * 3); g.fill();
      }
    }
  };
  const CENTER = { bat: 20, blade: 16, spear: 22, mallet: 24, pistol: 11, scatter: 12, rattler: 12, disc: 12, rocket: 12, bomb: 0 };

  /** Draw a weapon. With o.center it is drawn around its middle (on the floor, in the HUD). */
  function weapon(g, k, x, y, a, o = {}) {
    g.save(); g.translate(x, y); g.rotate(a);
    if (o.flip) g.scale(1, -1);
    if (o.scale) g.scale(o.scale, o.scale);
    if (o.center) g.translate(-CENTER[k], 0);
    g.lineCap = 'butt';
    WEAPON_ART[k](g, o);
    g.restore();
  }

  function item(g, i) {
    if (i.c) { // parachute
      g.strokeStyle = INK; g.lineWidth = 2; g.beginPath();
      for (const d of [-26, -9, 9, 26]) { g.moveTo(i.x, i.y - 4); g.lineTo(i.x + d, i.y - 46); } g.stroke();
      g.beginPath(); g.moveTo(i.x - 30, i.y - 44); g.quadraticCurveTo(i.x, i.y - 88, i.x + 30, i.y - 44); g.quadraticCurveTo(i.x + 15, i.y - 52, i.x, i.y - 44); g.quadraticCurveTo(i.x - 15, i.y - 52, i.x - 30, i.y - 44); inked(g, '#fff6e4');
      g.fillStyle = '#ff4b3e'; g.beginPath(); g.moveTo(i.x - 10, i.y - 48); g.quadraticCurveTo(i.x, i.y - 82, i.x + 10, i.y - 48); g.fill();
    }
    if (i.e) g.globalAlpha = 0.5;
    weapon(g, i.k, i.x, i.y, i.a, { center: true, fuse: i.fu, flip: Math.cos(i.a) < 0 && i.k !== 'bomb' });
    g.globalAlpha = 1;
  }

  function prop(g, p) {
    const s = NR.PROPS[p.k].size, h = s / 2;
    g.save(); g.translate(p.x, p.y); g.rotate(p.a);
    if (p.k === 'crate') {
      g.beginPath(); g.roundRect(-h, -h, s, s, 3); inked(g, '#d99550', 7);
      g.strokeStyle = '#8c5427'; g.lineWidth = 5; g.strokeRect(-h + 5, -h + 5, s - 10, s - 10); g.beginPath(); g.moveTo(-h + 7, h - 7); g.lineTo(h - 7, -h + 7); g.stroke();
    } else {
      g.beginPath(); g.roundRect(-h * 0.82, -h, s * 0.82, s, 7); inked(g, '#ff4b3e', 7);
      rect(g, '#a8231d', -h * 0.82, -h * 0.5, s * 0.82, 4); rect(g, '#a8231d', -h * 0.82, h * 0.42, s * 0.82, 4);
      g.fillStyle = '#ffd23e'; poly(g, [[0, -8], [9, 8], [-9, 8]]); g.fill();
    }
    g.restore();
  }

  function shot(g, b, tick) {
    const a = Math.atan2(b.vy, b.vx);
    g.save(); g.translate(b.x, b.y);
    if (b.k === 'icicle') {
      if (!b.vy) g.translate(Math.sin(tick * 1.9) * 2, 0);
      poly(g, [[-9, -22], [9, -22], [0, 20]]); inked(g, '#f1fcff'); g.restore(); return;
    }
    if (b.k === 'disc') { g.rotate(tick * 0.5); disc(g, 0, 0, 10); inked(g, '#e8edf2'); g.fillStyle = '#ef7fb0'; g.fillRect(-7, -2, 14, 4); g.restore(); return; }
    g.rotate(a);
    if (b.k === 'rocket') {
      g.fillStyle = '#ffd23e'; poly(g, [[-12, -5], [-26 - Math.random() * 14, 0], [-12, 5]]); g.fill();
      g.beginPath(); g.roundRect(-13, -6, 24, 12, 6); inked(g, '#f4f0e6'); g.fillStyle = '#ff4b3e'; g.fillRect(2, -6, 5, 12);
    } else {
      const l = b.k === 'pellet' ? 15 : 27;
      g.lineCap = 'round'; g.strokeStyle = INK; g.lineWidth = 8; g.beginPath(); g.moveTo(-l, 0); g.lineTo(0, 0); g.stroke();
      g.strokeStyle = '#ffe27a'; g.lineWidth = 4; g.stroke();
    }
    g.restore();
  }

  // ================================================================== fighters

  function noodle(g, r, m, e) {
    // A quadratic through the middle joint turns two bones into one bendy limb.
    g.moveTo(r.x, r.y); g.quadraticCurveTo(m.x * 1.5 - (r.x + e.x) * 0.25, m.y * 1.5 - (r.y + e.y) * 0.25, e.x, e.y);
  }

  function ribbon(g, pts, w, c) {
    g.lineCap = 'round'; g.lineJoin = 'round';
    for (const [lw, col] of [[w + 5, INK], [w, c]]) {
      g.strokeStyle = col; g.lineWidth = lw; g.beginPath(); g.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y);
      g.stroke();
    }
  }

  /** Headgear, drawn relative to the head centre with the head upright (+y is down). */
  function gear(g, kind, fc, spin, acc) {
    switch (kind) {
      case 'headband':
        g.fillStyle = acc; g.beginPath(); g.arc(0, 0, 11, Math.PI * 1.08, Math.PI * 1.92); g.arc(0, 0, 11, Math.PI * 1.8, Math.PI * 1.2, true); g.fill(); g.fillRect(-10.6, -6.5, 21.2, 4.6);
        break;
      case 'mohawk':
        poly(g, [[-9 * fc, -6], [-13 * fc, -15], [-6 * fc, -13], [-4 * fc, -22], [1 * fc, -15], [6 * fc, -20], [7 * fc, -8]]); inked(g, acc, 4);
        break;
      case 'propeller': {
        g.beginPath(); g.arc(0, -4, 10.5, Math.PI, 0); g.closePath(); inked(g, acc, 4);
        g.strokeStyle = INK; g.lineWidth = 3; g.beginPath(); g.moveTo(0, -14); g.lineTo(0, -19); g.stroke();
        const w = 13 * Math.abs(Math.cos(spin)) + 2; g.beginPath(); g.ellipse(0, -20, w, 3, 0, 0, TAU); inked(g, '#ffd23e', 4);
        break;
      }
      case 'cap':
        g.beginPath(); g.arc(0, -2, 11.5, Math.PI, 0); g.closePath(); inked(g, acc, 4);
        poly(g, [[2 * fc, -4], [19 * fc, -3], [19 * fc, 0], [2 * fc, 0]]); inked(g, acc, 4);
        g.fillStyle = INK; disc(g, 0, -13, 2); g.fill();
        break;
      case 'crown':
        poly(g, [[-9, -7], [-11, -21], [-5, -14], [0, -23], [5, -14], [11, -21], [9, -7]]); inked(g, '#ffd23e', 4);
        g.fillStyle = acc; disc(g, 0, -11, 2.6); g.fill();
        break;
      case 'horns':
        for (const d of [-1, 1]) { poly(g, [[d * 5, -9], [d * 12, -15], [d * 14, -26], [d * 9, -13], [d * 9, -7]]); inked(g, acc, 4); }
        break;
      case 'tophat':
        g.beginPath(); g.roundRect(-15, -12, 30, 5, 2); inked(g, '#2a2235', 4);
        g.beginPath(); g.roundRect(-9, -33, 18, 23, 2); inked(g, '#2a2235', 4);
        g.fillStyle = acc; g.fillRect(-9, -16, 18, 4);
        break;
      case 'beanie':
        g.beginPath(); g.arc(0, -3, 12, Math.PI, 0); g.closePath(); inked(g, acc, 4);
        g.beginPath(); g.roundRect(-12.5, -7, 25, 6, 2); inked(g, acc, 4);
        g.fillStyle = '#fff6e4'; disc(g, 0, -16, 4.5); inked(g, '#fff6e4', 3);
        break;
      case 'halo': {
        const y = -22 + Math.sin(spin * 0.4) * 1.5;
        g.lineWidth = 7; g.strokeStyle = INK; g.beginPath(); g.ellipse(0, y, 11, 3.6, 0, 0, TAU); g.stroke();
        g.lineWidth = 3; g.strokeStyle = '#ffe27a'; g.stroke();
        break;
      }
      case 'antenna': {
        const tx = 5 * fc + Math.sin(spin * 0.7) * 3, ty = -27;
        g.lineCap = 'round'; g.strokeStyle = INK; g.lineWidth = 5; g.beginPath(); g.moveTo(0, -9); g.quadraticCurveTo(fc * 1, -20, tx, ty); g.stroke();
        g.strokeStyle = '#d6d0de'; g.lineWidth = 2; g.stroke();
        disc(g, tx, ty, 4.2); inked(g, acc, 3);
        break;
      }
      default: break; // none, scarf (drawn round the neck instead)
    }
  }

  /** Eyes, relative to the head centre. (ex, ey) is where the gaze is centred. */
  function eyes(g, kind, ex, ey, alive, shut, acc) {
    g.strokeStyle = g.fillStyle = INK; g.lineWidth = 2.4; g.lineCap = 'round';
    const cross = (x, y, r) => { g.beginPath(); g.moveTo(x - r, y - r); g.lineTo(x + r, y + r); g.moveTo(x + r, y - r); g.lineTo(x - r, y + r); g.stroke(); };
    const bar = (fill, w) => {
      g.save(); g.translate(ex, ey); if (!alive) g.rotate(0.35);
      g.beginPath(); g.roundRect(-w, -2.8, w * 2, 5.6, 2.4); inked(g, fill, 2.4);
      g.strokeStyle = '#ffffff'; g.lineWidth = 1.3; g.beginPath(); g.moveTo(-w + 2.5, -0.8); g.lineTo(-w + 5, -0.8); g.stroke();
      g.restore();
    };
    if (kind === 'shades') return bar(INK, 7.6);
    if (kind === 'visor') return bar(acc, 9);
    if (kind === 'cyclops') {
      if (!alive) return cross(ex, ey, 3);
      if (shut) { g.beginPath(); g.moveTo(ex - 4, ey); g.lineTo(ex + 4, ey); g.stroke(); return; }
      g.fillStyle = '#ffffff'; disc(g, ex, ey, 4.4); g.fill(); g.lineWidth = 1.6; g.stroke();
      g.fillStyle = INK; disc(g, ex + (ex > 0 ? 1.2 : ex < 0 ? -1.2 : 0), ey + 0.4, 2.2); g.fill();
      return;
    }
    for (const s of [-3.4, 3.4]) {
      const x = ex + s;
      if (!alive) { cross(x, ey, 2); continue; }
      if (kind === 'wide') {
        if (shut) { g.beginPath(); g.moveTo(x - 2.6, ey); g.lineTo(x + 2.6, ey); g.stroke(); continue; }
        g.fillStyle = '#ffffff'; disc(g, x, ey, 3.1); g.fill(); g.lineWidth = 1.2; g.stroke(); g.lineWidth = 2.4;
        g.fillStyle = INK; disc(g, x + ex * 0.18, ey + 0.3, 1.6); g.fill();
      } else if (kind === 'sleepy') {
        g.beginPath(); g.ellipse(x, ey + 0.6, 2, shut ? 0.5 : 1.5, 0, 0, Math.PI); g.fill();
        g.lineWidth = 1.6; g.beginPath(); g.moveTo(x - 2.4, ey + 0.4); g.lineTo(x + 2.4, ey + 0.4); g.stroke(); g.lineWidth = 2.4;
      } else {
        g.beginPath(); g.ellipse(x, ey, 1.9, shut ? 0.5 : 3, 0, 0, TAU); g.fill();
        if (kind === 'angry') {
          const out = Math.sign(s);
          g.lineWidth = 2; g.beginPath(); g.moveTo(ex + out * 6.2, ey - 6); g.lineTo(ex + out * 1.2, ey - 3.6); g.stroke(); g.lineWidth = 2.4;
        }
      }
    }
  }

  /** The second half of a noodle limb (middle joint to end), drawn exactly on the curve. */
  function lowerHalf(g, r, m, e) {
    const cx = m.x * 1.5 - (r.x + e.x) * 0.25, cy = m.y * 1.5 - (r.y + e.y) * 0.25;
    g.moveTo(0.25 * r.x + 0.5 * cx + 0.25 * e.x, 0.25 * r.y + 0.5 * cy + 0.25 * e.y);
    g.quadraticCurveTo((cx + e.x) / 2, (cy + e.y) / 2, e.x, e.y);
  }

  function fighter(g, f, rig, tick) {
    const P = rig.p, skin = f.skin || NR.defaultSkin(f.slot);
    const color = rig.flash > 0 ? '#ffffff' : NR.skinColor(skin), acc = NR.skinAccent(skin);
    if (f.inv && Math.floor(tick / 4) % 2) g.globalAlpha = 0.45;
    const wpn = NR.WEAPONS[f.w], active = f.st === NR.ST.ACTIVE;
    const limbRoot = (r) => (r === 'neck' ? { x: P.neck.x, y: P.neck.y + 3 } : P[r]);

    if (skin.h === 'headband') ribbon(g, rig.tail, 4, acc);

    // Limbs and spine: one pass of outline, one of colour, so joints merge cleanly.
    g.lineCap = 'round'; g.lineJoin = 'round';
    const body = () => {
      g.beginPath(); g.moveTo(P.hip.x, P.hip.y); g.lineTo(P.neck.x, P.neck.y); g.lineTo(P.head.x, P.head.y);
      for (const [r, m, e] of NR.LIMBS) noodle(g, limbRoot(r), P[m], P[e]);
    };
    body(); g.strokeStyle = INK; g.lineWidth = 12.5; g.stroke();
    g.fillStyle = INK; disc(g, P.head.x, P.head.y, 14); g.fill();
    body(); g.strokeStyle = color; g.lineWidth = 7; g.stroke();
    g.fillStyle = color; disc(g, P.head.x, P.head.y, 11); g.fill();

    // Pattern, in the accent colour, over the body colour.
    if (skin.p === 'stripes') {
      body(); g.strokeStyle = acc; g.lineWidth = 7; g.lineCap = 'butt'; g.setLineDash([3.5, 6]); g.stroke(); g.setLineDash([]); g.lineCap = 'round';
    } else if (skin.p === 'socks' || skin.p === 'twotone') {
      g.beginPath();
      for (const [r, m, e] of NR.LIMBS) {
        if (skin.p === 'socks' && r === 'hip') lowerHalf(g, P[r], P[m], P[e]);
        if (skin.p === 'twotone' && r === 'neck') noodle(g, limbRoot(r), P[m], P[e]);
      }
      g.strokeStyle = acc; g.lineWidth = 7; g.stroke();
    } else if (skin.p === 'gloves') {
      g.fillStyle = acc; for (const k of ['handA', 'handB', 'footA', 'footB']) { disc(g, P[k].x, P[k].y, 4.6); g.fill(); }
    } else if (skin.p === 'spots') {
      g.fillStyle = acc; for (const t of [0.3, 0.7]) { disc(g, NR.lerp(P.hip.x, P.neck.x, t), NR.lerp(P.hip.y, P.neck.y, t), 2.3); g.fill(); }
    }

    if (skin.h === 'scarf') {
      ribbon(g, rig.tail.slice(0, 5), 6, acc);
      g.strokeStyle = acc; g.lineWidth = 7; g.beginPath(); g.moveTo(P.neck.x - 6, P.neck.y - 2); g.lineTo(P.neck.x + 6, P.neck.y - 1); g.stroke();
    }

    // Face and headgear
    g.save(); g.translate(P.head.x, P.head.y);
    g.rotate(Math.atan2(P.head.y - P.neck.y, P.head.x - P.neck.x) + Math.PI / 2);
    if (skin.p === 'spots') { g.fillStyle = acc; for (const [x, y, r] of [[-5 * f.fc, -5, 2.4], [6 * f.fc, -6, 1.7], [-6 * f.fc, 5, 1.5]]) { disc(g, x, y, r); g.fill(); } }
    gear(g, skin.h, f.fc, tick * (0.15 + Math.abs(f.vx) * 0.06 + (f.g ? 0 : 0.35)), acc);
    const ex = active ? Math.cos(f.aim) * 4.4 : 0, ey = active ? Math.sin(f.aim) * 3 + 1 : 1;
    eyes(g, skin.e, ex, ey, active, rig.blink % 190 < 6, acc);
    g.restore();

    // Weapon in hand
    if (wpn && active) {
      let a = f.aim;
      const hand = P.handA, flip = f.fc < 0;
      if (f.ak && f.ak === f.w) a = NR.swingAngle(wpn, f.at, f.aa, f.fc);
      else if (wpn.kind === 'melee' && !wpn.stab) a = NR.swingAngle(wpn, 0, f.aim, f.fc);
      if (wpn.kind === 'gun') a -= f.kk * 0.025 * f.fc;
      weapon(g, f.w, hand.x, hand.y, a, { flip: flip && f.w !== 'bomb', fuse: f.fu });
      // Motion smear on the damaging part of a swing
      if (f.ak === f.w && !wpn.stab && f.at >= wpn.wind && f.at < wpn.wind + wpn.act + 2) {
        const from = NR.swingAngle(wpn, wpn.wind, f.aa, f.fc), sx = P.neck.x, sy = P.neck.y + 3;
        g.globalAlpha = 0.5; g.fillStyle = '#fffaf0'; g.beginPath();
        g.arc(sx, sy, wpn.reach + 6, from, a, f.fc < 0); g.arc(sx, sy, wpn.reach * 0.62, a, NR.lerp(from, a, 0.3), f.fc > 0); g.fill();
      }
      g.fillStyle = skin.p === 'gloves' || skin.p === 'twotone' ? acc : color; disc(g, hand.x, hand.y, 4.6); g.fill();
    }
    g.globalAlpha = 1;
  }

  /** Just a head, for the HUD and menus. Takes a skin (or a slot number, for its default). */
  function portrait(g, skin, x, y, scale) {
    if (typeof skin === 'number') skin = NR.defaultSkin(skin);
    const acc = NR.skinAccent(skin);
    g.save(); g.translate(x, y); g.scale(scale, scale);
    g.fillStyle = INK; disc(g, 0, 0, 14); g.fill(); g.fillStyle = NR.skinColor(skin); disc(g, 0, 0, 11); g.fill();
    if (skin.h === 'scarf') { g.strokeStyle = INK; g.lineWidth = 11; g.lineCap = 'round'; g.beginPath(); g.moveTo(-9, 13); g.lineTo(9, 13); g.stroke(); g.strokeStyle = acc; g.lineWidth = 6; g.stroke(); }
    if (skin.p === 'spots') { g.fillStyle = acc; for (const [px, py, r] of [[-5, -5, 2.4], [6, -6, 1.7], [-6, 5, 1.5]]) { disc(g, px, py, r); g.fill(); } }
    gear(g, skin.h, 1, 0.4, acc);
    eyes(g, skin.e, 3.5, 1, true, false, acc);
    g.restore();
  }

  // ==================================================================== logo

  // Letters as single strokes on a 10 x 14 grid, so the title is made of noodles too.
  const GLYPH = {
    N: [[[0, 14], [0, 0], [9, 14], [9, 0]]],
    O: [[[5, 0], [0.6, 2], [0, 7], [0.6, 12], [5, 14], [9.4, 12], [10, 7], [9.4, 2], [5, 0]]],
    D: [[[0, 0], [0, 14], [5, 13.6], [9, 10.5], [9.4, 7], [9, 3.5], [5, 0.4], [0, 0]]],
    L: [[[0, 0], [0, 14], [7.5, 14]]],
    E: [[[8, 0], [0, 0], [0, 14], [8, 14]], [[0, 7], [6.5, 7]]],
    R: [[[0, 14], [0, 0], [6, 0], [9, 2], [9, 5.5], [6, 7.5], [0, 7.5]], [[4.5, 7.5], [9.5, 14]]],
    I: [[[0, 0], [0, 14]]],
    T: [[[0, 0], [10, 0]], [[5, 0], [5, 14]]]
  };
  const WIDTH = { N: 9, O: 10, D: 9.4, L: 7.5, E: 8, R: 9.5, I: 0, T: 10 };

  function logoLine(g, word, x, y, u, color, time) {
    g.lineCap = g.lineJoin = 'round';
    const paths = []; let cx = x;
    for (const ch of word) {
      for (const stroke of GLYPH[ch]) paths.push(stroke.map(([px, py]) => {
        const X = cx + px * u, Y = y + py * u;
        return [X + Math.sin(time * 1.7 + Y * 0.03 + X * 0.011) * u * 0.32, Y + Math.cos(time * 1.4 + X * 0.021) * u * 0.4];
      }));
      cx += (WIDTH[ch] + 5.2) * u;
    }
    for (const [lw, c] of [[5.6, INK], [3.3, color]]) {
      g.strokeStyle = c; g.lineWidth = lw * u; g.beginPath();
      for (const p of paths) p.forEach(([a, b], i) => (i ? g.lineTo(a, b) : g.moveTo(a, b)));
      g.stroke();
    }
    return cx - x;
  }

  NR.art = { INK, PAL, stageBackdrop, belts, plank, hazardBack, hazardFront, weapon, item, prop, shot, fighter, portrait, logoLine };
})(globalThis.NR);
