/* Headless checks of the rules and physics. Run with: npm test */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const NR = require('../load-shared.js');
const { C, ST, BTN } = NR;

const duel = (stage = 'yard', extra = {}) => new NR.Sim({ stage, seed: 7, rules: { mode: 'rounds', target: 3 }, roster: [{ id: 0, slot: 0 }, { id: 1, slot: 1 }], ...extra });
const run = (sim, n, inputs = {}) => { for (let i = 0; i < n; i++) sim.step(typeof inputs === 'function' ? inputs(i) : inputs); };
const place = (f, x, y) => { Matter.Body.setPosition(f.body, { x, y }); Matter.Body.setVelocity(f.body, { x: 0, y: 0 }); };

// A long flat floor, so heavy knockback cannot end the round early.
NR.STAGES.lab = { name: 'Lab', gravity: 1, solids: [[-200, 700, 2000, 400]], planks: [], hazards: [], props: [], spawns: [[300, 650], [600, 650]] };

test('fighters settle upright on the ground on every stage', () => {
  for (const stage of NR.STAGE_IDS) {
    const sim = duel(stage);
    run(sim, C.COUNTDOWN - 5);
    for (const f of sim.fighters) {
      assert.equal(f.st, ST.ACTIVE, stage);
      assert.ok(f.ground, `${stage}: fighter ${f.id} is standing`);
      assert.ok(Math.abs(f.body.angle) < 0.01);
    }
  }
});

test('running and jumping reach the expected speed and height', () => {
  const sim = duel(); run(sim, C.COUNTDOWN);
  const f = sim.fighters[0];
  run(sim, 25, { 0: { m: BTN.R, a: 0 } });
  assert.ok(Math.abs(f.body.velocity.x - C.RUN) < 0.5, `speed ${f.body.velocity.x}`);
  place(f, 600, 663); run(sim, 5);
  const y0 = f.body.position.y; let top = y0;
  for (let i = 0; i < 45; i++) { sim.step({ 0: { m: BTN.U, a: 0 } }); top = Math.min(top, f.body.position.y); }
  assert.ok(y0 - top > 140 && y0 - top < 180, `jump height ${y0 - top}`);
});

test('planks: jump up through, stand, drop down', () => {
  const sim = duel(); run(sim, C.COUNTDOWN);
  const f = sim.fighters[0];
  place(f, 400, 663); run(sim, 5);
  run(sim, 70, (i) => ({ 0: { m: i < 30 ? BTN.U : 0, a: 0 } }));
  assert.ok(Math.abs(f.body.position.y - (565 - C.HULL_H / 2)) < 2, `on plank, y=${f.body.position.y}`);
  run(sim, 60, (i) => ({ 0: { m: i < 4 ? BTN.D : 0, a: 0 } }));
  assert.ok(f.body.position.y > 650, 'dropped through');
});

test('punch hurts, kick knocks down, and the victim gets back up', () => {
  const sim = duel(); run(sim, C.COUNTDOWN);
  const [a, b] = sim.fighters;
  place(a, 400, 663); place(b, 440, 663); run(sim, 3);
  run(sim, 12, (i) => ({ 0: { m: i === 0 ? BTN.ATK : 0, a: 0 } }));
  assert.ok(b.hp < 100, 'punch landed');
  run(sim, 40); place(a, 400, 663); place(b, 440, 663); sim.items = []; run(sim, 3);
  run(sim, 14, (i) => ({ 0: { m: i === 0 ? BTN.GRAB : 0, a: 0 } }));
  assert.equal(b.st, ST.RAGDOLL, 'kick ragdolls');
  run(sim, 180);
  assert.equal(b.st, ST.ACTIVE, 'recovered');
  assert.ok(Math.abs(b.body.angle) < 0.01 && b.ground, 'standing again');
});

test('every weapon can be picked up, used on someone, and thrown', () => {
  for (const k of NR.SPAWNABLE) {
    const w = NR.WEAPONS[k], sim = duel('lab'); run(sim, C.COUNTDOWN);
    sim.nextDrop = 1e9;
    const [a, b] = sim.fighters;
    const gap = w.kind === 'melee' ? w.reach - 10 : 190;
    place(a, 350, 663); place(b, 350 + gap, 663); run(sim, 3);
    sim.addItem(k, 350, 670); run(sim, 2);
    run(sim, 10, (i) => ({ 0: { m: i === 0 ? BTN.GRAB : 0, a: 0 } }));
    assert.equal(a.weapon, k, `picked up ${k}`);
    run(sim, 130, (i) => ({ 0: { m: i === 0 ? BTN.ATK : 0, a: 0 } }));
    assert.ok(b.hp < 100, `${k} did damage`);
    if (a.weapon) {
      run(sim, 40); place(a, 350, 663); place(b, 560, 663); if (b.st === ST.RAGDOLL) sim.standUp(b);
      b.hp = 100; run(sim, 20); place(b, 560, 663);
      run(sim, 30, (i) => ({ 0: { m: i === 0 ? BTN.GRAB : 0, a: 0 } }));
      assert.equal(a.weapon, null, `threw ${k}`);
      assert.ok(b.hp < 100, `thrown ${k} hit`);
    }
  }
});

test('falling off counts as a death and ends the round', () => {
  const sim = duel(); run(sim, C.COUNTDOWN);
  place(sim.fighters[1], 800, 800); run(sim, 60);
  assert.equal(sim.fighters[1].st, ST.GONE);
  assert.ok(sim.over); assert.equal(sim.winner, 0);
});

test('lives mode respawns until lives run out', () => {
  const sim = duel('yard', { rules: { mode: 'lives', target: 2 } }); run(sim, C.COUNTDOWN);
  const f = sim.fighters[1];
  place(f, 800, 800); run(sim, 60); assert.equal(f.lives, 1); assert.ok(!sim.over);
  run(sim, C.RESPAWN + 5); assert.equal(f.st, ST.ACTIVE); assert.equal(f.hp, 100);
  f.inv = 0; place(f, 800, 800); run(sim, 60); assert.ok(sim.over);
});

test('snapshots survive packing', () => {
  const sim = duel(); run(sim, 400);
  const s = sim.snapshot(), r = NR.unpackSnap(JSON.parse(JSON.stringify(NR.packSnap(s))));
  assert.equal(r.tick, s.tick); assert.equal(r.f.length, 2); assert.equal(r.i.length, s.i.length);
  assert.ok(Math.abs(r.f[0].x - s.f[0].x) < 0.1);
});

test('four-bot matches finish on every stage without physics blowing up', () => {
  for (const stage of NR.STAGE_IDS) for (const mode of ['rounds', 'lives']) {
    const roster = [0, 1, 2, 3].map((i) => ({ id: i, slot: i, name: 'b' + i, bot: i % 2 ? 'hard' : 'normal' }));
    const match = new NR.Match({ roster, rules: { mode, target: 2 }, stage, seed: 42 });
    const causes = {}; let ticks = 0, worst = 0; const t0 = performance.now();
    while (!match.done && ticks < 60 * 60 * 12) {
      match.step({}); ticks++;
      for (const e of match.sim.drainEvents()) if (e.t === 'ko') causes[e.k] = (causes[e.k] || 0) + 1;
      for (const f of match.sim.fighters) {
        assert.ok(Number.isFinite(f.body.position.x + f.body.position.y + f.body.angle), `${stage}: finite`);
        worst = Math.max(worst, f.body.speed);
      }
    }
    assert.ok(match.done, `${stage}/${mode} finished`);
    console.log(`${stage}/${mode}: ${match.round} rounds, ${(ticks / 60).toFixed(0)}s game time, ${((performance.now() - t0) / ticks).toFixed(3)}ms/tick, KOs ${JSON.stringify(causes)}`);
  }
});
