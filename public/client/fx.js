/*
 * fx.js: particles, screen shake, floating numbers, and the sound and picture
 * that go with each simulation event. Purely cosmetic.
 */
(function (NR) {
  'use strict';

  const TAU = Math.PI * 2, rnd = (a, b) => a + Math.random() * (b - a);
  const INK = '#140f1c';

  class Fx {
    constructor() { this.clear(); }
    clear() { this.parts = []; this.texts = []; this.rings = []; this.shake = 0; this.kick = 0; }

    add(p) {
      if (this.parts.length > 420) this.parts.shift();
      this.parts.push(Object.assign({ vx: 0, vy: 0, g: 0.3, drag: 0.98, size: 4, life: 30, age: 0, rot: rnd(0, TAU), spin: rnd(-0.3, 0.3), shape: 'dot', color: '#fff' }, p));
    }
    burst(n, x, y, o) {
      for (let i = 0; i < n; i++) {
        const a = o.a === undefined ? rnd(0, TAU) : o.a + rnd(-1, 1) * (o.cone || 0.6), v = rnd(o.v * 0.3, o.v);
        this.add(Object.assign({}, o, { x: x + rnd(-4, 4), y: y + rnd(-4, 4), vx: Math.cos(a) * v, vy: Math.sin(a) * v, size: rnd(o.size * 0.5, o.size), life: rnd(o.life * 0.6, o.life) }));
      }
    }
    bump(n) { this.shake = Math.min(26, Math.max(this.shake, n)); }

    /**
     * React to one event from the simulation.
     * @param {object} ctx  { color(id), rig(id), reach }
     */
    event(e, ctx) {
      const play = NR.audio.play;
      switch (e.t) {
        case 'swing': play('swing', e.x); break;
        case 'jump': play('jump', e.x); this.burst(5, e.x, e.y, { v: 2.4, size: 6, life: 18, g: -0.02, color: '#fff6e4', a: -Math.PI / 2, cone: 1.5 }); break;
        case 'land': play('land', e.x); this.burst(6, e.x, e.y, { v: 3, size: 7, life: 18, g: -0.02, color: '#fff6e4', a: -Math.PI / 2, cone: 1.6 }); break;
        case 'hit': {
          const c = ctx.color(e.id), big = e.kb >= NR.C.RAGDOLL_KB, rig = ctx.rig(e.id);
          if (rig) rig.flash = 5;
          play(['blade', 'spear', 'saw'].includes(e.k) ? 'slice' : e.k === 'head' || e.k === 'bat' ? 'crack' : 'hit', e.x, Math.min(1, e.d / 30));
          this.burst(big ? 16 : 8, e.x, e.y, { v: big ? 11 : 7, size: big ? 8 : 6, life: 34, a: e.a, cone: 0.8, color: c, outline: true });
          this.rings.push({ x: e.x, y: e.y, r: big ? 40 : 22, age: 0, life: 10, star: true });
          this.bump(big ? 10 : 3 + e.d * 0.12);
          if (big) this.kick = 1;
          if (NR.settings.numbers && e.d > 1) this.texts.push({ x: e.x + rnd(-8, 8), y: e.y - 26, vy: -2.2, s: String(e.d), age: 0, life: 42, size: 18 + Math.min(20, e.d * 0.5), color: e.k === 'head' ? '#ffd23e' : '#fff' });
          break;
        }
        case 'shot': {
          play({ scatter: 'scatter', disc: 'disc', rocket: 'rocket' }[e.k] || 'shot', e.x);
          this.burst(e.k === 'scatter' ? 9 : 4, e.x, e.y, { v: 9, size: 9, life: 9, g: 0, a: e.a, cone: 0.35, color: '#ffe27a' });
          if (e.k !== 'disc' && e.k !== 'rocket') this.add({ x: e.x - Math.cos(e.a) * 20, y: e.y, vx: -Math.cos(e.a) * rnd(1, 3), vy: rnd(-5, -3), shape: 'box', size: 5, color: '#d99550', life: 40 });
          this.bump(e.k === 'scatter' || e.k === 'rocket' ? 8 : 2.5);
          break;
        }
        case 'boom':
          play('boom', e.x); this.bump(24); this.kick = 1;
          this.rings.push({ x: e.x, y: e.y, r: e.r, age: 0, life: 16 });
          this.burst(22, e.x, e.y, { v: 13, size: 26, life: 30, g: -0.06, drag: 0.88, color: '#ffb02e' });
          this.burst(14, e.x, e.y, { v: 8, size: 30, life: 46, g: -0.1, drag: 0.9, color: '#4a3d55' });
          this.burst(12, e.x, e.y, { v: 17, size: 8, life: 44, color: '#ff4b3e', shape: 'box', outline: true });
          break;
        case 'ko': {
          play('ko', e.x); this.bump(16); this.kick = 1.6;
          this.burst(30, NR.clamp(e.x, 20, NR.C.W - 20), Math.min(e.y, NR.C.H - 20), { v: 15, size: 12, life: 56, color: ctx.color(e.id), outline: true });
          break;
        }
        case 'splash': this.burst(14, NR.clamp(e.x, 10, NR.C.W - 10), Math.min(e.y, NR.C.H + 10), { v: 18, size: 9, life: 40, a: -Math.PI / 2, cone: 0.5, color: '#fff6e4' }); break;
        case 'thud': play('thud', e.x); this.bump(Math.min(12, e.v * 0.5)); this.burst(8, e.x, e.y, { v: 5, size: 8, life: 22, g: 0, color: '#fff6e4' }); break;
        case 'pickup': play('pickup', e.x); this.texts.push({ x: e.x, y: e.y - 40, vy: -1.1, s: NR.WEAPONS[e.k].name, age: 0, life: 55, size: 20, color: '#fff' }); break;
        case 'throw': play('throw', e.x); break;
        case 'parry': play('parry', e.x); this.bump(5); this.burst(10, e.x, e.y, { v: 10, size: 5, life: 16, g: 0, color: '#fff' }); break;
        case 'ping': play('ping', e.x); this.burst(5, e.x, e.y, { v: 6, size: 4, life: 14, color: '#ffe27a' }); break;
        case 'spark': this.burst(5, e.x, e.y, { v: 6, size: 4, life: 14, color: e.k === 'icicle' ? '#f1fcff' : '#ffe27a' }); if (e.k === 'icicle') play('smash', e.x); break;
        case 'clank': play('hit', e.x); this.burst(5, e.x, e.y, { v: 6, size: 6, life: 24, shape: 'box', color: '#d99550' }); this.bump(3); break;
        case 'smash': case 'break': play('smash', e.x); this.burst(13, e.x, e.y, { v: 9, size: 13, life: 46, shape: 'box', color: '#d99550', outline: true }); break;
        case 'crack': play('crack', e.x); this.burst(6, e.x, e.y, { v: 4, size: 6, life: 24, color: '#f1fcff' }); break;
        case 'crumble': play('smash', e.x); for (let i = 0; i < 16; i++) this.add({ x: e.x + rnd(-e.w / 2, e.w / 2), y: e.y, vx: rnd(-2, 2), vy: rnd(-3, 1), shape: 'box', size: rnd(8, 18), life: 50, color: '#e4fbff', outline: true }); break;
        case 'sizzle': play('sizzle', e.x); this.burst(8, e.x, e.y, { v: 7, size: 9, life: 30, a: -Math.PI / 2, cone: 0.7, color: '#ffb02e' }); break;
        case 'spawn': play('pickup', e.x); this.rings.push({ x: e.x, y: e.y, r: 60, age: 0, life: 18 }); break;
        case 'roundover': play(e.id === null ? 'draw' : 'win'); break;
      }
    }

    /** Advance one tick. */
    step() {
      for (const p of this.parts) { p.age++; p.x += p.vx; p.y += p.vy; p.vx *= p.drag; p.vy = p.vy * p.drag + p.g; p.rot += p.spin; }
      for (const t of this.texts) { t.age++; t.y += t.vy; t.vy *= 0.94; }
      for (const r of this.rings) r.age++;
      const alive = (o) => o.age < o.life;
      this.parts = this.parts.filter(alive); this.texts = this.texts.filter(alive); this.rings = this.rings.filter(alive);
      this.shake *= 0.86; this.kick *= 0.88;
    }

    draw(g) {
      for (const p of this.parts) {
        const s = p.size * (1 - p.age / p.life);
        if (s < 0.4) continue;
        if (p.shape === 'box') {
          g.save(); g.translate(p.x, p.y); g.rotate(p.rot);
          if (p.outline) { g.fillStyle = INK; g.fillRect(-s / 2 - 2.5, -s / 2 - 2.5, s + 5, s + 5); }
          g.fillStyle = p.color; g.fillRect(-s / 2, -s / 2, s, s * 0.7); g.restore();
        } else {
          if (p.outline) { g.fillStyle = INK; g.beginPath(); g.arc(p.x, p.y, s * 0.6 + 2.5, 0, TAU); g.fill(); }
          g.fillStyle = p.color; g.beginPath(); g.arc(p.x, p.y, s * 0.6, 0, TAU); g.fill();
        }
      }
      for (const r of this.rings) {
        const k = r.age / r.life;
        if (r.star) { // comic impact flash
          g.fillStyle = '#fffaf0'; g.beginPath(); const n = 9, R = r.r * (1 - k * 0.7);
          for (let i = 0; i < n * 2; i++) { const a = (i / (n * 2)) * TAU + r.x, d = i % 2 ? R * 0.38 : R; g.lineTo(r.x + Math.cos(a) * d, r.y + Math.sin(a) * d); }
          g.fill();
        } else { g.strokeStyle = '#fffaf0'; g.lineWidth = 16 * (1 - k); g.beginPath(); g.arc(r.x, r.y, r.r * Math.sqrt(k), 0, TAU); g.stroke(); }
      }
    }

    drawTexts(g) {
      g.textAlign = 'center'; g.lineJoin = 'round';
      for (const t of this.texts) {
        const k = t.age / t.life;
        g.globalAlpha = k > 0.7 ? (1 - k) / 0.3 : 1;
        g.font = `${t.size * (t.age < 5 ? 0.7 + t.age * 0.08 : 1)}px "Bowlby One", Impact, sans-serif`;
        g.lineWidth = 6; g.strokeStyle = INK; g.strokeText(t.s, t.x, t.y); g.fillStyle = t.color; g.fillText(t.s, t.x, t.y);
      }
      g.globalAlpha = 1;
    }
  }

  NR.Fx = Fx;
})(globalThis.NR);
