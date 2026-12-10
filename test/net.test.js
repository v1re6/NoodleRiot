/*
 * Online play, end to end: start the real server, connect two real clients over
 * WebSockets (with artificial lag), play, and check that client-side prediction
 * agrees with what the server decided.
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const NR = require('../load-shared.js');
const { startServer } = require('../server.js');

globalThis.WebSocket = require('ws');
require('../public/client/net.js');
const { C, BTN } = NR;

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** A headless player: a Connection plus an OnlineGame, pressing scripted buttons. */
function player(url, name, lagMs) {
  const p = { lobby: null, ended: null, rounds: 0, errors: [] };
  p.conn = new NR.Connection(url, name, {
    welcome: () => {}, lobby: (d) => { p.lobby = d; }, end: (d) => { p.ended = d; },
    round: (d) => { p.rounds++; p.game.startRound(d); },
    snap: (d) => (lagMs ? setTimeout(() => p.game.onSnap(d), lagMs) : p.game.onSnap(d)),
    closed: (msg) => p.errors.push(msg)
  });
  if (lagMs) { const send = p.conn.send.bind(p.conn); p.conn.send = (o) => setTimeout(() => send(o), lagMs); }
  p.game = new NR.OnlineGame({ conn: p.conn, aimFrom: () => null, onRound: () => {} });
  return p;
}

test('two clients can join, play a match with prediction, and finish', { timeout: 60000 }, async () => {
  const srv = await startServer(0);
  const url = NR.serverUrl('127.0.0.1', srv.port);
  try {
    // Scripted buttons: run right and jump now and then.
    let script = 0;
    NR.input = { readAny: () => ({ m: (script % 90 < 60 ? BTN.R : BTN.L) | (script % 47 < 9 ? BTN.U : 0) | BTN.ASSIST, a: null }), endTick() {} };

    const a = player(url, 'Alpha', 0), b = player(url, 'Beta', 40);
    await wait(400);
    assert.equal(a.lobby.slots.filter(Boolean).length, 2, 'both seated');
    assert.equal(a.lobby.hostId, a.conn.id, 'first local client hosts');
    assert.equal(b.lobby.slots.find((s) => s && s.id === b.conn.id).name, 'Beta');

    // Non-hosts cannot change anything.
    b.conn.send({ t: 'setup', stage: 'orbit' }); b.conn.send({ t: 'start' });
    await wait(150);
    assert.equal(srv.lobby.match, null); assert.equal(srv.lobby.stage, 'random');

    a.conn.send({ t: 'setup', stage: 'yard', rules: { mode: 'rounds', target: 9 } });
    a.conn.send({ t: 'setup', slot: 2, bot: 'hard' });
    await wait(150);
    a.conn.send({ t: 'start' });
    await wait(300);
    assert.ok(srv.lobby.match, 'match running');
    assert.equal(b.rounds, 1);

    // Record where the server put each player after applying input #s, and where
    // the client predicted it would be after the same input.
    const truth = new Map(), guess = new Map();
    const tick = srv.lobby.tick.bind(srv.lobby);
    srv.lobby.tick = () => {
      tick();
      const m = srv.lobby.match;
      if (m) for (const c of srv.lobby.clients.values()) { const f = m.sim.fighter(c.id); if (f && f.st === 0) truth.set(c.id + ':' + c.ack, [f.body.position.x, f.body.position.y]); }
    };
    for (const p of [a, b]) {
      const step = p.game.pred.step.bind(p.game.pred);
      p.game.pred.step = (inp) => { step(inp); const f = p.game.pred.fighters[0], s = inp[p.conn.id].s; if (!guess.has(p.conn.id + ':' + s)) guess.set(p.conn.id + ':' + s, [f.body.position.x, f.body.position.y]); };
    }
    let worst = 0, samples = 0, total = 0, last = performance.now();
    for (let frame = 0; frame < 60 * 6; frame++) {
      await wait(C.DT);
      const now = performance.now(), dt = now - last; last = now;
      script++;
      for (const p of [a, b]) p.game.update(dt);
    }
    for (const [k, g] of guess) {
      const t = truth.get(k);
      if (!t) continue;
      const d = Math.hypot(g[0] - t[0], g[1] - t[1]);
      worst = Math.max(worst, d); total += d; samples++;
    }
    console.log(`prediction error: mean ${(total / samples).toFixed(1)}px, worst ${worst.toFixed(1)}px over ${samples} samples`);
    console.log(`client a: ${a.game.snaps.length} snapshots buffered, delay ${a.game.delay.toFixed(1)} ticks; b ping ${b.conn.ping.toFixed(0)}ms`);
    assert.ok(samples > 20);
    assert.ok(total / samples < 20, 'prediction tracks the server');
    assert.ok(a.game.view().f.length === 3, 'view contains all three fighters');

    // A player who leaves is replaced by a bot and the match carries on.
    b.conn.close();
    await wait(300);
    assert.ok(srv.lobby.match.roster.find((r) => r.id === b.conn.id).bot, 'bot took over');

    // Finish quickly: knock out everyone but Alpha (reviving Alpha if the script walked off a ledge).
    // If the scripted run already ended this round (someone fell), wait for the next one,
    // otherwise its winner would take the match the moment the target drops to 1.
    for (let i = 0; i < 100 && srv.lobby.match && srv.lobby.match.sim.over; i++) await wait(50);
    assert.ok(srv.lobby.match && !srv.lobby.match.sim.over, 'a live round to finish');
    srv.lobby.match.rules.target = 1;
    const sim = srv.lobby.match.sim;
    for (const f of sim.fighters) if (f.id === a.conn.id) { if (f.st >= NR.ST.DEAD) sim.respawnFighter(f); } else if (f.st < NR.ST.DEAD) sim.kill(f, 'test');
    await wait((C.ROUND_END_HOLD / 60) * 1000 + 600);
    assert.ok(a.ended && a.ended.result.winner === a.conn.id, 'match result sent');
    assert.equal(srv.lobby.match, null);
    assert.deepEqual(a.errors, []);
    a.conn.close();
  } finally { srv.close(); }
});

test('server refuses bad input and wrong versions', { timeout: 10000 }, async () => {
  const srv = await startServer(0);
  try {
    const ws = new WebSocket(`ws://127.0.0.1:${srv.port}/play`);
    const got = [];
    ws.on('message', (m) => got.push(JSON.parse(m)));
    await new Promise((r) => ws.on('open', r));
    ws.send('not json'); ws.send('{"t":"i","s":"x"}'); ws.send(JSON.stringify({ t: 'hello', v: 999, name: 'x' }));
    await wait(200);
    assert.equal(got[0].t, 'error');
    const res = await fetch(`http://127.0.0.1:${srv.port}/../../server.js`);
    assert.equal(res.status, 404);
    const page = await fetch(`http://127.0.0.1:${srv.port}/`);
    assert.equal(page.status, 200);
    const info = await (await fetch(`http://127.0.0.1:${srv.port}/api/info`)).json();
    assert.equal(info.host, true);
    ws.close();
  } finally { srv.close(); }
});
