/*
 * stages.js: stage layouts as data.
 *
 * solids    [x, y, w, h]  blocks you cannot pass through (top-left corner, size)
 * planks    { x, y, w }   thin platforms you can jump up through and drop down from
 *             ax, ay, period, phase   makes it glide back and forth
 *             crumble: true           falls away shortly after being stood on
 * belts     conveyor speed per solid, by index
 * hazards   see hazardAt() below
 * props     crates and explosive barrels: [kind, x, y]
 *
 * Anything that moves is a pure function of the tick number. That means the
 * server never has to send platform or hazard positions: every client already
 * knows where they are.
 */
(function (NR) {
  'use strict';

  NR.PLANK_H = 14;

  NR.STAGES = {
    yard: {
      name: 'Topple Yard', blurb: 'Mind the wrecking ball.',
      gravity: 1, ice: false,
      solids: [[90, 700, 610, 460], [900, 700, 610, 460]],
      planks: [
        { x: 300, y: 565, w: 200 }, { x: 1100, y: 565, w: 200 },
        { x: 650, y: 560, w: 300 },
        { x: 480, y: 425, w: 180 }, { x: 940, y: 425, w: 180 },
        { x: 230, y: 330, w: 150 }, { x: 1220, y: 330, w: 150 }
      ],
      hazards: [{ type: 'ball', x: 800, y: -80, len: 545, amp: 1.0, period: 330, r: 46 }],
      props: [['crate', 240, 670], ['crate', 285, 670], ['crate', 262, 625], ['barrel', 1330, 665], ['crate', 1150, 530]],
      spawns: [[380, 650], [1220, 650], [560, 380], [1040, 380]]
    },

    slag: {
      name: 'Slag Works', blurb: 'The floor rises. Then it eats you.',
      gravity: 1, ice: false,
      solids: [[70, 620, 290, 44], [1240, 620, 290, 44], [620, 690, 360, 44]],
      planks: [
        { x: 415, y: 590, w: 140, ay: 95, period: 360 },
        { x: 1045, y: 590, w: 140, ay: 95, period: 360, phase: Math.PI },
        { x: 640, y: 545, w: 320 },
        { x: 230, y: 470, w: 170 }, { x: 1200, y: 470, w: 170 },
        { x: 560, y: 400, w: 180 }, { x: 860, y: 400, w: 180 }
      ],
      hazards: [{ type: 'lava', lo: 850, hi: 672, period: 1080 }],
      props: [['barrel', 800, 650], ['crate', 130, 590], ['crate', 1470, 590]],
      spawns: [[200, 570], [1400, 570], [650, 350], [950, 350]]
    },

    ripcut: {
      name: 'Rip Cut', blurb: 'Belts run toward the blades.',
      gravity: 1, ice: false,
      solids: [[90, 710, 500, 450], [1010, 710, 500, 450], [735, 710, 130, 450]],
      belts: { 0: 1.7, 1: -1.7 },
      planks: [
        { x: 230, y: 575, w: 220 }, { x: 1150, y: 575, w: 220 },
        { x: 650, y: 570, w: 300 },
        { x: 390, y: 440, w: 170 }, { x: 1040, y: 440, w: 170 },
        { x: 690, y: 310, w: 220 }
      ],
      hazards: [
        { type: 'saw', x: 662, y: 775, r: 56, ay: 34, period: 260 },
        { type: 'saw', x: 938, y: 775, r: 56, ay: 34, period: 260, phase: Math.PI },
        { type: 'saw', x: 800, y: 432, r: 32, ax: 170, period: 400, track: true }
      ],
      props: [['crate', 170, 680], ['barrel', 1260, 545], ['crate', 1420, 680], ['crate', 340, 545]],
      spawns: [[260, 660], [1340, 660], [470, 390], [1130, 390]]
    },

    thinice: {
      name: 'Thin Ice', blurb: 'Slippery, brittle, and it falls from the ceiling.',
      gravity: 1, ice: true,
      solids: [[430, 700, 740, 70]],
      planks: [
        { x: 230, y: 635, w: 200, crumble: true }, { x: 1170, y: 635, w: 200, crumble: true },
        { x: 420, y: 530, w: 180, crumble: true }, { x: 1000, y: 530, w: 180, crumble: true },
        { x: 670, y: 560, w: 260 },
        { x: 230, y: 415, w: 200 }, { x: 1170, y: 415, w: 200 },
        { x: 690, y: 395, w: 220, crumble: true }
      ],
      hazards: [{ type: 'icicles', every: 95, xs: [300, 430, 560, 690, 800, 910, 1040, 1170, 1300] }],
      props: [['crate', 800, 670], ['barrel', 1060, 665]],
      spawns: [[560, 650], [1040, 650], [330, 365], [1270, 365]]
    },

    orbit: {
      name: 'Dead Orbit', blurb: 'Low gravity. Faulty security grid.',
      gravity: 0.5, ice: false,
      solids: [[240, 700, 400, 44], [960, 700, 400, 44]],
      planks: [
        { x: 640, y: 770, w: 130, ax: 0, ay: 0 }, { x: 830, y: 770, w: 130 },
        { x: 730, y: 555, w: 140, ax: 260, period: 620 },
        { x: 190, y: 500, w: 220 }, { x: 1190, y: 500, w: 220 },
        { x: 500, y: 350, w: 200 }, { x: 900, y: 350, w: 200 }
      ],
      hazards: [
        { type: 'laser', x: 0, y: 452, w: 1600, h: 18, period: 720, at: 0 },
        { type: 'laser', x: 431, y: -300, w: 18, h: 1500, period: 720, at: 240 },
        { type: 'laser', x: 1151, y: -300, w: 18, h: 1500, period: 720, at: 240 },
        { type: 'laser', x: 0, y: 662, w: 1600, h: 18, period: 720, at: 480 }
      ],
      props: [['crate', 300, 670], ['crate', 1300, 670], ['barrel', 600, 320], ['barrel', 1000, 320]],
      spawns: [[340, 650], [1260, 650], [550, 300], [1050, 300]]
    }
  };
  NR.STAGE_IDS = Object.keys(NR.STAGES);

  const TAU = Math.PI * 2;

  /** Position of a plank at a tick (top-left corner). */
  NR.plankAt = (p, tick) => {
    if (!p.period) return { x: p.x, y: p.y };
    const k = Math.sin((tick / p.period) * TAU + (p.phase || 0));
    return { x: p.x + (p.ax || 0) * k, y: p.y + (p.ay || 0) * k };
  };

  const LASER_WARN = 90, LASER_ON = 45;

  /**
   * Where a hazard is, and whether it hurts, at a tick.
   *   circle hazards (ball, saw):  { x, y, r }
   *   box hazards (lava, laser):   { x, y, w, h, on, warn }  warn runs 0..1
   */
  NR.hazardAt = (h, tick) => {
    if (h.type === 'ball') {
      const a = h.amp * Math.sin((tick / h.period) * TAU);
      return { x: h.x + Math.sin(a) * h.len, y: h.y + Math.cos(a) * h.len, r: h.r, on: true };
    }
    if (h.type === 'saw') {
      const k = Math.sin((tick / h.period) * TAU + (h.phase || 0));
      return { x: h.x + (h.ax || 0) * k, y: h.y + (h.ay || 0) * k, r: h.r, on: true };
    }
    if (h.type === 'lava') {
      // Stays low for most of the cycle, then surges.
      const s = Math.max(0, Math.sin((tick / h.period) * TAU - 0.9));
      return { x: -600, y: NR.lerp(h.lo, h.hi, s * s * (3 - 2 * s)), w: 2800, h: 900, on: true, warn: s };
    }
    if (h.type === 'laser') {
      const t = (tick + h.period - h.at) % h.period;
      const on = t >= LASER_WARN && t < LASER_WARN + LASER_ON;
      return { x: h.x, y: h.y, w: h.w, h: h.h, on, warn: t < LASER_WARN ? t / LASER_WARN : 0 };
    }
    return { on: false }; // icicles are spawned as projectiles by the simulation
  };
})(globalThis.NR);
