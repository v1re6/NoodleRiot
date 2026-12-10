/*
 * main.js: the app. Owns the frame loop and switches between three modes:
 *   menu    bots fight behind the menus (and preview the chosen stage)
 *   local   a LocalGame: everything runs in this tab
 *   online  an OnlineGame: the host's server runs the match
 */
(function (NR) {
  'use strict';

  const { C, ui } = NR;

  // ---- settings, kept in localStorage
  const DEFAULTS = {
    volume: 0.7, shake: true, numbers: true, fps: false, name: '', lastAddr: '', theme: 'riot',
    skin: null,                     // how you look online
    skins: [null, null, null, null], // how each local player slot looks
    padDeadzone: 0.35, rumble: true, stickJump: false
  };
  NR.settings = Object.assign({}, DEFAULTS);
  try { Object.assign(NR.settings, JSON.parse(localStorage.getItem('nr-settings') || '{}')); } catch (e) { /* defaults */ }
  // Whatever was stored, keep skins in a shape the rest of the code can trust.
  NR.settings.skin = NR.settings.skin ? NR.cleanSkin(NR.settings.skin, 0) : null;
  NR.settings.skins = [0, 1, 2, 3].map((i) => (Array.isArray(NR.settings.skins) && NR.settings.skins[i] ? NR.cleanSkin(NR.settings.skins[i], i) : null));
  NR.saveSettings = () => { try { localStorage.setItem('nr-settings', JSON.stringify(NR.settings)); } catch (e) { /* ignore */ } };

  /** UI colour themes: see the [data-theme] blocks in style.css. */
  NR.THEMES = { riot: 'Riot', midnight: 'Midnight', candy: 'Candy', paper: 'Paper', contrast: 'High contrast' };
  NR.applyTheme = () => {
    if (!Object.hasOwn(NR.THEMES, NR.settings.theme)) NR.settings.theme = 'riot';
    document.documentElement.dataset.theme = NR.settings.theme;
  };
  NR.applyTheme();

  const renderer = new NR.Renderer(document.getElementById('game'));
  const statsEl = document.getElementById('stats');

  const app = NR.app = {
    mode: 'menu', game: null, attract: null, conn: null, lobby: null, servedBy: null, shareText: '',
    localSetup: { slots: [{ device: 'wasd', mouse: true }, { bot: 'normal' }, null, null], stage: 'random', rules: { mode: 'rounds', target: 3 } }
  };

  /** Screen position of a fighter's shoulder, for mouse aiming. */
  const aimFrom = (f) => renderer.toScreen(f.x, f.y + C.SHOULDER_Y);

  // ------------------------------------------------------------- menu backdrop

  app.previewStage = (stage) => {
    if (app.attract && app.attract.stagePick === stage) return;
    const roster = NR.LOOKS.map((l, i) => ({ id: i, slot: i, name: l.name, bot: ['hard', 'normal', 'hard', 'normal'][i] }));
    app.attract = new NR.LocalGame({ roster, rules: { mode: 'rounds', target: 20 }, stage, onRound: () => renderer.reset(), onEnd: () => { app.attract = null; app.previewStage(stage); } });
    app.attract.stagePick = stage;
    if (app.mode === 'menu') renderer.reset();
  };

  // ------------------------------------------------------------------- local

  app.startLocal = () => {
    const S = app.localSetup;
    const roster = [];
    S.slots.forEach((s, i) => { if (s) roster.push({ id: i, slot: i, name: NR.LOOKS[i].name, bot: s.bot || null, device: s.device, mouse: !!s.mouse, skin: s.bot ? null : NR.settings.skins[i] }); });
    if (roster.length < 2) return;
    app.stopGame();
    app.mode = 'local';
    app.game = new NR.LocalGame({
      roster, rules: S.rules, stage: S.stage, aimFrom,
      onRound: () => renderer.reset(),
      onEnd: (result) => setTimeout(() => { if (app.game && app.game.match.done === result) ui.show('results', { result, info: app.game.match.info(), online: false }); }, 1400)
    });
    renderer.reset();
    ui.hide();
    setPlaying(true);
  };

  app.pause = () => {
    if (app.mode === 'menu' || ui.current) return;
    if (app.mode === 'local') { if (app.game.match.done) return; app.game.paused = true; }
    if (app.mode === 'online') app.game.paused = true;
    setPlaying(false);
    ui.show('pause');
  };

  app.resume = () => {
    if (!app.game) return;
    app.game.paused = false;
    ui.hide();
    setPlaying(true);
  };

  app.quit = (to = 'main') => {
    app.stopGame();
    app.mode = 'menu';
    renderer.reset();
    app.previewStage(app.localSetup.stage);
    ui.show(to);
  };

  app.stopGame = () => { if (app.game) app.game.stop(); app.game = null; setPlaying(false); };

  function setPlaying(on) {
    NR.input.playing = on;
    document.body.classList.toggle('playing', on);
  }

  // ------------------------------------------------------------------ online

  /** Ask the server that served this page (if any) about itself. */
  app.serverInfo = async () => {
    if (!/^https?:$/.test(location.protocol)) return null;
    try {
      const r = await fetch('/api/info', { cache: 'no-store' });
      const info = await r.json();
      return info.game === 'noodle-riot' ? info : null;
    } catch (e) { return null; }
  };

  /** Everything the lobby screen shows apart from pings, for spotting real changes. */
  const lobbyKey = (d) => JSON.stringify(d, (k, v) => (k === 'rtt' ? undefined : v));

  app.connect = (address, name) => {
    const url = NR.serverUrl(address, 3000);
    if (!url) { ui.show('join', { error: 'That address does not look right.' }); return; }
    NR.settings.name = (name || '').trim(); NR.saveSettings();
    if (app.conn) app.conn.close();
    app.lobby = null;
    app.shareText = '';
    const conn = app.conn = new NR.Connection(url, NR.settings.name || 'Player', {
      welcome: () => {
        app.serverInfo().then((info) => {
          if (info && info.host && info.ips[0]) { app.shareText = `${info.ips[0]}:${info.port}`; if (ui.current === 'lobby') ui.show('lobby', null, true); }
        });
      },
      lobby: (d) => {
        const before = app.lobby;
        app.lobby = d;
        if (app.mode === 'online' || ui.current === 'results') return;
        if (ui.current === 'skin' && ui.args && ui.args.online) return; // editing your look: stay put
        // The server repeats the lobby every second to refresh pings. Rebuilding the
        // screen each time would flicker and swallow clicks, so only do it for real changes.
        if (ui.current === 'lobby' && before && lobbyKey(before) === lobbyKey(d)) ui.updatePings(d);
        else ui.show('lobby');
      },
      round: (d) => {
        if (app.mode !== 'online' || !app.game) {
          app.stopGame();
          app.mode = 'online';
          app.game = new NR.OnlineGame({ conn, aimFrom, onRound: () => renderer.reset() });
        }
        app.game.startRound(d);
        if (ui.current !== 'pause' && ui.current !== 'settings' && ui.current !== 'controls') { ui.hide(); setPlaying(true); }
      },
      snap: (d) => { if (app.game && app.mode === 'online') app.game.onSnap(d); },
      end: (d) => {
        if (!d.result) { app.toLobby(); ui.toast('The host ended the match.'); return; }
        setTimeout(() => { if (app.mode === 'online') { setPlaying(false); ui.show('results', { result: d.result, info: d.info, online: true }); } }, 1400);
      },
      closed: (msg) => {
        if (app.conn !== conn) return;
        app.conn = null; app.lobby = null;
        app.stopGame();
        app.mode = 'menu'; renderer.reset();
        ui.show('join', { error: msg });
      }
    }, NR.settings.skin);
  };

  /** Your online look changed: remember it, and tell the server if connected. */
  app.setOnlineSkin = (skin) => {
    NR.settings.skin = NR.cleanSkin(skin, 0); NR.saveSettings();
    if (app.conn) app.conn.send({ t: 'skin', skin: NR.settings.skin });
  };

  app.toLobby = () => {
    app.stopGame();
    app.mode = 'menu';
    renderer.reset();
    ui.show('lobby');
  };

  app.leaveOnline = () => {
    if (app.conn) { const c = app.conn; app.conn = null; c.close(); }
    app.lobby = null;
    app.quit();
  };

  // ----------------------------------------------------------------- the loop

  let last = performance.now(), frames = 0, fpsAt = last, fps = 0;

  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(now - last, 100);
    last = now;
    NR.input.pollPads();
    pollGamepadMenus();
    const joined = ui.pollJoins();
    if (joined.length) padHeld.A = true; // the press that joined should not also click

    const live = app.game && app.mode !== 'menu' ? app.game : null;
    if (live) {
      live.update(dt);
      const view = live.view();
      if (view && live.info) {
        const events = live.takeEvents();
        rumbleFor(events, live);
        renderer.handleEvents(events, live.info);
        renderer.draw(view, live.info, { dt, hud: true, me: app.mode === 'online' ? live.me : null, shift: -ui.panelWidth() / 2, frozen: live.paused && app.mode === 'local' });
      } else drawAttract(dt);
    } else drawAttract(dt);

    frames++;
    if (now - fpsAt > 500) { fps = Math.round((frames * 1000) / (now - fpsAt)); frames = 0; fpsAt = now; }
    statsEl.textContent = NR.settings.fps ? `${fps} fps` + (app.conn ? ` · ${Math.round(app.conn.ping)} ms` : '') : '';
  }

  function drawAttract(dt) {
    if (!app.attract) app.previewStage(app.localSetup.stage);
    app.attract.update(dt);
    app.attract.takeEvents(); // silent: no sound effects from the menu fight
    renderer.fx.clear();
    renderer.draw(app.attract.view(), app.attract.info, { dt, hud: false, shift: -ui.panelWidth() / 2 });
  }

  // ------------------------------------------------------------ gamepad rumble

  /** Shake the pad of whoever got hit (hard) or landed a hit (lightly). */
  function rumbleFor(events, game) {
    if (!NR.settings.rumble || game.paused) return;
    const deviceOf = (id) => {
      if (id === null || id === undefined) return null;
      if (app.mode === 'online') return id === game.me ? 'last' : null;
      const r = game.roster && game.roster.find((q) => q.id === id && !q.bot);
      return r ? r.device : null;
    };
    for (const e of events) {
      if (e.t === 'hit') {
        const victim = deviceOf(e.id), by = deviceOf(e.by), kb = Number(e.kb) || 0;
        if (victim) NR.input.rumble(victim, NR.clamp(kb / 22, 0.15, 0.9), 0.55, 90 + Math.min(kb, 25) * 8);
        if (by && by !== victim) NR.input.rumble(by, 0, 0.3, 55);
      } else if (e.t === 'ko') {
        const victim = deviceOf(e.id);
        if (victim) NR.input.rumble(victim, 1, 1, 380);
      } else if (e.t === 'boom') {
        // Explosions shake every local pad a little.
        if (app.mode === 'local') for (const r of game.roster || []) if (!r.bot && r.device) NR.input.rumble(r.device, 0.45, 0.6, 160);
      }
    }
  }

  // Tell people when pads come and go; pause a local match whose pad vanished.
  NR.input.onPadChange = (what, index, pad) => {
    if (what === 'connected') { ui.toast(`Gamepad ${index + 1} connected: ${NR.input.padName(pad)}`); return; }
    ui.toast(`Gamepad ${index + 1} disconnected`);
    const used = app.mode === 'local' && app.game && app.game.roster.some((r) => !r.bot && r.device === 'pad' + index);
    if (used && !ui.current) app.pause();
    if (ui.current === 'controls') ui.show('controls', ui.args, true);
  };

  // ------------------------------------------------- keyboard & gamepad menus

  addEventListener('keydown', (e) => {
    NR.audio.start();
    const typing = e.target.matches && e.target.matches('input');
    if (e.code === 'Escape') {
      if (!ui.current && app.game) app.pause();
      else if (ui.current && !typing) ui.back();
      else if (typing) e.target.blur();
      return;
    }
    if (!ui.current || typing) return;
    const dirs = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
    if (dirs[e.code]) { e.preventDefault(); ui.nav(...dirs[e.code]); }
  });
  addEventListener('pointerdown', () => NR.audio.start());
  addEventListener('blur', () => { if (app.mode === 'local' && app.game && !ui.current) app.pause(); });

  const padHeld = {};
  let navWait = 0;
  function pollGamepadMenus() {
    const pads = NR.input.pads().filter(Boolean);
    let dx = 0, dy = 0, A = false, B = false, start = false;
    for (const p of pads) {
      const b = (i) => p.buttons[i] && p.buttons[i].pressed;
      dx += (b(15) || p.axes[0] > 0.6 ? 1 : 0) - (b(14) || p.axes[0] < -0.6 ? 1 : 0);
      dy += (b(13) || p.axes[1] > 0.6 ? 1 : 0) - (b(12) || p.axes[1] < -0.6 ? 1 : 0);
      A = A || b(0); B = B || b(1); start = start || NR.input.padAction(p, 'pause');
    }
    // While a button is being rebound, that press belongs to the rebinding, not the menu.
    if (NR.input.capturing) { padHeld.A = padHeld.B = padHeld.start = true; navWait = 22; return; }
    const edge = (k, on) => { const was = padHeld[k]; padHeld[k] = on; return on && !was; };
    if (edge('start', start)) { if (ui.current === 'pause') app.resume(); else if (!ui.current && app.game) app.pause(); }
    if (!ui.current) { padHeld.A = A; padHeld.B = B; return; }
    if (edge('A', A) && document.activeElement && root().contains(document.activeElement)) document.activeElement.click();
    if (edge('B', B)) ui.back();
    if (dx || dy) {
      if (navWait <= 0) { ui.nav(Math.sign(dx), dx ? 0 : Math.sign(dy)); navWait = navWait < 0 ? 9 : 22; }
      else navWait--;
    } else navWait = 0;
  }
  const root = () => document.getElementById('ui');

  // ------------------------------------------------------------------- start

  app.previewStage(app.localSetup.stage);
  app.serverInfo().then((info) => {
    app.servedBy = info;
    // Arriving from the host's "open localhost" link, or a friend opening the host's address.
    if (location.hash === '#host' && info && info.host) ui.show('host');
    else if (info && !info.host && ui.current === 'main') ui.show('join');
  });
  ui.show('main');
  if (document.fonts) document.fonts.ready.then(() => renderer.resize());
  requestAnimationFrame(frame);
})(globalThis.NR);
