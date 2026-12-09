/*
 * ui.js: menus and screens, built as plain DOM over the canvas.
 *
 * Each screen is a function returning an element. ui.show(name) swaps screens;
 * everything that actually starts or stops a game lives in main.js (NR.app).
 */
(function (NR) {
  'use strict';

  const root = document.getElementById('ui');
  const ui = {};

  /** Tiny element builder: h('button', { class: 'btn', onclick }, 'Label'). */
  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v === undefined || v === null || v === false) continue;
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'style' && typeof v === 'object') { for (const [p, val] of Object.entries(v)) if (val !== null && val !== undefined) el.style.setProperty(p.startsWith('--') ? p : p.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase()), val); }
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat(Infinity)) if (kid !== null && kid !== undefined && kid !== false) el.append(kid.nodeType ? kid : String(kid));
    return el;
  }

  const sound = (fn) => (e) => { NR.audio.play('ok'); fn(e); };
  const btn = (label, fn, cls = 'btn', extra = {}) => h('button', Object.assign({ class: cls, onclick: sound(fn) }, extra), label);
  const back = (to) => h('button', { class: 'back', onclick: sound(() => ui.show(to)), 'data-back': to }, '‹ Back');

  /** A fighter's head. `skin` is a skin object or a slot number (for its default look). */
  function portrait(skin, size = 66) {
    const c = h('canvas', { width: size * 2, height: size * 2 }), g = c.getContext('2d');
    g.scale(2, 2); NR.art.portrait(g, skin, size / 2 - 2, size / 2 + 5, size / 34);
    return c;
  }

  const thumbs = {};
  function stageThumb(id) {
    if (!thumbs[id]) {
      const c = document.createElement('canvas'); c.width = 320; c.height = 160;
      const g = c.getContext('2d'), s = 320 / 1600;
      g.scale(s, s); g.translate(0, -80);
      NR.art.stageBackdrop(g, id);
      for (const def of NR.STAGES[id].planks) NR.art.plank(g, id, { def, w: def.w, ...NR.plankAt(def, 0) }, 0);
      for (const hz of NR.STAGES[id].hazards) { NR.art.hazardBack(g, hz, 40); NR.art.hazardFront(g, hz, 40); }
      thumbs[id] = c.toDataURL();
    }
    return h('img', { src: thumbs[id], alt: '' });
  }

  function toast(msg, ms = 2600) {
    const t = document.getElementById('toast');
    t.textContent = msg; t.classList.add('show');
    clearTimeout(toast.timer); toast.timer = setTimeout(() => t.classList.remove('show'), ms);
  }

  // ===================================================================== screens

  const S = {};

  S.main = () => {
    const logo = h('canvas', { class: 'logo', width: 760, height: 316 });
    const menu = h('div', { class: 'menu' },
      btn(['Local brawl', h('small', {}, '2–4 players on one PC, or you against bots')], () => ui.show('local'), ''),
      btn(['Host online', h('small', {}, 'Run a server on this PC for friends')], () => ui.show('host'), ''),
      btn(['Join online', h('small', {}, 'Connect to a friend’s server')], () => ui.show('join'), ''),
      btn(['Settings', h('small', {}, 'Sound, controls, effects')], () => ui.show('settings'), ''),
      btn(['How to play', h('small', {}, 'Moves, weapons, stages')], () => ui.show('help'), ''));
    ui.animateLogo(logo);
    return h('section', { class: 'screen', style: { '--w': '520px' } }, logo, menu,
      h('p', { class: 'foot' }, 'Fullscreen: F11. Esc pauses.'));
  };

  // ---- player slots, shared by the local setup and the online lobby

  function slotCard(i, s, o) {
    const skin = (s && s.skin) || NR.defaultSkin(i), style = { '--c': NR.skinColor(skin) };
    if (!s) {
      return h('div', { class: 'slot empty', style },
        h('div', { class: 'grow' }),
        o.emptyHint ? h('div', { class: 'hint' }, o.emptyHint) : null,
        o.canEdit ? btn('+ Bot', () => o.setBot(i, 'normal'), 'btn small') : null);
    }
    const kids = [portrait(skin), h('div', { class: 'name' }, s.name)];
    if (s.bot) {
      kids.push(h('div', { class: 'sub' }, 'Computer'));
      kids.push(h('div', { class: 'grow' }));
      const order = Object.keys(NR.SKILLS), next = order[(order.indexOf(s.bot) + 1) % order.length];
      kids.push(o.canEdit ? btn(`${NR.SKILLS[s.bot].label} ▸`, () => o.setBot(i, next), 'btn small', { title: 'Change difficulty' }) : h('div', { class: 'sub' }, NR.SKILLS[s.bot].label));
      if (o.canEdit) kids.push(h('button', { class: 'x', title: 'Remove', onclick: sound(() => o.setBot(i, null)) }, '×'));
    } else {
      for (const t of s.tags || []) kids.push(h('span', { class: 'tag' }, t));
      kids.push(h('div', { class: 'sub', 'data-ping': s.pingId }, s.sub || ''));
      kids.push(h('div', { class: 'grow' }));
      if (s.extra) kids.push(s.extra);
      if (s.style) kids.push(btn('Style ✎', s.style, 'btn small style', { title: 'Change how this fighter looks' }));
      if (s.remove) kids.push(h('button', { class: 'x', title: 'Remove', onclick: sound(s.remove) }, '×'));
    }
    return h('div', { class: 'slot', style }, kids);
  }

  function stagePicker(current, onPick, canEdit) {
    return h('div', { class: 'stages' },
      ['random', ...NR.STAGE_IDS].map((id) => h('button', {
        class: 'stage' + (current === id ? ' on' : ''), disabled: !canEdit && current !== id ? true : null, 'aria-pressed': current === id ? 'true' : 'false',
        onclick: canEdit ? sound(() => onPick(id)) : null
      }, id === 'random' ? h('div', { class: 'random' }, '?') : stageThumb(id), h('span', {}, id === 'random' ? 'Shuffle' : NR.STAGES[id].name))));
  }

  function rulesPicker(rules, onChange, canEdit) {
    const R = NR.RULES[rules.mode];
    return h('div', { class: 'row', style: { gap: '22px' } },
      h('div', { class: 'chips' }, Object.entries(NR.RULES).map(([mode, r]) => h('button', {
        class: 'chip' + (rules.mode === mode ? ' on' : ''), disabled: !canEdit || null,
        onclick: sound(() => onChange({ mode, target: NR.RULES[mode].def }))
      }, r.label))),
      h('div', { class: 'chips' }, R.options.map((n) => h('button', {
        class: 'chip' + (rules.target === n ? ' on' : ''), disabled: !canEdit || null,
        onclick: sound(() => onChange({ mode: rules.mode, target: n }))
      }, String(n)))),
      h('span', { style: { color: 'var(--dim)' } }, rules.mode === 'rounds' ? `First to ${rules.target} round wins` : `${rules.target} ${rules.target === 1 ? 'life' : 'lives'} each, last one left wins`));
  }

  // ---- local setup

  /** The skins local slots will actually fight in (colour clashes settled). */
  function localSkins() {
    const L = NR.app.localSetup;
    const roster = L.slots.map((s, i) => (s ? { slot: i, skin: s.bot ? null : NR.settings.skins[i] } : null)).filter(Boolean);
    NR.resolveSkins(roster);
    const out = [];
    for (const r of roster) out[r.slot] = r.skin;
    return out;
  }

  S.local = () => {
    const L = NR.app.localSetup, skins = localSkins();
    const keyHint = (d) => `${NR.input.deviceLabel(d)}: ${NR.input.keyName(NR.input.binds[d].attack)}`;
    const free = NR.input.KEYBOARDS.filter((d) => !L.slots.some((s) => s && s.device === d));
    const cards = L.slots.map((s, i) => {
      if (!s) return slotCard(i, null, {
        canEdit: true, setBot: (j, skill) => { L.slots[j] = { bot: skill }; ui.show('local'); },
        emptyHint: h('span', {}, 'Press attack to join', h('br'), free.slice(0, 2).map(keyHint).join(' · ') || '', h('br'), `or ${padHint()} on a gamepad`)
      });
      if (s.bot) return slotCard(i, { bot: s.bot, name: NR.LOOKS[i].name, skin: skins[i] }, { canEdit: true, setBot: (j, skill) => { L.slots[j] = skill ? { bot: skill } : null; ui.show('local'); } });
      const wasd = s.device === 'wasd';
      return slotCard(i, {
        name: NR.LOOKS[i].name, tags: ['Player ' + (i + 1)], sub: NR.input.deviceLabel(s.device) + (wasd && s.mouse ? ' + mouse' : ''), skin: skins[i],
        extra: wasd ? btn(s.mouse ? 'Mouse aim: on' : 'Mouse aim: off', () => { s.mouse = !s.mouse; ui.show('local'); }, 'btn small') : null,
        style: () => ui.show('skin', { slot: i }),
        remove: () => { L.slots[i] = null; ui.show('local'); }
      }, {});
    });
    const count = L.slots.filter(Boolean).length;
    return h('section', { class: 'screen wide' },
      back('main'),
      h('h2', {}, 'Local brawl'),
      h('p', {}, 'Each player presses their attack key or gamepad button to join. Fill gaps with bots, or play against bots alone.'),
      h('div', { class: 'slots' }, cards),
      h('h3', {}, 'Stage'),
      stagePicker(L.stage, (id) => { L.stage = id; NR.app.previewStage(id); ui.show('local'); }, true),
      h('h3', {}, 'Rules'),
      rulesPicker(L.rules, (r) => { L.rules = r; ui.show('local'); }, true),
      h('div', { class: 'row', style: { marginTop: '28px' } },
        btn('Fight!', () => NR.app.startLocal(), 'btn go', { disabled: count < 2 || null }),
        count < 2 ? h('span', { style: { color: 'var(--dim)' } }, 'Needs at least two fighters.') : null));
  };

  /** "A / X": the first jump and attack buttons, as printed on the pad. */
  function padHint() {
    const b = NR.input.padBinds, names = [b.jump[0], b.attack[0]].filter((x) => x !== undefined).map((x) => NR.input.buttonName(x));
    return names.length ? names.join(' / ') : 'attack';
  }

  /** Called every frame on the local setup screen, so devices can join. */
  ui.pollJoins = () => {
    if (ui.current !== 'local') return [];
    const L = NR.app.localSetup, used = [];
    for (const d of NR.input.joinPresses()) {
      if (L.slots.some((s) => s && s.device === d)) continue;
      let i = L.slots.findIndex((s) => !s);
      if (i < 0) i = L.slots.findIndex((s) => s.bot);
      if (i < 0) { toast('All four slots are taken by players.'); continue; }
      L.slots[i] = { device: d, mouse: d === 'wasd' && !L.slots.some((s) => s && s.mouse) };
      used.push(d); NR.audio.play('pickup');
      toast(`${NR.LOOKS[i].name} joined on ${NR.input.deviceLabel(d)}`);
    }
    if (used.length) ui.show('local', null, true);
    return used;
  };

  // ---- hosting

  S.host = () => {
    const el = h('section', { class: 'screen wide', style: { '--w': 'min(820px, 100vw)' } }, back('main'), h('h2', {}, 'Host online'), h('p', { class: 'lead' }, 'Checking for a server on this computer…'));
    NR.app.serverInfo().then((info) => {
      if (ui.current !== 'host') return;
      el.replaceChildren(back('main'), h('h2', {}, 'Host online'));
      if (info && info.host) {
        const name = nameField();
        el.append(
          h('p', { class: 'lead' }, 'Your server is running. Friends join with one of these addresses:'),
          ...(info.ips.length ? info.ips.map((ip, i) => h('div', { class: 'addr' }, h('code', {}, `${ip}:${info.port}`), i === 0 ? h('span', { style: { color: 'var(--dim)' } }, 'most likely') : null))
            : [h('p', {}, 'No network found. Only this computer can join.')]),
          h('p', {}, `They open http://${info.ips[0] || 'YOUR-IP'}:${info.port} in a browser, or use Join online and type the address. Over the internet, they use your public IP instead, after you forward TCP port ${info.port} on your router (README.md explains).`),
          name,
          h('div', { class: 'row' }, btn('Open lobby', () => NR.app.connect(location.host, name.querySelector('input').value), 'btn go')));
      } else if (info) {
        el.append(h('div', { class: 'note' }, h('p', {}, `This page comes from a server on another computer (${location.host}). Only the person sitting at that computer can host it. You can join it.`)),
          btn('Join this server', () => ui.show('join'), 'btn go'));
      } else {
        const port = 3000;
        el.append(
          h('p', { class: 'lead' }, 'Playing online means running a small server on this PC. It takes a minute the first time.'),
          h('ol', { class: 'steps' },
            h('li', {}, 'Install Node.js (version 18 or newer) from ', h('a', { href: 'https://nodejs.org', target: '_blank', rel: 'noopener' }, 'nodejs.org'), ', if you have not already.'),
            h('li', {}, 'Open the game folder and double-click ', h('code', {}, 'start-host.bat'), ' (Windows) or run ', h('code', {}, './start-host.sh'), '. Or in a terminal: ', h('code', {}, 'npm install'), ' then ', h('code', {}, 'node server.js')),
            h('li', {}, 'If Windows Firewall asks, allow Node.js on private networks.'),
            h('li', {}, 'Open ', h('a', { href: `http://localhost:${port}/#host` }, `http://localhost:${port}`), ' and choose Host online again.')),
          h('div', { class: 'row' }, h('a', { class: 'btn go', href: `http://localhost:${port}/#host`, style: { textDecoration: 'none' } }, 'Open localhost:3000'), btn('Check again', () => ui.show('host'))));
      }
      ui.focusFirst();
    });
    return el;
  };

  function nameField() {
    const input = h('input', { type: 'text', maxlength: 14, value: NR.settings.name || '', placeholder: 'Your name', spellcheck: 'false',
      oninput: (e) => { NR.settings.name = e.target.value; NR.saveSettings(); } });
    return h('label', { class: 'field', style: { maxWidth: '320px' } }, h('span', {}, 'Your name'), input);
  }

  // ---- joining

  S.join = (opts = {}) => {
    const name = nameField();
    const served = NR.app.servedBy && !NR.app.servedBy.host;
    const addr = h('input', { type: 'text', value: served ? location.host : NR.settings.lastAddr || '', placeholder: '192.168.1.20:3000', spellcheck: 'false',
      onkeydown: (e) => { if (e.key === 'Enter') go(); } });
    const status = h('div', {});
    const go = () => {
      const url = NR.serverUrl(addr.value, 3000);
      if (!url) { status.replaceChildren(h('div', { class: 'note bad' }, h('p', {}, 'Type the host’s address, like 192.168.1.20:3000'))); return; }
      NR.settings.lastAddr = addr.value.trim(); NR.saveSettings();
      status.replaceChildren(h('p', { class: 'lead' }, 'Connecting…'));
      NR.app.connect(addr.value, name.querySelector('input').value);
    };
    return h('section', { class: 'screen', style: { '--w': 'min(640px, 100vw)' } },
      back('main'), h('h2', {}, 'Join online'),
      h('p', {}, 'Ask the host for their address. It is shown on their Host online screen and in their server window.'),
      opts.error ? h('div', { class: 'note bad' }, h('p', {}, opts.error)) : null,
      name,
      h('label', { class: 'field' }, h('span', {}, 'Host address (port 3000 unless they said otherwise)'), addr),
      h('div', { class: 'row' }, btn('Connect', go, 'btn go')),
      status,
      h('h3', {}, 'Not connecting?'),
      h('p', {}, 'On the same network: check the address and that the host allowed Node.js through their firewall. Over the internet: the host must forward the port on their router and give you their public IP.'));
  };

  // ---- online lobby

  const pingText = (s) => (s.rtt ? `${s.rtt} ms` : '');

  /** Refresh the ping labels without touching the rest of the lobby screen. */
  ui.updatePings = (lobby) => {
    for (const s of lobby.slots) {
      const el = s && !s.bot && root.querySelector(`[data-ping="${s.id}"]`);
      if (el && el.textContent !== pingText(s)) el.textContent = pingText(s);
    }
  };

  S.lobby = () => {
    const L = NR.app.lobby, me = NR.app.conn && NR.app.conn.id;
    if (!L) return h('section', { class: 'screen' }, h('p', { class: 'lead' }, 'Waiting for the server…'));
    const isHost = L.hostId === me;
    const send = (o) => NR.app.conn.send(o);
    const cards = L.slots.map((s, i) => {
      const o = { canEdit: isHost && !L.playing, setBot: (slot, bot) => send({ t: 'setup', slot, bot }), emptyHint: 'Open slot' };
      if (!s || s.bot) return slotCard(i, s, o);
      return slotCard(i, {
        name: s.name, tags: [s.id === me ? 'You' : null, s.id === L.hostId ? 'Host' : null].filter(Boolean), skin: s.skin,
        sub: s.id === me ? '' : pingText(s), pingId: s.id === me ? null : s.id,
        style: s.id === me ? () => ui.show('skin', { online: true }) : null,
        remove: isHost && s.id !== me && !L.playing ? () => send({ t: 'kick', id: s.id }) : null
      }, o);
    });
    const seated = L.slots.some((s) => s && s.id === me), n = L.slots.filter(Boolean).length;
    return h('section', { class: 'screen wide' },
      h('button', { class: 'back', onclick: sound(() => NR.app.leaveOnline()), 'data-back': 'leave' }, '‹ Leave'),
      h('div', { class: 'row spread' }, h('h2', {}, 'Lobby'), NR.app.shareText ? h('code', {}, NR.app.shareText) : null),
      h('p', {}, isHost ? 'You are the host: pick the stage and rules, add bots, then start.' : 'The host picks the stage and rules and starts the match.',
        ' Use Style on your card to change how you look.'),
      !seated ? h('div', { class: 'note' }, h('p', {}, 'The lobby is full, so you are watching. You get a slot when one frees up.')) : null,
      L.watching.length ? h('p', {}, `Watching: ${L.watching.join(', ')}`) : null,
      h('div', { class: 'slots' }, cards),
      h('h3', {}, 'Stage'),
      stagePicker(L.stage, (id) => send({ t: 'setup', stage: id }), isHost && !L.playing),
      h('h3', {}, 'Rules'),
      rulesPicker(L.rules, (rules) => send({ t: 'setup', rules }), isHost && !L.playing),
      h('div', { class: 'row', style: { marginTop: '28px' } },
        L.playing ? h('p', { class: 'lead' }, 'A match is in progress. You will see it shortly.')
          : isHost ? [btn('Start match', () => send({ t: 'start' }), 'btn go', { disabled: n < 2 || null }), n < 2 ? h('span', { style: { color: 'var(--dim)' } }, 'Needs two fighters: wait for a friend or add a bot.') : null]
            : h('p', { class: 'lead' }, 'Waiting for the host to start…')));
  };

  // ---- settings & controls

  function toggle(label, key, after) {
    const b = h('button', { class: 'toggle' + (NR.settings[key] ? ' on' : ''), role: 'switch', 'aria-checked': String(!!NR.settings[key]), 'aria-label': label,
      onclick: sound(() => { NR.settings[key] = !NR.settings[key]; NR.saveSettings(); b.classList.toggle('on'); b.setAttribute('aria-checked', String(NR.settings[key])); if (after) after(); }) });
    return h('div', { class: 'set' }, h('span', {}, label), b);
  }

  // ---- theme, settings & controls

  const THEME_DOTS = { riot: ['#140f1c', '#ffc21a'], midnight: ['#0b1220', '#5ee0d0'], candy: ['#2a1033', '#ff7fb0'], paper: ['#f3ecdd', '#e0452f'], contrast: ['#000000', '#ffe600'] };

  function themePicker() {
    return h('div', { class: 'chips' }, Object.entries(NR.THEMES).map(([id, label]) => h('button', {
      class: 'chip' + (NR.settings.theme === id ? ' on' : ''), 'aria-pressed': String(NR.settings.theme === id),
      onclick: sound(() => { NR.settings.theme = id; NR.saveSettings(); NR.applyTheme(); ui.show(ui.current, ui.args, true); })
    }, h('span', { class: 'theme-dot', style: { background: `linear-gradient(135deg, ${THEME_DOTS[id][0]} 50%, ${THEME_DOTS[id][1]} 50%)` } }), label)));
  }

  S.settings = (opts = {}) => h('section', { class: opts.inGame ? 'screen center' : 'screen', style: { '--w': '600px' } },
    back(opts.inGame ? 'pause' : 'main'), h('h2', {}, 'Settings'),
    h('div', { class: 'set' }, h('span', {}, 'Volume'), h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: NR.settings.volume, 'aria-label': 'Volume',
      oninput: (e) => { NR.settings.volume = Number(e.target.value); NR.audio.setVolume(NR.settings.volume); NR.saveSettings(); }, onchange: () => NR.audio.play('hit', 800, 0.5) })),
    toggle('Screen shake', 'shake'),
    toggle('Damage numbers', 'numbers'),
    toggle('Show frame rate and ping', 'fps'),
    h('div', { class: 'set' }, h('span', {}, 'Menu theme'), themePicker()),
    h('div', { class: 'set' }, h('span', {}, 'Keys and gamepads'), btn('Change controls', () => ui.show('controls', opts))),
    !opts.inGame ? h('div', { class: 'set' }, h('span', {}, 'Your look online'), btn('Style ✎', () => ui.show('skin', { online: true, back: 'settings' }))) : null);

  const PAD_LABELS = { jump: 'Jump', attack: 'Attack', grab: 'Grab / throw', pause: 'Pause' };

  /** The gamepad half of the controls screen: bindings, options, and a live tester. */
  function padSection(opts) {
    const I = NR.input;
    let listening = null;
    const stopListening = () => { removeEventListener('keydown', onKey, true); listening = null; };
    function onKey(k) {
      if (!listening) return;
      k.preventDefault(); k.stopPropagation();
      if (k.code === 'Escape') { stopListening(); I.cancelCapture(); }
      else if (k.code === 'Backspace' || k.code === 'Delete') { const { action, slot } = listening; stopListening(); I.cancelCapture(); I.bindPad(action, slot, null); ui.show('controls', opts, true); }
    }
    const cell = (action, slot) => {
      const b = I.padBinds[action][slot];
      return h('td', {}, h('button', {
        class: b === undefined ? 'empty' : null, title: 'Click, then press a gamepad button. Backspace clears, Esc cancels.',
        onclick: (e) => {
          if (listening) { const same = listening.el === e.currentTarget; stopListening(); I.cancelCapture(); if (same) return; }
          const el = e.currentTarget;
          el.classList.add('listening'); el.textContent = I.pads().some(Boolean) ? 'press…' : 'no pad';
          listening = { el, action, slot };
          addEventListener('keydown', onKey, true);
          I.capturePad((button) => {
            const was = listening; stopListening();
            if (button !== null) {
              const from = I.bindPad(action, slot, button);
              NR.audio.play('ok');
              if (from) toast(`${I.buttonName(button)} moved from ${PAD_LABELS[from]} to ${PAD_LABELS[action]}`);
            }
            // Deferred: this can run from inside ui.show (which cancels a pending capture).
            setTimeout(() => { if (ui.current === 'controls' && was && was.el.isConnected) ui.show('controls', opts, true); });
          });
        }
      }, b === undefined ? '—' : I.buttonName(b)));
    };
    const table = h('table', { class: 'keys' },
      h('tr', {}, h('th', {}, ''), Array.from({ length: I.PAD_SLOTS }, (_, k) => h('th', {}, `Button ${k + 1}`))),
      I.PAD_ACTIONS.map((a) => h('tr', {}, h('td', {}, PAD_LABELS[a]), Array.from({ length: I.PAD_SLOTS }, (_, k) => cell(a, k)))));

    const dz = h('input', { type: 'range', min: 0.1, max: 0.6, step: 0.05, value: NR.settings.padDeadzone, 'aria-label': 'Stick deadzone',
      oninput: (e) => { NR.settings.padDeadzone = Number(e.target.value); NR.saveSettings(); dzLabel.textContent = Math.round(NR.settings.padDeadzone * 100) + '%'; } });
    const dzLabel = h('span', { style: { color: 'var(--dim)', minWidth: '44px' } }, Math.round(NR.settings.padDeadzone * 100) + '%');

    return [
      h('h3', {}, 'Gamepad buttons'),
      h('p', {}, 'Moving is always the left stick or d-pad; the right stick aims freely. Click a box, then press a button on any gamepad. In menus, A chooses and B goes back.'),
      table,
      h('div', { class: 'set' }, h('span', {}, 'Stick deadzone'), h('div', { class: 'row' }, dz, dzLabel)),
      toggle('Rumble', 'rumble'),
      toggle('Stick up also jumps', 'stickJump'),
      h('div', { class: 'row', style: { margin: '12px 0' } },
        btn('Test rumble', () => I.pads().forEach((p, i) => p && I.rumble('pad' + i, 0.8, 0.8, 300))),
        btn('Reset gamepad buttons', () => { I.resetPadBinds(); ui.show('controls', opts, true); })),
      h('h3', {}, 'Connected gamepads'),
      padTester()
    ];
  }

  /** Live view of every connected pad's buttons and sticks, to check mappings. */
  function padTester() {
    const I = NR.input, list = I.pads().map((p, i) => (p ? { p, i } : null)).filter(Boolean);
    if (!list.length) return h('p', {}, 'No gamepad found. Plug one in and press any button on it: browsers only reveal a gamepad after a button press.');
    const wrap = h('div', {});
    const views = list.map(({ p, i }) => {
      const pips = p.buttons.map((_, b) => h('span', { class: 'pip' }, I.buttonName(b, p)));
      const stick = () => { const dot = h('i'), ring = h('span', { class: 'dz' }); const el = h('div', { class: 'stick' }, ring, dot); el.dot = dot; el.ring = ring; return el; };
      const sl = stick(), sr = stick();
      wrap.append(h('div', { class: 'padtest' },
        h('div', { class: 'title' }, `Gamepad ${i + 1}: ${I.padName(p)}`),
        h('div', { class: 'meta' }, p.mapping === 'standard' ? `${{ xbox: 'Xbox-style', playstation: 'PlayStation', nintendo: 'Nintendo' }[I.padFamily(p)]} layout${p.vibrationActuator ? ', can rumble' : ''}` : 'Non-standard layout: buttons are shown by number. Rebind above to suit it.'),
        h('div', { class: 'pips' }, pips, sl, sr)));
      return { i, pips, sl, sr };
    });
    const place = (el, x, y) => {
      const dz = NR.clamp(Number(NR.settings.padDeadzone) || 0.35, 0.1, 0.8);
      el.dot.style.transform = `translate(${(x || 0) * 16}px, ${(y || 0) * 16}px)`;
      Object.assign(el.ring.style, { left: `${22 - dz * 16}px`, top: `${22 - dz * 16}px`, width: `${dz * 32}px`, height: `${dz * 32}px` });
    };
    const tick = () => {
      if (!wrap.isConnected) { if (ui.current === 'controls') requestAnimationFrame(tick); return; }
      const now = I.pads();
      for (const v of views) {
        const p = now[v.i];
        if (!p) continue;
        v.pips.forEach((el, b) => el.classList.toggle('on', I.held(p, b)));
        place(v.sl, p.axes[0], p.axes[1]); place(v.sr, p.axes[2], p.axes[3]);
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    return wrap;
  }

  S.controls = (opts = {}) => {
    let listening = null;
    const table = h('table', { class: 'keys' },
      h('tr', {}, h('th', {}, ''), NR.input.KEYBOARDS.map((d) => h('th', {}, NR.input.deviceLabel(d)))),
      NR.input.ACTIONS.map((a) => h('tr', {}, h('td', {}, a[0].toUpperCase() + a.slice(1)),
        NR.input.KEYBOARDS.map((d) => h('td', {}, h('button', {
          onclick: (e) => {
            if (listening) listening.classList.remove('listening');
            listening = e.currentTarget; listening.classList.add('listening'); listening.textContent = 'press…';
            const capture = (k) => {
              k.preventDefault(); k.stopPropagation();
              removeEventListener('keydown', capture, true);
              if (k.code !== 'Escape') NR.input.bind(d, a, k.code);
              ui.show('controls', opts);
            };
            addEventListener('keydown', capture, true);
          }
        }, NR.input.keyName(NR.input.binds[d][a])))))));
    return h('section', { class: opts.inGame ? 'screen center' : 'screen', style: { '--w': '720px', width: opts.inGame ? 'min(720px, 94vw)' : null } },
      h('button', { class: 'back', onclick: sound(() => ui.show('settings', opts)), 'data-back': 'settings' }, '‹ Back'), h('h2', {}, 'Controls'),
      h('h3', {}, 'Keyboards'),
      h('p', {}, 'Click a key to change it. Mouse aim (on WASD) adds: aim with the mouse, left click attacks, right click grabs, Space jumps.'),
      table,
      h('div', { class: 'row', style: { margin: '12px 0' } }, btn('Reset keys', () => { NR.input.resetBinds(); ui.show('controls', opts); })),
      padSection(opts));
  };

  // ---- the look of a fighter

  /** Live preview state survives the editor being redrawn on every change. */
  const preview = { rig: null, tick: 0, fc: 1 };

  function skinPreview(skin, slot) {
    const c = h('canvas', { width: 400, height: 500 }), g = c.getContext('2d');
    const f = { id: 0, x: 0, y: 0, a: 0, vx: 0, vy: 0, gx: 0, st: NR.ST.ACTIVE, fc: preview.fc, aim: 0, g: 1, w: null, ak: null, kk: 0, inv: 0, slot, skin };
    if (!preview.rig) preview.rig = new NR.Rig(f);
    let last = performance.now(), acc = 0;
    const draw = (now) => {
      if (!c.isConnected) return;
      acc = Math.min(acc + now - last, 100); last = now;
      while (acc >= NR.C.DT) {
        acc -= NR.C.DT; preview.tick++;
        if (preview.tick % 170 === 0) preview.fc = -preview.fc; // turn round now and then
        f.fc = preview.fc;
        f.aim = (f.fc > 0 ? 0 : Math.PI) + Math.sin(preview.tick * 0.03) * 0.6 * f.fc;
        preview.rig.step(f, null);
      }
      g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height);
      g.setTransform(3.4, 0, 0, 3.4, c.width / 2, c.height * 0.66);
      g.fillStyle = 'rgba(0,0,0,.28)'; g.beginPath(); g.ellipse(0, 35, 26, 5, 0, 0, Math.PI * 2); g.fill();
      NR.art.fighter(g, f, preview.rig, preview.tick);
      requestAnimationFrame(draw);
    };
    requestAnimationFrame(draw);
    return c;
  }

  /**
   * Edit a look. args: { slot } for a local player, or { online: true } for yourself
   * online. Changes are saved straight away.
   */
  S.skin = (o = {}) => {
    const online = !!o.online, lobby = NR.app.lobby, me = NR.app.conn && NR.app.conn.id;
    const seat = online && lobby ? lobby.slots.findIndex((q) => q && q.id === me) : -1;
    const slot = online ? Math.max(0, seat) : o.slot;
    const current = () => (online ? NR.settings.skin : NR.settings.skins[slot]) || NR.defaultSkin(slot);
    const save = (skin) => {
      skin = NR.cleanSkin(skin, slot);
      if (online) NR.app.setOnlineSkin(skin); else { NR.settings.skins[slot] = skin; NR.saveSettings(); }
      ui.show('skin', o, true);
    };
    const set = (patch) => save(Object.assign({}, current(), patch));
    const skin = current();

    // Body colours someone else already shows up in. You can still pick one;
    // whoever sits in the lower slot keeps it and the other gets a substitute.
    const taken = new Map();
    if (online && lobby) lobby.slots.forEach((q) => { if (q && q.id !== me && q.skin) taken.set(q.skin.c, q.name); });
    if (!online) NR.app.localSetup.slots.forEach((q, i) => { if (q && !q.bot && i !== slot) taken.set((NR.settings.skins[i] || NR.defaultSkin(i)).c, NR.LOOKS[i].name); });

    const swatches = (list, key) => h('div', { class: 'swatches' }, list.map((c, i) => h('button', {
      class: 'swatch' + (skin[key] === i ? ' on' : '') + (key === 'c' && taken.has(i) ? ' taken' : ''), style: { '--s': c.hex },
      'aria-label': c.name + (key === 'c' && taken.has(i) ? ` (taken by ${taken.get(i)})` : ''), title: c.name + (key === 'c' && taken.has(i) ? ` (taken by ${taken.get(i)})` : ''),
      'aria-pressed': String(skin[key] === i), onclick: sound(() => set({ [key]: i }))
    })));
    const chips = (map, key) => h('div', { class: 'chips' }, Object.entries(map).map(([id, label]) => h('button', {
      class: 'chip' + (skin[key] === id ? ' on' : ''), 'aria-pressed': String(skin[key] === id), onclick: sound(() => set({ [key]: id }))
    }, label)));

    const backTo = o.back || (online ? 'lobby' : 'local');
    const who = online ? (NR.settings.name || 'You') : `${NR.LOOKS[slot].name} (Player ${slot + 1})`;
    return h('section', { class: 'screen wide', style: { '--w': 'min(860px, 100vw)' } },
      h('button', { class: 'back', onclick: sound(() => ui.show(backTo)), 'data-back': backTo }, '‹ Done'),
      h('h2', {}, 'Style'),
      h('p', {}, online ? 'How you look in online matches. Everyone sees it; it takes effect from the next match.' : `How ${NR.LOOKS[slot].name} looks in local matches. Purely for show: it never changes how a fighter plays.`),
      h('div', { class: 'skin-edit' },
        h('div', { class: 'preview', style: { '--c': NR.skinColor(skin) } }, skinPreview(skin, slot), h('div', { class: 'name' }, who)),
        h('div', {},
          h('h3', {}, 'Body colour'), swatches(NR.SKIN.COLORS, 'c'),
          taken.has(skin.c) ? h('p', { style: { marginTop: '8px' } }, `${taken.get(skin.c)} also has this colour. The lower slot keeps it; the other fighter gets a different one.`) : null,
          h('h3', {}, 'Accent colour'), swatches(NR.SKIN.ACCENTS, 'a'),
          h('h3', {}, 'Headgear'), chips(NR.SKIN.HATS, 'h'),
          h('h3', {}, 'Eyes'), chips(NR.SKIN.EYES, 'e'),
          h('h3', {}, 'Pattern'), chips(NR.SKIN.PATTERNS, 'p'),
          h('div', { class: 'row', style: { marginTop: '24px' } },
            btn('Shuffle', () => save(NR.randomSkin(Math.random))),
            btn('Classic look', () => save(NR.defaultSkin(slot))),
            btn('Done', () => ui.show(backTo), 'btn go')))));
  };

  S.help = () => h('section', { class: 'screen', style: { '--w': 'min(700px, 100vw)' } },
    back('main'), h('h2', {}, 'How to play'),
    h('p', { class: 'lead' }, 'Knock everyone else out: drain their health, or send them off the edge, into the lava, the saws or the lasers.'),
    h('h3', {}, 'Moves'),
    h('dl', { class: 'moves' },
      h('dt', {}, 'Jump'), h('dd', {}, 'Hold for higher. Jump off walls, too.'),
      h('dt', {}, 'Down'), h('dd', {}, 'Drop through thin platforms; fall faster.'),
      h('dt', {}, 'Attack'), h('dd', {}, 'Punch (the third punch in a row hits hard), swing or fire what you hold. An empty gun gets thrown.'),
      h('dt', {}, 'Grab'), h('dd', {}, 'Pick up a weapon. Holding one: throw it. Down + grab: drop it. Empty-handed with nothing nearby: kick, which knocks people flat.'),
      h('dt', {}, 'Aim'), h('dd', {}, 'Keyboard players aim with the direction keys and snap toward nearby enemies. Mouse and right stick aim freely.')),
    h('h3', {}, 'Tips'),
    h('dl', { class: 'moves' },
      h('dt', {}, 'Hurt = light'), h('dd', {}, 'The less health you have, the further hits send you.'),
      h('dt', {}, 'Bat it back'), h('dd', {}, 'Swing a melee weapon at a bullet, disc or rocket to send it back.'),
      h('dt', {}, 'Breakables'), h('dd', {}, 'Crates can be knocked into people. Red barrels explode.'),
      h('dt', {}, 'Bombs'), h('dd', {}, 'A thrown bomb can be picked up and thrown back, if you are quick.')),
    h('h3', {}, 'Weapons'),
    h('p', {}, NR.SPAWNABLE.map((k) => NR.WEAPONS[k].name).join(' · ')));

  // ---- in game

  S.pause = () => {
    const online = NR.app.mode === 'online', isHost = online && NR.app.lobby && NR.app.lobby.hostId === NR.app.conn.id;
    return h('section', { class: 'screen center' },
      h('h2', {}, online ? 'Menu' : 'Paused'),
      online ? h('p', {}, 'The match keeps going while this is open.') : null,
      h('div', { class: 'menu', style: { marginTop: '14px' } },
        btn('Resume', () => NR.app.resume(), ''),
        !online ? btn('Restart match', () => NR.app.startLocal(), '') : null,
        btn('Settings', () => ui.show('settings', { inGame: true }), ''),
        isHost ? btn('End match for everyone', () => NR.app.conn.send({ t: 'stop' }), '') : null,
        btn(online ? 'Leave server' : 'Quit to menu', () => (online ? NR.app.leaveOnline() : NR.app.quit()), '')));
  };

  S.results = ({ result, info, online }) => {
    const win = info.roster.find((r) => r.id === result.winner);
    const rows = [...info.roster].sort((a, b) => (b.id === result.winner) - (a.id === result.winner) || result.stats[b.id].wins - result.stats[a.id].wins || result.stats[b.id].kos - result.stats[a.id].kos);
    const winColor = win ? NR.skinColor(NR.rosterSkin(win)) : null;
    return h('section', { class: 'screen center', style: { borderTopColor: winColor } },
      h('div', { class: 'podium' }, win ? portrait(NR.rosterSkin(win), 96) : null,
        h('div', {}, h('h2', { style: { color: winColor } }, win ? `${win.name} wins!` : 'No winner'),
          h('p', {}, `${result.rounds} ${result.rounds === 1 ? 'round' : 'rounds'} · ${info.rules.mode === 'lives' ? `${info.rules.target} lives` : `first to ${info.rules.target}`}`))),
      h('table', { class: 'results' },
        h('tr', {}, h('th', {}, ''), h('th', {}, info.rules.mode === 'rounds' ? 'Rounds' : ''), h('th', {}, 'KOs'), h('th', {}, 'Damage'), h('th', {}, 'Self-KOs')),
        rows.map((r) => {
          const s = result.stats[r.id];
          return h('tr', { style: { '--c': NR.skinColor(NR.rosterSkin(r)) } }, h('td', {}, h('span', {}), r.name + (r.bot ? ' (bot)' : '')),
            h('td', {}, info.rules.mode === 'rounds' ? String(s.wins) : ''), h('td', {}, String(s.kos)), h('td', {}, String(s.dealt)), h('td', {}, String(s.falls)));
        })),
      h('div', { class: 'row' }, online
        ? [btn('Back to lobby', () => NR.app.toLobby(), 'btn go'), btn('Leave', () => NR.app.leaveOnline())]
        : [btn('Rematch', () => NR.app.startLocal(), 'btn go'), btn('Change setup', () => NR.app.quit('local')), btn('Main menu', () => NR.app.quit())]));
  };

  // ==================================================================== driver

  ui.current = null;
  ui.args = null;

  /** Replace the visible screen. `keepFocus` keeps focus on the same control. */
  ui.show = (name, args, keepFocus) => {
    const redraw = !!root.firstChild && name === ui.current;
    const focusIndex = keepFocus || redraw ? [...root.querySelectorAll('button, input')].indexOf(document.activeElement) : -1;
    const scroll = redraw ? root.firstChild.scrollTop : 0;
    // A gamepad rebind only lives on the controls screen; leaving it must not let a
    // later press (Start in a match, say) be taken as the new binding.
    if (NR.input.capturing) NR.input.cancelCapture();
    ui.current = name; ui.args = args;
    if (ui.logoTimer) cancelAnimationFrame(ui.logoTimer);
    root.replaceChildren(S[name](args || undefined));
    if (redraw) root.firstChild.classList.add('still'); // only slide in when first opened
    root.firstChild.scrollTop = scroll;
    const all = [...root.querySelectorAll('button, input')];
    if (focusIndex >= 0 && all[focusIndex] && !all[focusIndex].disabled) all[focusIndex].focus({ preventScroll: true });
    else ui.focusFirst();
  };

  ui.hide = () => { if (NR.input.capturing) NR.input.cancelCapture(); ui.current = null; root.replaceChildren(); if (ui.logoTimer) cancelAnimationFrame(ui.logoTimer); };

  ui.focusFirst = () => {
    // Do not pop up on-screen keyboards or steal typing; focus the first real choice.
    const first = root.querySelector('.menu button, .btn.go:not(:disabled), button.btn, button.stage, .slot button');
    if (first && !matchMedia('(pointer: coarse)').matches) first.focus({ preventScroll: true });
  };

  ui.back = () => {
    const b = root.querySelector('[data-back]');
    if (b) b.click();
    else if (ui.current === 'pause') NR.app.resume();
  };

  /** Width of the left panel, so the live fight behind can be centred in what remains. */
  ui.panelWidth = () => {
    const s = root.firstChild;
    if (!s || s.classList.contains('center') || innerWidth < 900) return 0;
    return s.offsetWidth - 40;
  };

  /** Move focus with arrow keys or a gamepad, to the nearest control in that direction. */
  ui.nav = (dx, dy) => {
    const all = [...root.querySelectorAll('button:not(:disabled), input, a.btn')].filter((e) => e.offsetParent);
    if (!all.length) return;
    const cur = document.activeElement;
    if (!all.includes(cur)) { all[0].focus(); return; }
    const a = cur.getBoundingClientRect(), ax = a.left + a.width / 2, ay = a.top + a.height / 2;
    let best = null, bd = Infinity;
    for (const e of all) {
      if (e === cur) continue;
      const b = e.getBoundingClientRect(), bx = b.left + b.width / 2, by = b.top + b.height / 2;
      const along = (bx - ax) * dx + (by - ay) * dy, across = Math.abs((bx - ax) * dy) + Math.abs((by - ay) * dx);
      if (along <= 4) continue;
      const d = along + across * 2.5;
      if (d < bd) { bd = d; best = e; }
    }
    if (best) { best.focus(); best.scrollIntoView({ block: 'nearest' }); NR.audio.play('move'); }
  };

  /** The title, drawn in wobbling noodle strokes. */
  ui.animateLogo = (c) => {
    const g = c.getContext('2d');
    const draw = (t) => {
      if (!c.isConnected) { ui.logoTimer = requestAnimationFrame(draw); if (ui.current !== 'main') cancelAnimationFrame(ui.logoTimer); return; }
      g.clearRect(0, 0, c.width, c.height);
      const s = t / 1000;
      NR.art.logoLine(g, 'NOODLE', 24, 26, 8.4, '#ffc21a', s);
      NR.art.logoLine(g, 'RIOT', 24, 178, 8.4, '#ff4b3e', s + 2);
      NR.art.weapon(g, 'bat', 560, 236, -0.6 + Math.sin(s * 2.1) * 0.12, { scale: 2.1, center: true });
      ui.logoTimer = requestAnimationFrame(draw);
    };
    ui.logoTimer = requestAnimationFrame(draw);
  };

  ui.toast = toast;
  NR.ui = ui;
})(globalThis.NR);
