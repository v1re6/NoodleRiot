/*
 * Skins are cosmetic, but they come from other people's computers, so the
 * cleaning rules matter: only listed values survive, and colours never clash.
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const NR = require('../load-shared.js');
const { startServer } = require('../server.js');

globalThis.WebSocket = require('ws');
require('../public/client/net.js');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('cleanSkin keeps valid fields and replaces everything else with slot defaults', () => {
  assert.deepEqual(NR.cleanSkin(null, 2), NR.defaultSkin(2));
  assert.deepEqual(NR.cleanSkin({ c: 5, a: 1, h: 'crown', e: 'shades', p: 'stripes' }, 0), { c: 5, a: 1, h: 'crown', e: 'shades', p: 'stripes' });
  const junk = NR.cleanSkin({ c: 99, a: -1, h: 'toString', e: '__proto__', p: { x: 1 }, extra: 'nope' }, 1);
  assert.deepEqual(junk, NR.defaultSkin(1), 'out-of-range, inherited and odd values all fall back');
  assert.equal(Object.keys(junk).length, 5, 'no extra fields');
  assert.deepEqual(NR.cleanSkin({ c: 2.5, a: '3', h: 'CROWN' }, 3), NR.defaultSkin(3), 'no coercion');
  assert.deepEqual(NR.sanitizeSkin([1, 2, 3]), {});
  assert.deepEqual(NR.sanitizeSkin('crown'), {});
  assert.deepEqual(NR.sanitizeSkin({ h: 'halo' }), { h: 'halo' });
});

test('default skins reproduce the classic fighter looks', () => {
  NR.LOOKS.forEach((look, i) => {
    const s = NR.defaultSkin(i);
    assert.equal(NR.skinColor(s), look.color);
    assert.equal(s.h, look.gear);
  });
});

test('resolveSkins gives every fighter a unique body colour, lower slots first', () => {
  const roster = NR.resolveSkins([
    { id: 'b', slot: 2, skin: { c: 7 } },
    { id: 'a', slot: 0, skin: { c: 7 } },
    { id: 'c', slot: 3, skin: { c: 7 } },
    { id: 'd', slot: 1, skin: { c: 2 } } // takes slot 2's classic colour
  ]);
  const by = Object.fromEntries(roster.map((r) => [r.id, r.skin.c]));
  assert.equal(by.a, 7, 'slot 0 keeps its pick');
  assert.equal(by.d, 2);
  assert.equal(by.b, 0, "slot 2's classic colour is taken, so it gets the first free one");
  assert.equal(by.c, 3, 'slot 3 falls back to its classic colour');
  assert.equal(new Set(Object.values(by)).size, 4);
  // Bots and players without a skin get their slot's look.
  const plain = NR.resolveSkins([{ slot: 1, skin: null }, { slot: 3 }]);
  assert.deepEqual(plain[0].skin, NR.defaultSkin(1));
  assert.deepEqual(plain[1].skin, NR.defaultSkin(3));
});

test('randomSkin always produces a skin that survives cleaning unchanged', () => {
  const rand = NR.rng(7);
  for (let i = 0; i < 500; i++) {
    const s = NR.randomSkin(rand);
    assert.deepEqual(NR.cleanSkin(s, i % 4), s);
  }
});

test('a Match carries cleaned skins in its info, and the simulation ignores them', () => {
  const roster = [{ id: 1, slot: 0, name: 'A', bot: 'easy', skin: { c: 4, h: 'tophat' } }, { id: 2, slot: 1, name: 'B', bot: 'easy', skin: { c: 4, e: 'bogus' } }];
  const m = new NR.Match({ roster, rules: { mode: 'rounds', target: 1 }, stage: 'yard', seed: 3 });
  const info = m.info();
  assert.equal(info.roster[0].skin.c, 4);
  assert.equal(info.roster[0].skin.h, 'tophat');
  assert.notEqual(info.roster[1].skin.c, 4, 'clash settled');
  assert.equal(info.roster[1].skin.e, 'dots');
  // Same seed, different looks: identical fight.
  const plain = new NR.Match({ roster: roster.map((r) => Object.assign({}, r, { skin: null })), rules: { mode: 'rounds', target: 1 }, stage: 'yard', seed: 3 });
  for (let i = 0; i < 400; i++) { m.step({}); plain.step({}); }
  assert.deepEqual(m.sim.snapshot().f.map((f) => [f.x, f.y, f.hp]), plain.sim.snapshot().f.map((f) => [f.x, f.y, f.hp]));
});

test('server cleans skins from hello and skin messages and settles clashes', { timeout: 10000 }, async () => {
  const srv = await startServer(0);
  const url = NR.serverUrl('127.0.0.1', srv.port);
  const mk = (name, skin) => {
    const p = { lobby: null, round: null };
    p.conn = new NR.Connection(url, name, { lobby: (d) => { p.lobby = d; }, round: (d) => { p.round = d; } }, skin);
    return p;
  };
  try {
    const a = mk('Ann', { c: 6, a: 2, h: 'crown', e: 'angry', p: 'spots', evil: '<script>' });
    await wait(200);
    const b = mk('Bob', { c: 6, h: 'nonsense', e: 'wide' });
    await wait(300);
    const slotOf = (p, id) => p.lobby.slots.find((s) => s && s.id === id);
    assert.deepEqual(slotOf(a, a.conn.id).skin, { c: 6, a: 2, h: 'crown', e: 'angry', p: 'spots' });
    const bs = slotOf(a, b.conn.id).skin;
    assert.notEqual(bs.c, 6, "Bob sits in a later slot, so Ann keeps the colour");
    assert.equal(bs.h, NR.defaultSkin(1).h, 'bad hat replaced by the slot default');
    assert.equal(bs.e, 'wide');

    // Restyling in the lobby.
    b.conn.send({ t: 'skin', skin: { c: 9, h: 'halo', p: 'gloves' } });
    await wait(200);
    assert.deepEqual(slotOf(a, b.conn.id).skin, Object.assign(NR.defaultSkin(1), { c: 9, h: 'halo', p: 'gloves' }));
    b.conn.send({ t: 'skin', skin: 'garbage' });
    await wait(200);
    assert.deepEqual(slotOf(a, b.conn.id).skin, NR.defaultSkin(1), 'garbage resets to defaults, never crashes');

    // The match roster carries the same skins.
    a.conn.send({ t: 'start' });
    await wait(300);
    const r = b.round.info.roster;
    assert.equal(r.find((q) => q.id === a.conn.id).skin.h, 'crown');
    assert.deepEqual(r.find((q) => q.id === b.conn.id).skin, NR.defaultSkin(1));
    a.conn.close(); b.conn.close();
  } finally { srv.close(); }
});
