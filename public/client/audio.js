/*
 * audio.js: every sound is synthesised on the spot with the Web Audio API, so
 * there are no audio files. Each recipe layers filtered noise and swept tones.
 */
(function (NR) {
  'use strict';

  let ctx = null, master = null, noise = null;
  const last = {}; // when each sound last played, to stop machine-gun stacking

  function start() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    const squash = ctx.createDynamicsCompressor();
    master = ctx.createGain();
    master.connect(squash); squash.connect(ctx.destination);
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    setVolume(NR.settings.volume);
  }

  function setVolume(v) { if (master) master.gain.value = v * v * 0.9; }

  function out(pan, vol, len, delay) {
    const g = ctx.createGain(), t = ctx.currentTime + delay;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + len);
    if (ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = pan; g.connect(p); p.connect(master); } else g.connect(master);
    return g;
  }

  function tone(pan, type, f0, f1, len, vol, delay = 0) {
    const o = ctx.createOscillator(), t = ctx.currentTime + delay;
    o.type = type;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + len);
    o.connect(out(pan, vol, len, delay)); o.start(t); o.stop(t + len);
  }

  function hiss(pan, filter, f0, f1, len, vol, q = 1, delay = 0) {
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), t = ctx.currentTime + delay;
    s.buffer = noise; s.playbackRate.value = 0.8 + Math.random() * 0.4;
    f.type = filter; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + len);
    s.connect(f); f.connect(out(pan, vol, len, delay)); s.start(t, Math.random() * 0.4, len + 0.02);
  }

  const R = {
    swing: (p) => hiss(p, 'bandpass', 700, 2200, 0.12, 0.22, 2),
    hit: (p, k) => { tone(p, 'triangle', 210, 55, 0.14, 0.5 + k * 0.4); hiss(p, 'lowpass', 2600, 300, 0.1, 0.5); },
    slice: (p) => { hiss(p, 'highpass', 5200, 2400, 0.14, 0.4); tone(p, 'triangle', 260, 80, 0.1, 0.35); },
    crack: (p) => { tone(p, 'square', 320, 70, 0.1, 0.28); hiss(p, 'bandpass', 1800, 500, 0.16, 0.7); },
    jump: (p) => tone(p, 'sine', 240, 470, 0.1, 0.13),
    land: (p) => hiss(p, 'lowpass', 500, 120, 0.1, 0.3),
    thud: (p) => { tone(p, 'sine', 120, 38, 0.2, 0.6); hiss(p, 'lowpass', 900, 150, 0.12, 0.4); },
    shot: (p) => { hiss(p, 'lowpass', 5200, 400, 0.15, 0.55); tone(p, 'square', 380, 70, 0.09, 0.2); },
    scatter: (p) => { hiss(p, 'lowpass', 4200, 180, 0.34, 0.95); tone(p, 'sawtooth', 190, 36, 0.2, 0.35); },
    disc: (p) => { tone(p, 'triangle', 900, 1500, 0.12, 0.25); hiss(p, 'bandpass', 2400, 4000, 0.1, 0.2, 4); },
    rocket: (p) => { hiss(p, 'bandpass', 400, 1500, 0.4, 0.8); tone(p, 'sawtooth', 110, 50, 0.3, 0.25); },
    boom: (p) => { hiss(p, 'lowpass', 1900, 55, 0.8, 1.3); tone(p, 'sine', 115, 26, 0.6, 1.1); },
    ping: (p) => tone(p, 'sine', 1700, 1250, 0.13, 0.18),
    parry: (p) => { tone(p, 'triangle', 2300, 1900, 0.22, 0.3); tone(p, 'sine', 3150, 2900, 0.16, 0.15); },
    pickup: (p) => { tone(p, 'triangle', 520, 560, 0.06, 0.22); tone(p, 'triangle', 800, 840, 0.09, 0.22, 0.05); },
    throw: (p) => hiss(p, 'bandpass', 500, 1500, 0.18, 0.28, 1.5),
    smash: (p) => { hiss(p, 'bandpass', 1300, 260, 0.26, 0.9); tone(p, 'square', 170, 60, 0.1, 0.22); },
    sizzle: (p) => hiss(p, 'highpass', 3200, 1600, 0.4, 0.22),
    ko: (p) => { tone(p, 'sawtooth', 430, 48, 0.5, 0.35); hiss(p, 'lowpass', 1500, 80, 0.4, 0.5); },
    tick: () => tone(0, 'square', 440, 440, 0.08, 0.14),
    go: () => { tone(0, 'square', 880, 880, 0.26, 0.16); tone(0, 'square', 660, 660, 0.26, 0.12); },
    win: () => [523, 659, 784, 1047].forEach((f, i) => tone(0, 'square', f, f, 0.2, 0.13, i * 0.1)),
    draw: () => [392, 330, 262].forEach((f, i) => tone(0, 'square', f, f, 0.22, 0.12, i * 0.14)),
    move: () => tone(0, 'triangle', 660, 700, 0.04, 0.1),
    ok: () => { tone(0, 'square', 440, 460, 0.05, 0.1); tone(0, 'square', 660, 680, 0.08, 0.1, 0.05); }
  };

  /** Play a named sound; `x` is a world position used for panning. */
  function play(name, x = NR.C.W / 2, k = 0) {
    if (!ctx || ctx.state !== 'running' || !NR.settings.volume) return;
    const now = ctx.currentTime;
    if (now - (last[name] || 0) < 0.03) return;
    last[name] = now;
    R[name](NR.clamp((x / NR.C.W) * 1.6 - 0.8, -0.8, 0.8), k);
  }

  NR.audio = { start, play, setVolume };
})(globalThis.NR);
