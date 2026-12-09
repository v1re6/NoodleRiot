/*
 * input.js: turns keyboards, mouse and gamepads into input frames.
 *
 * A "device" is one player's worth of controls. Up to four keyboard layouts and
 * four gamepads can be active at once, all on the same machine.
 */
(function (NR) {
  'use strict';

  const { BTN } = NR;
  const ACTIONS = ['left', 'right', 'up', 'down', 'attack', 'grab'];
  const DEFAULTS = {
    wasd:   { left: 'KeyA', right: 'KeyD', up: 'KeyW', down: 'KeyS', attack: 'KeyF', grab: 'KeyG' },
    arrows: { left: 'ArrowLeft', right: 'ArrowRight', up: 'ArrowUp', down: 'ArrowDown', attack: 'Period', grab: 'Slash' },
    ijkl:   { left: 'KeyJ', right: 'KeyL', up: 'KeyI', down: 'KeyK', attack: 'KeyO', grab: 'KeyP' },
    numpad: { left: 'Numpad4', right: 'Numpad6', up: 'Numpad8', down: 'Numpad5', attack: 'Numpad7', grab: 'Numpad9' }
  };
  const LABELS = { wasd: 'WASD', arrows: 'Arrow keys', ijkl: 'IJKL', numpad: 'Numpad', pad0: 'Gamepad 1', pad1: 'Gamepad 2', pad2: 'Gamepad 3', pad3: 'Gamepad 4' };

  // Gamepad buttons, by index in the browser's "standard" layout. Movement is always
  // the left stick and d-pad; these actions can each have up to PAD_SLOTS buttons.
  const PAD_ACTIONS = ['jump', 'attack', 'grab', 'pause'];
  const PAD_SLOTS = 4;
  const PAD_DEFAULTS = { jump: [0, 4], attack: [2, 7], grab: [1, 3, 5, 6], pause: [9] };
  const DPAD = ['D-pad ↑', 'D-pad ↓', 'D-pad ←', 'D-pad →'];
  const BUTTON_NAMES = {
    xbox: ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'L stick', 'R stick', ...DPAD, 'Guide'],
    playstation: ['Cross', 'Circle', 'Square', 'Triangle', 'L1', 'R1', 'L2', 'R2', 'Create', 'Options', 'L3', 'R3', ...DPAD, 'PS'],
    nintendo: ['B', 'A', 'Y', 'X', 'L', 'R', 'ZL', 'ZR', '−', '+', 'L stick', 'R stick', ...DPAD, 'Home']
  };

  const down = new Set();   // keys held right now
  const tapped = new Set(); // keys pressed since the last tick, so quick taps are never lost
  const mouse = { x: 0, y: 0, left: false, right: false, tapL: false, tapR: false, moved: false };
  let binds = load();
  let padBinds = loadPad();

  function load() {
    const b = JSON.parse(JSON.stringify(DEFAULTS));
    try {
      const saved = JSON.parse(localStorage.getItem('nr-binds') || '{}');
      for (const d in b) for (const a of ACTIONS) if (saved[d] && typeof saved[d][a] === 'string') b[d][a] = saved[d][a];
    } catch (e) { /* storage unavailable: use defaults */ }
    return b;
  }
  function save() { try { localStorage.setItem('nr-binds', JSON.stringify(binds)); } catch (e) { /* ignore */ } }

  function loadPad() {
    const b = JSON.parse(JSON.stringify(PAD_DEFAULTS));
    try {
      const saved = JSON.parse(localStorage.getItem('nr-padbinds') || '{}');
      for (const a of PAD_ACTIONS) {
        const list = saved[a];
        if (Array.isArray(list)) b[a] = [...new Set(list.filter((i) => Number.isInteger(i) && i >= 0 && i < 64))].slice(0, PAD_SLOTS);
      }
    } catch (e) { /* storage unavailable: use defaults */ }
    return b;
  }
  function savePad() { try { localStorage.setItem('nr-padbinds', JSON.stringify(padBinds)); } catch (e) { /* ignore */ } }

  addEventListener('keydown', (e) => {
    if (e.target.matches && e.target.matches('input, select, textarea')) return;
    if (!e.repeat) { down.add(e.code); tapped.add(e.code); }
    if (NR.input.playing && !['F5', 'F11', 'F12', 'Escape'].includes(e.code) && !e.ctrlKey && !e.metaKey) e.preventDefault();
  });
  addEventListener('keyup', (e) => down.delete(e.code));
  addEventListener('blur', () => { down.clear(); tapped.clear(); mouse.left = mouse.right = false; });
  addEventListener('mousemove', (e) => { mouse.x = e.clientX; mouse.y = e.clientY; mouse.moved = true; });
  addEventListener('mousedown', (e) => {
    if (e.target.id !== 'game') return;
    if (e.button === 0) mouse.left = mouse.tapL = true;
    if (e.button === 2) mouse.right = mouse.tapR = true;
  });
  addEventListener('mouseup', (e) => { if (e.button === 0) mouse.left = false; if (e.button === 2) mouse.right = false; });
  addEventListener('contextmenu', (e) => { if (e.target.id === 'game') e.preventDefault(); });

  const pads = () => (navigator.getGamepads ? [...navigator.getGamepads()] : []);
  const padOf = (device) => pads()[Number(device.slice(3))] || null;
  const opt = (k, def) => (NR.settings && NR.settings[k] !== undefined ? NR.settings[k] : def);
  const held = (p, i) => !!(p.buttons[i] && (p.buttons[i].pressed || p.buttons[i].value > 0.4));
  const padAction = (p, action) => padBinds[action].some((i) => held(p, i));

  function readPad(p) {
    const on = (i) => held(p, i), dz = NR.clamp(Number(opt('padDeadzone', 0.35)) || 0.35, 0.1, 0.8);
    const x = p.axes[0] || 0, y = p.axes[1] || 0, rx = p.axes[2] || 0, ry = p.axes[3] || 0;
    let m = 0;
    if (x < -dz || on(14)) m |= BTN.L;
    if (x > dz || on(15)) m |= BTN.R;
    if (padAction(p, 'jump') || on(12) || (opt('stickJump', false) && y < -Math.max(0.6, dz))) m |= BTN.U;
    if (y > Math.max(0.6, dz) || on(13)) m |= BTN.D;
    if (padAction(p, 'attack')) m |= BTN.ATK;
    if (padAction(p, 'grab')) m |= BTN.GRAB;
    if (Math.hypot(rx, ry) > dz) return { m, a: Math.atan2(ry, rx) }; // right stick aims freely
    if (Math.hypot(x, y) > dz) return { m: m | BTN.ASSIST, a: Math.atan2(y, x) };
    return { m: m | BTN.ASSIST, a: null };
  }

  /**
   * One input frame for a device.
   * @param {object} [aimFrom]  screen position of the player's shoulder; when
   *                            given, the mouse aims and its buttons attack/grab
   */
  function read(device, aimFrom) {
    if (device.startsWith('pad')) { const p = padOf(device); return p ? readPad(p) : { m: BTN.ASSIST, a: null }; }
    const b = binds[device], on = (a) => down.has(b[a]) || tapped.has(b[a]);
    let m = (on('left') ? BTN.L : 0) | (on('right') ? BTN.R : 0) | (on('up') ? BTN.U : 0) | (on('down') ? BTN.D : 0)
      | (on('attack') ? BTN.ATK : 0) | (on('grab') ? BTN.GRAB : 0);
    if (!aimFrom) return { m: m | BTN.ASSIST, a: null };
    if (down.has('Space') || tapped.has('Space')) m |= BTN.U;
    if (mouse.left || mouse.tapL) m |= BTN.ATK;
    if (mouse.right || mouse.tapR) m |= BTN.GRAB;
    // Until the mouse is first moved, aim with the keys like everyone else.
    if (!mouse.moved) return { m: m | BTN.ASSIST, a: null };
    return { m, a: Math.atan2(mouse.y - aimFrom.y, mouse.x - aimFrom.x) };
  }

  /** Online there is one player per computer, so any device may drive them. */
  let lastDevice = null; // the device that last drove readAny, so rumble finds the right pad
  function readAny(aimFrom) {
    const arrows = read('arrows');
    if (arrows.m & ~BTN.ASSIST) { lastDevice = 'arrows'; return arrows; }
    const list = pads();
    for (let i = 0; i < list.length; i++) if (list[i]) { const r = readPad(list[i]); if (r.m & ~BTN.ASSIST || r.a !== null) { lastDevice = 'pad' + i; return r; } }
    const kb = read('wasd', aimFrom);
    if (kb.m & ~BTN.ASSIST) lastDevice = 'wasd';
    return kb;
  }

  /** Call once per simulation tick, after all devices were read. */
  function endTick() { tapped.clear(); mouse.tapL = mouse.tapR = false; }

  /** Devices whose attack button went down since last asked; used to join the lobby. */
  const padWas = {};
  function joinPresses() {
    const out = [];
    for (const d in binds) if (tapped.has(binds[d].attack)) out.push(d);
    pads().forEach((p, i) => {
      if (!p) return;
      const now = padAction(p, 'attack') || padAction(p, 'jump');
      if (now && !padWas[i]) out.push('pad' + i);
      padWas[i] = now;
    });
    return out;
  }

  // ---- gamepad extras: names, rumble, rebinding, plugging in and out

  /** Which button labels a pad uses, from the id string the browser reports. */
  function padFamily(p) {
    const id = (p && p.id) || '';
    if (/054c|playstation|dualshock|dualsense/i.test(id)) return 'playstation';
    if (/057e|nintendo|switch|pro controller|joy-?con/i.test(id)) return 'nintendo';
    return 'xbox';
  }

  /** "A", "Cross", "RT"... for a button index, as printed on the given (or first) pad. */
  function buttonName(i, p) {
    p = p || pads().find(Boolean);
    if (p && p.mapping !== 'standard') return `Button ${i + 1}`;
    return BUTTON_NAMES[padFamily(p)][i] || `Button ${i + 1}`;
  }

  /** Short, readable name for a pad, e.g. "Xbox Wireless Controller". */
  function padName(p) {
    const id = (p && p.id) || 'Gamepad';
    return id.replace(/\s*\((standard gamepad|STANDARD GAMEPAD)?[^)]*Vendor:[^)]*\)\s*/i, '').replace(/^[0-9a-f]{4}-[0-9a-f]{4}-/i, '').trim().slice(0, 48) || 'Gamepad';
  }

  /** Shake a gamepad, if it can and rumble is on. `device` is "pad0".."pad3", or "last" for online. */
  function rumble(device, strong, weak, ms) {
    if (!opt('rumble', true)) return;
    if (device === 'last') device = lastDevice;
    if (!device || !device.startsWith('pad')) return;
    const p = padOf(device);
    if (!p) return;
    const s = NR.clamp(strong, 0, 1), w = NR.clamp(weak, 0, 1), d = NR.clamp(Math.round(ms), 10, 1500);
    try {
      const act = p.vibrationActuator;
      if (act && act.playEffect) { const r = act.playEffect('dual-rumble', { startDelay: 0, duration: d, strongMagnitude: s, weakMagnitude: w }); if (r && r.catch) r.catch(() => {}); }
      else if (p.hapticActuators && p.hapticActuators[0] && p.hapticActuators[0].pulse) p.hapticActuators[0].pulse(Math.max(s, w), d);
    } catch (e) { /* this pad cannot rumble */ }
  }

  /**
   * Wait for the next gamepad button press and hand its index to `done`.
   * Buttons already held when this is called only count after being released.
   */
  let capture = null;
  function capturePad(done) {
    const was = {};
    pads().forEach((p, i) => { if (p) was[i] = p.buttons.map((_, b) => held(p, b)); });
    capture = { done, was, until: performance.now() + 6000 };
  }
  function cancelCapture() { if (capture) { const c = capture; capture = null; c.done(null); } }

  /** Call once per animation frame. */
  function pollPads() {
    if (!capture) return;
    if (performance.now() > capture.until) { cancelCapture(); return; }
    const list = pads();
    for (let i = 0; i < list.length; i++) {
      const p = list[i]; if (!p) continue;
      const was = capture.was[i] || [];
      for (let b = 0; b < p.buttons.length; b++) {
        const now = held(p, b);
        if (now && !was[b]) { const c = capture; capture = null; c.done(b); return; }
        was[b] = now;
      }
      capture.was[i] = was;
    }
  }

  /**
   * Put `button` in `action`'s binding slot `slot` (null clears it). The same button
   * is taken off any other action, so one press never means two things.
   * Returns the action it was moved from, if any.
   */
  function bindPad(action, slot, button) {
    let from = null;
    if (button !== null) for (const a of PAD_ACTIONS) {
      if (a === action) continue;
      const k = padBinds[a].indexOf(button);
      if (k >= 0) { padBinds[a].splice(k, 1); from = a; }
    }
    const list = padBinds[action].filter((b) => b !== button);
    if (button === null) list.splice(slot, 1);
    else if (slot < list.length) list[slot] = button;
    else list.push(button);
    padBinds[action] = list.slice(0, PAD_SLOTS);
    savePad();
    return from;
  }

  addEventListener('gamepadconnected', (e) => { if (NR.input.onPadChange) NR.input.onPadChange('connected', e.gamepad.index, e.gamepad); });
  addEventListener('gamepaddisconnected', (e) => {
    padWas[e.gamepad.index] = false;
    if (NR.input.onPadChange) NR.input.onPadChange('disconnected', e.gamepad.index, e.gamepad);
  });

  /** "KeyA" -> "A", "Numpad7" -> "Num 7", and so on. */
  function keyName(code) {
    const special = { Period: '.', Slash: '/', Comma: ',', Semicolon: ';', Quote: "'", BracketLeft: '[', BracketRight: ']', Backslash: '\\', Minus: '-', Equal: '=', Backquote: '`', ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓' };
    return special[code] || code.replace(/^Key|^Digit/, '').replace(/^Numpad/, 'Num ').replace(/(Left|Right)$/, ' $1').trim();
  }

  NR.input = {
    ACTIONS, LABELS, KEYBOARDS: Object.keys(DEFAULTS), PAD_ACTIONS, PAD_SLOTS, playing: false,
    pads, read, readAny, endTick, joinPresses, keyName,
    held, padAction, padFamily, buttonName, padName, rumble, capturePad, cancelCapture, pollPads, bindPad,
    get capturing() { return !!capture; },
    get lastDevice() { return lastDevice; },
    onPadChange: null,
    tapped: (code) => tapped.has(code),
    get binds() { return binds; },
    get padBinds() { return padBinds; },
    bind(d, a, code) { binds[d][a] = code; save(); },
    resetBinds() { binds = JSON.parse(JSON.stringify(DEFAULTS)); save(); },
    resetPadBinds() { padBinds = JSON.parse(JSON.stringify(PAD_DEFAULTS)); savePad(); },
    deviceLabel: (d) => LABELS[d] || d
  };
})(globalThis.NR);
