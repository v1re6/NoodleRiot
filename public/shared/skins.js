/*
 * skins.js: what each fighter looks like. Purely cosmetic: the simulation never
 * reads a skin, so a skin cannot change hitboxes or anything else in the fight.
 *
 * A skin is a small plain object, sent over the network as-is:
 *   { c: body colour index, a: accent colour index, h: hat, e: eyes, p: pattern }
 *
 * Shared with the server, which runs every skin it receives through cleanSkin()
 * so a client can only ever pick from the lists below.
 */
(function (NR) {
  'use strict';

  const SKIN = NR.SKIN = {
    // Body colours. The first four are the classic fighter colours (NR.LOOKS).
    COLORS: [
      { name: 'Chili', hex: '#ff4b3e' }, { name: 'Nori', hex: '#3f7cff' }, { name: 'Yuzu', hex: '#ffc21a' }, { name: 'Wasabi', hex: '#2fc26e' },
      { name: 'Taffy', hex: '#ff7fb0' }, { name: 'Plum', hex: '#9b6bff' }, { name: 'Tangerine', hex: '#ff8a1f' }, { name: 'Lagoon', hex: '#26c6da' },
      { name: 'Lime', hex: '#b5e655' }, { name: 'Cocoa', hex: '#b0703f' }, { name: 'Bone', hex: '#efe6d2' }, { name: 'Slate', hex: '#8d8aa6' }
    ],
    // Accent colours, used by hats, scarves and patterns.
    ACCENTS: [
      { name: 'Cream', hex: '#fff6e4' }, { name: 'Gold', hex: '#ffd23e' }, { name: 'Red', hex: '#ff4b3e' }, { name: 'Blue', hex: '#3f7cff' },
      { name: 'Green', hex: '#2fc26e' }, { name: 'Pink', hex: '#ff7fb0' }, { name: 'Violet', hex: '#8a5bd6' }, { name: 'Teal', hex: '#26c6da' },
      { name: 'Ink', hex: '#2a2235' }
    ],
    HATS: {
      none: 'Nothing', headband: 'Headband', scarf: 'Scarf', mohawk: 'Mohawk', propeller: 'Propeller', cap: 'Cap',
      crown: 'Crown', horns: 'Horns', tophat: 'Top hat', beanie: 'Beanie', halo: 'Halo', antenna: 'Antenna'
    },
    EYES: { dots: 'Dots', wide: 'Wide', angry: 'Angry', sleepy: 'Sleepy', shades: 'Shades', visor: 'Visor', cyclops: 'Cyclops' },
    PATTERNS: { plain: 'Plain', stripes: 'Stripes', gloves: 'Gloves', socks: 'Socks', twotone: 'Two-tone arms', spots: 'Spots' }
  };

  // The classic look of each slot, so an untouched fighter looks exactly as before.
  const DEFAULTS = [
    { c: 0, a: 0, h: 'headband', e: 'dots', p: 'plain' },
    { c: 1, a: 0, h: 'scarf', e: 'dots', p: 'plain' },
    { c: 2, a: 6, h: 'mohawk', e: 'dots', p: 'plain' },
    { c: 3, a: 5, h: 'propeller', e: 'dots', p: 'plain' }
  ];

  const slotIndex = (slot) => (Number.isInteger(slot) && slot >= 0 ? slot % DEFAULTS.length : 0);
  const own = (o, k) => typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k);
  const index = (v, list) => (Number.isInteger(v) && v >= 0 && v < list.length ? v : null);

  NR.defaultSkin = (slot) => Object.assign({}, DEFAULTS[slotIndex(slot)]);

  /**
   * Keep only the valid parts of an untrusted skin. Returns an object holding
   * just the fields that passed (possibly none), so defaults can be filled later.
   */
  NR.sanitizeSkin = (raw) => {
    const out = {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    const c = index(raw.c, SKIN.COLORS), a = index(raw.a, SKIN.ACCENTS);
    if (c !== null) out.c = c;
    if (a !== null) out.a = a;
    if (own(SKIN.HATS, raw.h)) out.h = raw.h;
    if (own(SKIN.EYES, raw.e)) out.e = raw.e;
    if (own(SKIN.PATTERNS, raw.p)) out.p = raw.p;
    return out;
  };

  /** A complete, valid skin: the valid parts of `raw`, the slot's defaults for the rest. */
  NR.cleanSkin = (raw, slot) => Object.assign(NR.defaultSkin(slot), NR.sanitizeSkin(raw));

  /**
   * Give every roster entry a clean skin, and make body colours unique so nobody
   * is mistaken for someone else. Lower slots keep their pick; a later fighter
   * whose colour is taken gets its slot's classic colour, else the first free one.
   * Mutates and returns the roster.
   */
  NR.resolveSkins = (roster) => {
    const used = new Set();
    for (const r of [...roster].sort((x, y) => x.slot - y.slot)) {
      const s = NR.cleanSkin(r.skin, r.slot);
      if (used.has(s.c)) {
        const classic = DEFAULTS[slotIndex(r.slot)].c;
        s.c = !used.has(classic) ? classic : SKIN.COLORS.findIndex((_, i) => !used.has(i));
      }
      used.add(s.c);
      r.skin = s;
    }
    return roster;
  };

  /** The skin of a roster entry; entries from before skins existed get their slot's default. */
  NR.rosterSkin = (r) => (r && r.skin ? r.skin : NR.defaultSkin(r ? r.slot : 0));

  NR.skinColor = (skin) => SKIN.COLORS[(skin && index(skin.c, SKIN.COLORS)) ?? 0].hex;
  NR.skinAccent = (skin) => SKIN.ACCENTS[(skin && index(skin.a, SKIN.ACCENTS)) ?? 0].hex;

  /** A random skin, from a random generator returning [0, 1). */
  NR.randomSkin = (rand) => {
    const pick = (list) => list[Math.floor(rand() * list.length)];
    return {
      c: Math.floor(rand() * SKIN.COLORS.length), a: Math.floor(rand() * SKIN.ACCENTS.length),
      h: pick(Object.keys(SKIN.HATS)), e: pick(Object.keys(SKIN.EYES)), p: pick(Object.keys(SKIN.PATTERNS))
    };
  };
})(globalThis.NR);
