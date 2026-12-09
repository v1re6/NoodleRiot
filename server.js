/*
 * server.js: run this on the host's PC to play online.
 *
 *     node server.js            (port 3000)
 *     node server.js 4000       (any other port)
 *
 * It does two jobs on one port: serves the game's web page, and runs the match.
 * The server is authoritative: clients send button presses, never positions, so
 * everyone sees the same fight and nobody can simply claim to have won.
 *
 * There is one lobby per server. Messages are JSON; `t` is the type.
 *   client -> server   hello, i (input), ping, rtt, skin, and from the host: setup, start, stop, kick
 *   server -> client   welcome, lobby, round, s (snapshot), end, pong, error
 */
'use strict';
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { WebSocketServer } = require('ws');
const NR = require('./load-shared.js');

const { C } = NR;
const ROOT = path.join(__dirname, 'public');
const SLOTS = 4;
const MAX_CLIENTS = 12;     // players plus spectators
const SNAP_EVERY = 2;       // ticks between snapshots: 30 per second
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8' };

const isLocal = (addr) => /^(::1|127\.|::ffff:127\.)/.test(addr || '');

/** This machine's IPv4 addresses on the local network, likeliest first. */
function lanAddresses() {
  const all = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) for (const a of list) {
    if (a.family !== 'IPv4' || a.internal || a.address.startsWith('169.254.')) continue;
    all.push({ ip: a.address, virtual: /virtual|vethernet|vmware|docker|wsl|hyper-v|loopback/i.test(name) });
  }
  return all.sort((a, b) => a.virtual - b.virtual).map((a) => a.ip);
}

// ------------------------------------------------------------------- web page

function serveFile(req, res, port) {
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end(); return; }
  let url;
  try { url = decodeURIComponent(req.url.split('?')[0]); } catch (e) { res.writeHead(400).end(); return; }
  if (url === '/api/info') {
    // Only the host's own browser is told the LAN addresses to share.
    const host = isLocal(req.socket.remoteAddress);
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ game: 'noodle-riot', host, port, ips: host ? lanAddresses() : [] }));
    return;
  }
  const file = path.join(ROOT, path.normalize(url === '/' ? '/index.html' : url));
  if (!file.startsWith(ROOT + path.sep) || !TYPES[path.extname(file)]) { res.writeHead(404).end('Not found'); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404).end('Not found'); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)], 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
    res.end(data);
  });
}

// ---------------------------------------------------------------------- lobby

class Lobby {
  constructor() {
    this.clients = new Map();               // id -> client
    this.slots = new Array(SLOTS).fill(null); // { id } for people, { id, bot } for bots
    this.nextId = 1;
    this.rules = NR.cleanRules({});
    this.stage = 'random';
    this.match = null; this.roundId = 0; this.events = [];
  }

  // ---- people coming and going

  join(ws, addr) {
    const c = { id: this.nextId++, ws, local: isLocal(addr), name: '', skin: {}, rtt: 0, queue: [], last: { m: 0, a: null }, ack: 0, seen: null, ready: false, budget: 200 };
    ws.on('message', (raw) => {
      if (c.budget-- <= 0) { ws.terminate(); return; } // refilled every second; stops floods
      let d;
      try { d = JSON.parse(raw); } catch (e) { return; }
      if (d && typeof d === 'object') this.receive(c, d);
    });
    ws.on('close', () => this.leave(c));
    ws.on('error', () => {});
    setTimeout(() => { if (!c.ready) ws.close(); }, 5000).unref();
  }

  hello(c, d) {
    if (c.ready) return;
    const refuse = (msg) => { send(c, { t: 'error', msg }); c.ws.close(); };
    if (d.v !== NR.PROTOCOL) return refuse('You and the host have different versions of the game.');
    if (this.clients.size >= MAX_CLIENTS) return refuse('This server is full.');
    c.ready = true;
    c.name = cleanName(d.name) || `Player ${c.id}`;
    c.skin = NR.sanitizeSkin(d.skin);
    this.clients.set(c.id, c);
    send(c, { t: 'welcome', id: c.id });
    this.seat(c);
    console.log(`  + ${c.name} joined (${this.clients.size} connected)`);
    this.sendLobby();
    if (this.match) this.sendRound(c); // watch until the next match
  }

  /** Give someone a slot, bumping a bot if there are no empty ones. */
  seat(c) {
    if (this.slots.some((s) => s && s.id === c.id)) return;
    let i = this.slots.findIndex((s) => !s);
    if (i < 0) i = this.slots.findIndex((s) => s.bot);
    if (i >= 0) this.slots[i] = { id: c.id };
  }

  leave(c) {
    if (!this.clients.delete(c.id)) return;
    this.slots = this.slots.map((s) => (s && s.id === c.id ? null : s));
    console.log(`  - ${c.name} left (${this.clients.size} connected)`);
    if (this.match) this.match.makeBot(c.id, 'normal'); // a bot takes over so the fight goes on
    if (this.match && !this.clients.size) { this.match = null; console.log('  Everyone left; match stopped.'); }
    for (const o of this.clients.values()) this.seat(o); // spectators move up
    this.sendLobby();
  }

  /** Whoever plays on the host PC runs the lobby; failing that, the first to arrive. */
  get hostId() {
    let first = null;
    for (const c of this.clients.values()) { if (c.local) return c.id; if (first === null) first = c.id; }
    return first;
  }

  // ---- messages

  receive(c, d) {
    if (d.t === 'hello') return this.hello(c, d);
    if (!c.ready) return;
    if (d.t === 'i') return this.input(c, d);
    if (d.t === 'ping') return send(c, { t: 'pong', c: Number(d.c) || 0 });
    if (d.t === 'rtt') { c.rtt = Math.max(0, Math.min(9999, Math.round(Number(d.ms)) || 0)); return; }
    // Anyone may restyle themselves; it shows in the lobby and applies from the next match.
    if (d.t === 'skin') { c.skin = NR.sanitizeSkin(d.skin); if (!this.match) this.sendLobby(); return; }
    if (c.id !== this.hostId) return;

    if (d.t === 'stop' && this.match) { this.match = null; this.broadcast({ t: 'end', result: null }); this.sendLobby(); }
    if (this.match) return;
    if (d.t === 'setup') {
      if (d.rules) this.rules = NR.cleanRules(d.rules);
      if (d.stage === 'random' || NR.STAGE_IDS.includes(d.stage)) this.stage = d.stage;
      const i = d.slot;
      if (Number.isInteger(i) && i >= 0 && i < SLOTS && (!this.slots[i] || this.slots[i].bot)) {
        this.slots[i] = Object.hasOwn(NR.SKILLS, d.bot) ? { id: 'bot' + i, bot: d.bot } : null;
      }
      this.sendLobby();
    } else if (d.t === 'kick') {
      const o = this.clients.get(d.id);
      if (o && o !== c) { send(o, { t: 'error', msg: 'The host removed you from the lobby.' }); o.ws.close(); }
    } else if (d.t === 'start') this.start();
  }

  input(c, d) {
    if (!this.match || !Number.isInteger(d.s) || d.s <= c.ack) return;
    const a = typeof d.a === 'number' && Number.isFinite(d.a) ? NR.wrapAngle(d.a % (Math.PI * 2)) : null;
    c.queue.push({ s: d.s, m: d.m & 127, a });
    if (c.queue.length > 30) c.queue.splice(0, c.queue.length - 30);
    if (Number.isInteger(d.v)) c.seen = d.v;
  }

  // ---- the match

  /** Everyone seated, with their skins cleaned and colour clashes settled. */
  seated() {
    const roster = [];
    this.slots.forEach((s, slot) => {
      if (!s) return;
      const c = this.clients.get(s.id);
      roster.push({ id: s.id, slot, name: s.bot ? NR.LOOKS[slot].name : c.name, bot: s.bot || null, skin: s.bot ? null : c.skin });
    });
    return NR.resolveSkins(roster);
  }

  start() {
    const roster = this.seated();
    if (roster.length < 2) return;
    this.match = new NR.Match({ roster, rules: this.rules, stage: this.stage });
    console.log(`  Match started: ${roster.map((r) => r.name + (r.bot ? ' (bot)' : '')).join(' vs ')}`);
    this.sendLobby();
    this.beginRound();
  }

  beginRound() {
    this.roundId++; this.events = [];
    for (const c of this.clients.values()) { c.queue = []; c.ack = 0; c.seen = null; c.last = { m: 0, a: null }; this.sendRound(c); }
  }

  sendRound(c) { send(c, { t: 'round', round: this.roundId, info: this.match.info() }); }

  /** Run one simulation tick. */
  tick() {
    const { match } = this;
    if (!match) return;
    const inputs = {};
    for (const c of this.clients.values()) {
      // One input per tick. If more than a few are waiting (after a lag spike)
      // skip ahead, keeping any button presses from the skipped ones.
      let next = c.queue.shift(), extra = 0;
      while (next && c.queue.length > 5) { extra |= next.m & ~c.last.m; next = c.queue.shift(); }
      if (next) { c.ack = next.s; c.last = { m: next.m, a: next.a }; }
      inputs[c.id] = { m: c.last.m | extra, a: c.last.a };
      const f = match.sim.fighter(c.id);
      if (f) f.rewind = c.seen === null ? 0 : NR.clamp(match.sim.tick - c.seen, 0, 15);
    }

    const what = match.step(inputs);
    if (what === 'round') { this.beginRound(); return; }
    this.events.push(...match.sim.drainEvents());
    if (match.sim.tick % SNAP_EVERY === 0 || what === 'end') this.sendSnapshot();
    if (what === 'end') {
      const w = match.roster.find((r) => r.id === match.done.winner);
      console.log(`  ${w.name} won the match.`);
      const info = match.info();
      this.match = null;
      this.broadcast({ t: 'end', result: match.done, info });
      this.sendLobby();
    }
  }

  sendSnapshot() {
    const sim = this.match.sim;
    // The shared part is serialised once; only `a` and `me` differ per player.
    const shared = `"r":${this.roundId},"d":${JSON.stringify(NR.packSnap(sim.snapshot()))},"e":${JSON.stringify(this.events, round2)}}`;
    this.events = [];
    for (const c of this.clients.values()) {
      if (c.ws.readyState !== 1 || c.ws.bufferedAmount > 60000) continue; // hopelessly behind: skip
      c.ws.send(`{"t":"s","a":${c.ack},"me":${JSON.stringify(sim.exportOwn(c.id))},${shared}`);
    }
  }

  sendLobby() {
    const hostId = this.hostId, skins = new Map(this.seated().map((r) => [r.id, r.skin]));
    this.broadcast({
      t: 'lobby', hostId, playing: !!this.match, rules: this.rules, stage: this.stage,
      slots: this.slots.map((s, i) => {
        if (!s) return null;
        if (s.bot) return { id: s.id, bot: s.bot, name: NR.LOOKS[i].name, skin: skins.get(s.id) };
        const c = this.clients.get(s.id);
        return { id: s.id, name: c.name, rtt: c.rtt, skin: skins.get(s.id) };
      }),
      watching: [...this.clients.values()].filter((c) => !this.slots.some((s) => s && s.id === c.id)).map((c) => c.name)
    });
  }

  broadcast(o) { const s = JSON.stringify(o); for (const c of this.clients.values()) if (c.ws.readyState === 1) c.ws.send(s); }
}

function send(c, o) { if (c.ws.readyState === 1) c.ws.send(JSON.stringify(o)); }
function cleanName(n) { return String(n || '').replace(/[\x00-\x1f\x7f-\x9f\u200b-\u200f\u2028-\u202e]/g, '').trim().slice(0, 14); }
function round2(key, v) { return typeof v === 'number' ? Math.round(v * 100) / 100 : v; }

// -------------------------------------------------------------------- startup

/** Start the server. Resolves once it is listening; also used by the tests. */
function startServer(port) {
  const lobby = new Lobby();
  const server = http.createServer((req, res) => serveFile(req, res, server.address().port));
  const wss = new WebSocketServer({ server, path: '/play', maxPayload: 2048, perMessageDeflate: false });
  wss.on('connection', (ws, req) => { req.socket.setNoDelay(true); lobby.join(ws, req.socket.remoteAddress); });
  wss.on('error', () => {}); // reported by the http server below

  // Timers are imprecise, so count elapsed time and run however many ticks are due.
  let last = performance.now(), owed = 0;
  const loop = setInterval(() => {
    const now = performance.now();
    owed = Math.min(owed + now - last, 200); last = now;
    while (owed >= C.DT) { owed -= C.DT; lobby.tick(); }
  }, 4);
  const second = setInterval(() => {
    for (const c of lobby.clients.values()) c.budget = 200;
    if (!lobby.match && lobby.clients.size) lobby.sendLobby(); // refresh pings
  }, 1000);

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, () => resolve({
      lobby, port: server.address().port,
      close: () => { clearInterval(loop); clearInterval(second); for (const ws of wss.clients) ws.terminate(); wss.close(); server.close(); }
    }));
  });
}

if (require.main === module) {
  const port = Number(process.argv[2] || process.env.PORT || 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) { console.error('Usage: node server.js [port]'); process.exit(1); }
  startServer(port).then(() => {
    const ips = lanAddresses();
    console.log(`
  NOODLE RIOT host is running.

  You:                  http://localhost:${port}
  Same Wi-Fi / network: ${ips.length ? ips.map((ip) => `http://${ip}:${port}`).join('\n                        ') : '(no network found)'}
  Over the internet:    forward TCP port ${port} on your router to this PC,
                        then share your public IP. See README.md.

  Leave this window open while you play. Ctrl+C stops the server.
`);
  }).catch((e) => {
    console.error(e.code === 'EADDRINUSE' ? `\n  Port ${port} is already in use. Is the host already running?\n  Otherwise pick another port: node server.js ${port + 1}\n` : e);
    process.exit(1);
  });
}

module.exports = { startServer };
