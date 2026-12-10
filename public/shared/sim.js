/*
 * sim.js: the rules and physics of one round.
 *
 * Who simulates what:
 *   - Matter.js moves the rigid bodies: fighter capsules, dropped weapons,
 *     crates and barrels, all against the solid parts of the stage.
 *   - Thin planks (jump-through platforms) and projectiles are handled here,
 *     because Matter has no one-way platforms and no swept bullets.
 *   - A fighter is one capsule. While in control it is held upright; when hit
 *     hard it is released to tumble freely. The arms, legs and head hanging off
 *     it are simulated by client/rig.js and never affect the outcome, so the
 *     network only has to carry the capsule.
 *
 * The same class also runs inside online clients with authoritative = false,
 * containing only the local player, to predict movement without waiting for
 * the server. In that mode nothing is damaged, spawned or picked up.
 */
(function (NR) {
  'use strict';

  const M = globalThis.Matter;
  const { Engine, Bodies, Body, Composite } = M;
  const C = NR.C, ST = NR.ST, BTN = NR.BTN;

  // Collision categories
  const CAT = { SOLID: 1, FIGHTER: 2, ITEM: 4, PROP: 8 };
  const HALF_H = C.HULL_H / 2, HALF_W = C.HULL_W / 2;
  const CORE = HALF_H - HALF_W; // half length of the capsule's inner segment

  const PROPS = {
    crate: { size: 44, hp: 45, density: 0.0011 },
    barrel: { size: 42, hp: 18, density: 0.0014, blast: 150, dmg: 46, kb: 18 }
  };
  NR.PROPS = PROPS;

  class Sim {
    /**
     * @param {object} o
     * @param {string} o.stage    key into NR.STAGES
     * @param {Array}  o.roster   [{ id, slot }] fighters taking part
     * @param {object} o.rules    { mode: 'rounds' | 'lives', target }
     * @param {number} o.seed
     * @param {boolean} [o.authoritative]  false for client-side prediction
     */
    constructor({ stage, roster, rules, seed = 1, authoritative = true }) {
      this.stageId = stage;
      this.stage = NR.STAGES[stage];
      this.rules = rules || { mode: 'rounds', target: 3 };
      this.auth = authoritative;
      this.rand = NR.rng(seed);
      this.tick = 0;
      this.events = [];
      this.nextId = 1;
      this.over = false;
      this.overTick = 0;
      this.winner = null;

      this.engine = Engine.create({ positionIterations: 8, velocityIterations: 6 });
      this.gravity = C.GRAVITY * this.stage.gravity;
      // Matter applies gravity.y * scale * dt^2 per step; solve for our px/step^2.
      this.engine.gravity.y = 1;
      this.engine.gravity.scale = this.gravity / (C.DT * C.DT);
      this.world = this.engine.world;

      this.solids = this.stage.solids.map(([x, y, w, h], i) => {
        const body = Bodies.rectangle(x + w / 2, y + h / 2, w, h, {
          isStatic: true, friction: this.stage.ice ? 0.02 : 0.6, restitution: 0.05,
          collisionFilter: { category: CAT.SOLID, mask: 0xffff }
        });
        body.nrSolid = i;
        Composite.add(this.world, body);
        return { x, y, w, h, belt: (this.stage.belts && this.stage.belts[i]) || 0, body };
      });

      this.planks = this.stage.planks.map((p) => ({
        def: p, x: p.x, y: p.y, w: p.w, px: p.x, py: p.y, vx: 0, vy: 0,
        shake: 0, // ticks since a crumbling plank was first stepped on
        gone: 0   // ticks until it grows back; solid when 0
      }));

      this.fighters = roster.map((r) => this.makeFighter(r));
      this.items = [];
      this.props = [];
      this.shots = [];
      this.nextDrop = 60;
      if (this.auth) for (const [kind, x, y] of this.stage.props || []) this.addProp(kind, x, y);
    }

    // ------------------------------------------------------------------ setup

    makeFighter(r) {
      const [x, y] = this.stage.spawns[r.slot % this.stage.spawns.length];
      const body = Bodies.rectangle(x, y, C.HULL_W, C.HULL_H, {
        chamfer: { radius: HALF_W - 1 }, density: 0.0022, friction: 0, frictionStatic: 0,
        frictionAir: 0, restitution: 0.05,
        collisionFilter: { category: CAT.FIGHTER, mask: CAT.SOLID | CAT.PROP }
      });
      const f = {
        id: r.id, slot: r.slot, body, inertia: body.inertia,
        st: ST.ACTIVE, hp: 100, lives: this.rules.mode === 'lives' ? this.rules.target : 1,
        aim: x < C.W / 2 ? 0 : Math.PI, fc: x < C.W / 2 ? 1 : -1,
        weapon: null, ammo: 0, fuse: 0,
        // movement state
        ground: 0, gvx: 0, gvy: 0, plank: null, coyote: 0, jbuf: 0, canCut: false,
        wallT: 0, wallDir: 0, drop: 0, stun: 0, rag: 0, ragAge: 0, getup: 0,
        // attack state: atk is a key into NR.WEAPONS while a melee attack plays
        atk: null, atkT: 0, atkAim: 0, hits: [], cd: 0, abuf: 0, combo: 0, comboT: 0, kickback: 0,
        inv: 0, respawn: 0, prev: 0, hazardCd: 0, propCd: 0,
        lastHitBy: null, lastHitT: -999, rewind: 0, hist: [],
        kos: 0, dealt: 0, falls: 0
      };
      body.nrF = f;
      Body.setInertia(body, Infinity);
      Composite.add(this.world, body);
      return f;
    }

    fighter(id) { return this.fighters.find((f) => f.id === id); }

    emit(t, data) { this.events.push(Object.assign({ t }, data)); }
    drainEvents() { const e = this.events; this.events = []; return e; }

    get locked() { return this.tick < C.COUNTDOWN; }

    // ------------------------------------------------------------------- step

    /** Advance one tick. `inputs` maps fighter id -> { m, a }. */
    step(inputs) {
      this.tick++;
      this.movePlanks();

      for (const f of this.fighters) this.control(f, inputs[f.id] || { m: 0, a: f.aim });
      this.separateFighters();

      // Remember where things were, for one-way planks and impact damage.
      for (const b of this.world.bodies) {
        if (b.isStatic) continue;
        this.capSpeed(b);
        b.nrBottom = lowest(b);
        b.nrVx = b.velocity.x; b.nrVy = b.velocity.y;
      }

      Engine.update(this.engine, C.DT);

      this.readContacts();
      for (const b of this.world.bodies) if (!b.isStatic) this.resolvePlanks(b);
      for (const f of this.fighters) this.afterPhysics(f);

      if (this.auth) {
        this.stepHazards();
        this.stepMelee();
        this.stepShots();
        this.stepItems();
        this.stepProps();
        this.stepDrops();
        this.stepOutcome();
      }

      for (const f of this.fighters) {
        f.hist.push(f.body.position.x, f.body.position.y);
        if (f.hist.length > 48) f.hist.splice(0, 2);
      }
    }

    capSpeed(b) {
      const v = b.velocity, s = Math.hypot(v.x, v.y);
      if (s > C.MAX_SPEED) Body.setVelocity(b, { x: (v.x / s) * C.MAX_SPEED, y: (v.y / s) * C.MAX_SPEED });
    }

    movePlanks() {
      for (const p of this.planks) {
        const at = NR.plankAt(p.def, this.tick);
        const was = NR.plankAt(p.def, this.tick - 1);
        p.px = was.x; p.py = was.y; p.x = at.x; p.y = at.y;
        p.vx = at.x - was.x; p.vy = at.y - was.y;
        if (p.gone > 0) p.gone--;
        else if (p.shake > 0 && ++p.shake > 45) {
          p.shake = 0; p.gone = 300;
          this.emit('crumble', { x: p.x + p.w / 2, y: p.y, w: p.w });
        }
      }
    }

    // ---------------------------------------------------------------- fighter

    control(f, inp) {
      const b = f.body;
      if (f.inv > 0) f.inv--;
      if (f.hazardCd > 0) f.hazardCd--;
      if (f.propCd > 0) f.propCd--;
      if (f.cd > 0) f.cd--;
      if (f.kickback > 0) f.kickback--;
      if (f.comboT > 0 && --f.comboT === 0) f.combo = 0;
      if (f.atk && ++f.atkT >= NR.swingLength(NR.WEAPONS[f.atk])) f.atk = null;

      if (f.st === ST.RAGDOLL) {
        // Stay down until the timer is up. Regaining control in mid-air is allowed:
        // it gives a fighter knocked off a ledge one chance to get back.
        f.ragAge++;
        if (f.rag > 0) f.rag--;
        const speed = Math.hypot(b.velocity.x, b.velocity.y);
        if (f.rag === 0 && (speed < 5 || !f.ground || f.ragAge > 130)) this.standUp(f);
        f.prev = inp.m;
        return;
      }
      if (f.st !== ST.ACTIVE) return;

      const m = this.locked ? 0 : inp.m;
      const pressed = m & ~f.prev;
      f.prev = m;

      if (f.getup > 0) {
        // Rotate back to vertical, lifting so the feet stay where they are.
        f.getup--;
        const from = b.angle, to = f.getup === 0 ? 0 : from * 0.72;
        const half = (a) => Math.abs(Math.cos(a)) * CORE + HALF_W;
        Body.setPosition(b, { x: b.position.x, y: b.position.y - (half(to) - half(from)) });
        Body.setAngle(b, to);
      }

      this.takeAim(f, inp, m);
      this.move(f, m, pressed);
      if (f.getup === 0) this.act(f, m, pressed);
    }

    takeAim(f, inp, m) {
      const dir = (m & BTN.R ? 1 : 0) - (m & BTN.L ? 1 : 0);
      if (inp.m & BTN.ASSIST) {
        // Keyboard aiming: eight directions, nudged toward an enemy in that cone.
        const ay = (m & BTN.D ? 1 : 0) - (m & BTN.U ? 1 : 0);
        let ang = dir || ay ? Math.atan2(ay, dir || (ay ? 0 : f.fc)) : (f.fc > 0 ? 0 : Math.PI);
        // Holding jump should not force aiming straight up while running.
        if (dir && ay < 0 && f.ground) ang = dir > 0 ? 0 : Math.PI;
        if (Number.isFinite(inp.a)) ang = inp.a; // analogue stick direction
        let best = 0.62;
        for (const o of this.fighters) {
          if (o === f || o.st >= ST.DEAD) continue;
          const dx = o.body.position.x - f.body.position.x, dy = o.body.position.y - f.body.position.y;
          const off = Math.abs(NR.wrapAngle(Math.atan2(dy, dx) - ang)) + Math.hypot(dx, dy) / 4000;
          if (off < best) { best = off; f.aim = Math.atan2(dy - 4 - C.SHOULDER_Y, dx); }
        }
        if (best === 0.62) f.aim = ang;
        if (dir && !f.atk) f.fc = dir;
      } else if (Number.isFinite(inp.a)) {
        f.aim = inp.a;
        if (!f.atk) f.fc = Math.cos(f.aim) >= 0 ? 1 : -1;
      }
    }

    move(f, m, pressed) {
      const b = f.body, held = NR.WEAPONS[f.weapon];
      const ice = this.stage.ice && f.ground;
      let vx = b.velocity.x, vy = b.velocity.y;
      const dir = f.stun > 0 ? 0 : (m & BTN.R ? 1 : 0) - (m & BTN.L ? 1 : 0);
      if (f.stun > 0) f.stun--;

      // Horizontal: ease toward the target speed, relative to what we stand on.
      let top = C.RUN * ((held && held.slow) || 1);
      if (f.atk && f.ground) top *= 0.72;
      const base = f.ground ? f.gvx : 0;
      const target = base + dir * top;
      const rel = vx - base;
      let accel;
      if (dir && Math.sign(rel) === dir && Math.abs(rel) > top) accel = f.ground ? 0.3 : 0.08; // keep momentum
      else if (dir) accel = f.ground ? (ice ? 0.2 : 0.95) : 0.5;
      else accel = f.ground ? (ice ? 0.05 : f.stun ? 0.25 : 0.75) : 0.07;
      vx += NR.clamp(target - vx, -accel, accel);

      // Jump: buffered presses and a little grace after leaving a ledge.
      if (f.coyote > 0) f.coyote--;
      if (f.wallT > 0) f.wallT--;
      if (f.jbuf > 0) f.jbuf--;
      if (pressed & BTN.U) f.jbuf = 7;
      if (f.jbuf && f.coyote && f.stun === 0) {
        vy = -C.JUMP + Math.min(0, f.gvy);
        f.jbuf = f.coyote = f.ground = 0; f.canCut = true;
        this.emit('jump', { id: f.id, x: b.position.x, y: b.position.y + HALF_H });
      } else if (f.jbuf && f.wallT && f.stun === 0) {
        vy = -C.JUMP * 0.92; vx = -f.wallDir * 7.6;
        f.jbuf = f.wallT = 0; f.canCut = true;
        this.emit('jump', { id: f.id, x: b.position.x + f.wallDir * HALF_W, y: b.position.y });
      }
      if (f.canCut && !(m & BTN.U) && vy < -4) { vy *= 0.5; f.canCut = false; } // short hop
      if (vy >= 0) f.canCut = false;

      // Wall slide, fast fall, and dropping through planks.
      if (!f.ground && f.wallT > 4 && dir === f.wallDir && vy > 2.6) vy = 2.6;
      if (m & BTN.D) {
        if (!f.ground && vy > -4) vy += 0.45;
        if (f.plank && f.ground && pressed & BTN.D) { f.drop = 9; f.plank = null; f.ground = 0; f.coyote = 0; }
      }
      if (f.drop > 0) f.drop--;
      Body.setVelocity(b, { x: vx, y: vy });
    }

    /** Attack, grab, throw. */
    act(f, m, pressed) {
      if (f.abuf > 0) f.abuf--;
      if (pressed & BTN.ATK) f.abuf = 8;
      const w = NR.WEAPONS[f.weapon || 'fists'];

      if (f.fuse > 0 && this.auth && --f.fuse === 0) { // held a lit bomb for too long
        const p = this.hand(f); f.weapon = null;
        this.explode(p.x, p.y, 150, NR.WEAPONS.bomb.dmg, NR.WEAPONS.bomb.kb, f.id);
        return;
      }
      if (f.stun > 0 || f.atk) return;

      if (pressed & BTN.GRAB) {
        if (f.weapon) { if (this.auth) this.throwWeapon(f, m & BTN.D ? 'drop' : 'throw'); return; }
        if (this.auth && this.pickUp(f)) return;
        if (this.auth || !this.nearItem) this.startMelee(f, 'kick');
        return;
      }

      const wants = f.abuf > 0 || (w.auto && m & BTN.ATK);
      if (!wants || f.cd > 0) return;
      if (w.kind === 'melee') { f.abuf = 0; this.startMelee(f, f.weapon || 'fists'); }
      else if (w.kind === 'bomb' || f.ammo <= 0) {
        f.abuf = 0;
        if (this.auth) this.throwWeapon(f, 'throw');
      } else { f.abuf = 0; this.fire(f, w); }
    }

    startMelee(f, key) {
      f.atk = key; f.atkT = 0; f.atkAim = f.aim; f.hits = [];
      f.fc = Math.cos(f.aim) >= 0 ? 1 : -1;
      if (key === 'fists') { f.combo = (f.combo % 3) + 1; f.comboT = 34; }
      // A small lunge makes melee feel committed and closes the last few pixels.
      const push = key === 'kick' ? 2.5 : 1.6;
      Body.setVelocity(f.body, { x: f.body.velocity.x + Math.cos(f.aim) * push, y: f.body.velocity.y + Math.min(0, Math.sin(f.aim)) * push });
      this.emit('swing', { id: f.id, k: key, x: f.body.position.x, y: f.body.position.y });
    }

    shoulder(f) { return { x: f.body.position.x, y: f.body.position.y + C.SHOULDER_Y }; }
    hand(f) {
      const s = this.shoulder(f);
      return { x: s.x + Math.cos(f.aim) * 22, y: s.y + Math.sin(f.aim) * 22 };
    }

    fire(f, w) {
      f.cd = w.cd; f.ammo--; f.kickback = 8;
      const c = Math.cos(f.aim), s = Math.sin(f.aim);
      Body.setVelocity(f.body, { x: f.body.velocity.x - c * w.recoil, y: f.body.velocity.y - s * w.recoil * (f.ground ? 0.6 : 1) });
      const from = this.shoulder(f);
      let mx = from.x + c * w.len, my = from.y + s * w.len;
      if (this.rayBlocked(from.x, from.y, mx, my)) { mx = from.x; my = from.y; }
      this.emit('shot', { id: f.id, k: f.weapon, x: mx, y: my, a: f.aim });
      if (!this.auth) return;
      for (let i = 0; i < w.n; i++) {
        const a = f.aim + (this.rand() - 0.5) * 2 * w.spread, v = w.speed * (w.n > 1 ? 0.85 + this.rand() * 0.3 : 1);
        this.addShot(w.shot, mx, my, Math.cos(a) * v, Math.sin(a) * v, f.id, w.dmg, w.kb);
      }
    }

    /** Let go of the capsule so that it tumbles. */
    ragdoll(f, ticks) {
      if (f.st === ST.ACTIVE) {
        f.st = ST.RAGDOLL; f.ragAge = 0; f.atk = null; f.getup = 0; f.plank = null; f.ground = 0;
        Body.setInertia(f.body, f.inertia);
        f.body.friction = 0.6; f.body.frictionAir = 0.02; f.body.restitution = 0.2;
      }
      f.rag = Math.max(f.rag, Math.ceil(ticks));
    }

    standUp(f) {
      f.st = ST.ACTIVE; f.getup = 12; f.rag = 0; f.stun = 0;
      const b = f.body;
      Body.setAngle(b, NR.wrapAngle(b.angle));
      Body.setAngularVelocity(b, 0);
      Body.setInertia(b, Infinity);
      b.friction = 0; b.frictionAir = 0; b.restitution = 0.05;
    }

    /** Overlapping fighters push each other apart gently instead of colliding. */
    separateFighters() {
      for (let i = 0; i < this.fighters.length; i++) for (let j = i + 1; j < this.fighters.length; j++) {
        const a = this.fighters[i], b = this.fighters[j];
        if (a.st !== ST.ACTIVE || b.st !== ST.ACTIVE) continue;
        const dx = b.body.position.x - a.body.position.x, dy = b.body.position.y - a.body.position.y;
        if (Math.abs(dx) > 26 || Math.abs(dy) > 60) continue;
        const push = (dx >= 0 ? 1 : -1) * (1 - Math.abs(dx) / 26) * 1.1;
        Body.setVelocity(a.body, { x: a.body.velocity.x - push, y: a.body.velocity.y });
        Body.setVelocity(b.body, { x: b.body.velocity.x + push, y: b.body.velocity.y });
      }
    }

    /** Read Matter's contact list to learn who is standing on or touching what. */
    readContacts() {
      for (const f of this.fighters) { f.wasGround = f.ground; f.ground = 0; f.plank = null; f.gvx = f.gvy = 0; }
      for (const pair of this.engine.pairs.list) {
        if (!pair.isActive) continue;
        const f = pair.bodyA.nrF || pair.bodyB.nrF;
        if (!f) continue;
        const other = pair.bodyA.nrF ? pair.bodyB : pair.bodyA;
        const n = pair.collision.normal, p = f.body.position;
        if (Math.abs(n.y) > 0.6 && other.position.y > p.y) {
          f.ground = 1;
          if (other.nrSolid !== undefined) f.gvx = this.locked ? 0 : this.solids[other.nrSolid].belt;
        } else if (Math.abs(n.x) > 0.8 && other.nrSolid !== undefined) {
          f.wallT = 7; f.wallDir = other.position.x > p.x ? 1 : -1;
        }
      }
    }

    /** One-way collision of a dynamic body with the thin planks. */
    resolvePlanks(b) {
      const f = b.nrF;
      if (f && (f.drop > 0 || f.st === ST.GONE)) return;
      const bottom = lowest(b);
      for (const p of this.planks) {
        if (p.gone) continue;
        if (b.position.x < p.x - 6 || b.position.x > p.x + p.w + 6) continue;
        if (b.velocity.y - p.vy < -0.01) continue;              // moving up through it
        if (b.nrBottom > p.py + 5 || bottom < p.y - 0.5) continue; // not crossing from above
        const impact = b.velocity.y - p.vy;
        Body.setPosition(b, { x: b.position.x, y: b.position.y + (p.y - bottom) });

        if (f && f.st === ST.ACTIVE) {
          Body.setVelocity(b, { x: b.velocity.x, y: p.vy });
          f.ground = 1; f.plank = p; f.gvx = p.vx; f.gvy = p.vy;
        } else {
          // Tumbling bodies: bounce a little, rub, and topple onto a flat side.
          let sx = 0, n = 0;
          for (const v of b.vertices) if (v.y > p.y - 1.5) { sx += v.x; n++; }
          const arm = n ? sx / n - b.position.x : 0;
          const grip = this.stage.ice ? 0.98 : 0.86;
          Body.setVelocity(b, {
            x: p.vx + (b.velocity.x - p.vx) * grip,
            y: p.vy - (impact > 3 ? impact * 0.3 : 0)
          });
          const torque = (arm * (this.gravity + impact * 0.25) * b.mass) / b.inertia;
          Body.setAngularVelocity(b, (b.angularVelocity - torque) * 0.9);
        }
        if (p.def.crumble && f && !p.shake) { p.shake = 1; this.emit('crack', { x: b.position.x, y: p.y }); }
        return;
      }
    }

    afterPhysics(f) {
      const b = f.body;
      if (f.st === ST.ACTIVE && f.ground) {
        f.coyote = 7;
        if (!f.wasGround && b.nrVy > 5) this.emit('land', { id: f.id, x: b.position.x, y: b.position.y + HALF_H, v: b.nrVy });
      } else if (f.st === ST.RAGDOLL || f.st === ST.DEAD) {
        // Limp bodies drag along the floor rather than rolling away like logs.
        if (f.ground && !this.stage.ice) {
          Body.setVelocity(b, { x: b.velocity.x * 0.82, y: b.velocity.y });
          Body.setAngularVelocity(b, b.angularVelocity * 0.8);
        }
        // Slamming into the scenery hurts.
        const jolt = Math.hypot(b.nrVx - b.velocity.x, b.nrVy - b.velocity.y);
        if (jolt > 12 && f.hazardCd === 0) {
          f.hazardCd = 12;
          this.emit('thud', { x: b.position.x, y: b.position.y, v: jolt });
          if (this.auth && f.st === ST.RAGDOLL) this.damage(f, Math.min(12, jolt * 0.45), 0, 0, f.lastHitBy, 'slam');
        }
      }
    }

    // ----------------------------------------------------------------- damage

    /** Distance from a segment to a fighter's capsule; also returns how far along. */
    hullHit(f, x0, y0, x1, y1, back) {
      let { x, y } = f.body.position;
      if (back > 0 && f.hist.length >= back * 2) { // lag compensation: where they were
        x = f.hist[f.hist.length - back * 2]; y = f.hist[f.hist.length - back * 2 + 1];
      }
      const a = f.body.angle, ux = -Math.sin(a) * CORE, uy = Math.cos(a) * CORE;
      const hit = NR.segSeg(x0, y0, x1, y1, x - ux, y - uy, x + ux, y + uy);
      hit.d -= HALF_W;
      return hit;
    }

    /**
     * Hurt a fighter and knock it around.
     * @param {number} kx,ky  knockback, in px per step
     * @param {?number} by    id of the fighter responsible, for scoring
     */
    damage(f, dmg, kx, ky, by, kind, at) {
      if (f.st === ST.GONE || f.inv > 0) return;
      const b = f.body;
      const scale = 1 + (1 - Math.max(0, f.hp) / 100) * 0.55; // the hurt fly further
      kx *= scale; ky *= scale;
      const kb = Math.hypot(kx, ky);
      Body.setVelocity(b, { x: b.velocity.x * 0.5 + kx, y: Math.min(b.velocity.y, 2) * 0.5 + ky });

      if (f.st !== ST.DEAD) {
        const dealt = Math.min(f.hp, dmg);
        f.hp -= dmg;
        if (by !== null && by !== undefined && by !== f.id) {
          f.lastHitBy = by; f.lastHitT = this.tick;
          const s = this.fighter(by); if (s) s.dealt += dealt;
        }
      }
      const p = at || b.position;
      if (dmg > 0) this.emit('hit', { id: f.id, by, k: kind, x: p.x, y: p.y, a: Math.atan2(ky, kx), d: Math.round(dmg), kb });

      if (kb >= C.RAGDOLL_KB) {
        this.ragdoll(f, 22 + kb * 1.6);
        Body.setAngularVelocity(b, NR.clamp(kx * 0.018, -0.35, 0.35));
        if (kb > 12.5 && f.weapon) this.throwWeapon(f, 'drop');
      } else if (f.st === ST.ACTIVE && kb > 0) f.stun = Math.max(f.stun, Math.ceil(5 + kb));

      if (f.hp <= 0 && f.st < ST.DEAD) this.kill(f, kind);
    }

    kill(f, cause) {
      f.hp = 0;
      if (f.weapon) this.throwWeapon(f, 'drop');
      this.ragdoll(f, 9999);
      f.st = cause === 'fall' ? ST.GONE : ST.DEAD;
      const credit = this.tick - f.lastHitT < 300 && f.lastHitBy !== null ? f.lastHitBy : null;
      if (credit !== null) { const s = this.fighter(credit); if (s) s.kos++; } else f.falls++;
      if (!this.over) f.lives--;
      f.respawn = this.rules.mode === 'lives' && f.lives > 0 ? C.RESPAWN : 0;
      this.emit('ko', { id: f.id, by: credit, k: cause, x: f.body.position.x, y: f.body.position.y });
    }

    respawnFighter(f) {
      let best = this.stage.spawns[0], far = -1;
      for (const s of this.stage.spawns) {
        let near = 1e9;
        for (const o of this.fighters) if (o !== f && o.st < ST.DEAD) near = Math.min(near, Math.hypot(o.body.position.x - s[0], o.body.position.y - s[1]));
        if (near > far) { far = near; best = s; }
      }
      this.standUp(f); f.getup = 0;
      Body.setAngle(f.body, 0);
      Body.setPosition(f.body, { x: best[0], y: best[1] - 60 });
      Body.setVelocity(f.body, { x: 0, y: 0 });
      Object.assign(f, { hp: 100, inv: 120, weapon: null, ammo: 0, fuse: 0, lastHitBy: null, hist: [], atk: null, cd: 0 });
      this.emit('spawn', { id: f.id, x: best[0], y: best[1] - 60 });
    }

    explode(x, y, radius, dmg, kb, by) {
      this.emit('boom', { x, y, r: radius });
      const push = (px, py) => {
        const dx = px - x, dy = py - y, d = Math.hypot(dx, dy) || 1;
        const k = NR.clamp(1.25 - d / radius, 0, 1);
        return { k, kx: (dx / d) * kb * k, ky: (dy / d) * kb * k - kb * 0.35 * k };
      };
      for (const f of this.fighters) {
        const p = push(f.body.position.x, f.body.position.y);
        if (p.k > 0) this.damage(f, dmg * p.k * (f.id === by ? 0.6 : 1), p.kx, p.ky, by, 'boom');
      }
      for (const o of [...this.items, ...this.props]) {
        const p = push(o.body.position.x, o.body.position.y);
        if (p.k <= 0) continue;
        Body.setVelocity(o.body, { x: o.body.velocity.x + p.kx, y: o.body.velocity.y + p.ky });
        Body.setAngularVelocity(o.body, (this.rand() - 0.5) * 0.5);
        if (o.hp !== undefined) { o.hp -= dmg * p.k; o.by = by; }
      }
    }

    /** Is there solid scenery between two points? */
    rayBlocked(x0, y0, x1, y1) {
      for (const s of this.solids) if (NR.segBox(x0, y0, x1, y1, s.x + s.w / 2, s.y + s.h / 2, s.w / 2, s.h / 2)) return true;
      return false;
    }

    stepMelee() {
      for (const f of this.fighters) {
        if (!f.atk || f.st !== ST.ACTIVE) continue;
        const w = NR.WEAPONS[f.atk], t = f.atkT;
        if (t < w.wind || t >= w.wind + w.act) continue;
        const s = this.shoulder(f);
        if (f.atk === 'kick') s.y += 18;
        const reach = w.stab ? w.reach * Math.max(0.2, NR.stabExtend(w, t)) : w.reach;

        for (const sub of [0, 0.5]) { // two samples per tick so fast swings cannot skip past anyone
          const a = NR.swingAngle(w, t + sub, f.atkAim, f.fc);
          const x1 = s.x + Math.cos(a) * reach, y1 = s.y + Math.sin(a) * reach;

          for (const o of this.fighters) {
            if (o === f || o.st === ST.GONE || f.hits.includes(o.id)) continue;
            let hit = this.hullHit(o, s.x, s.y, x1, y1, 0);
            if (hit.d > w.rad && f.rewind) hit = this.hullHit(o, s.x, s.y, x1, y1, f.rewind);
            if (hit.d > w.rad) continue;
            f.hits.push(o.id);
            let kb = w.kb, dmg = w.dmg;
            if (f.atk === 'fists' && f.combo === 3) { kb = 11; dmg = 12; } // third punch is the big one
            this.damage(o, dmg, Math.cos(f.atkAim) * kb, Math.sin(f.atkAim) * kb - kb * 0.38, f.id, f.atk,
              { x: s.x + Math.cos(a) * reach * hit.s, y: s.y + Math.sin(a) * reach * hit.s });
            this.wear(f);
          }
          for (const p of this.props) {
            if (f.hits.includes('p' + p.id)) continue;
            const half = PROPS[p.kind].size / 2 + w.rad;
            if (!NR.segBox(s.x, s.y, x1, y1, p.body.position.x, p.body.position.y, half, half, p.body.angle)) continue;
            f.hits.push('p' + p.id);
            p.hp -= w.dmg; p.by = f.id;
            Body.setVelocity(p.body, { x: p.body.velocity.x + Math.cos(f.atkAim) * w.kb * 0.8, y: p.body.velocity.y + Math.sin(f.atkAim) * w.kb * 0.6 - w.kb * 0.25 });
            this.emit('clank', { x: p.body.position.x, y: p.body.position.y });
          }
          // Swinging a weapon at a projectile bats it back.
          if (f.weapon) for (const b of this.shots) {
            if (b.by === f.id || b.k === 'icicle') continue;
            const near = NR.segSeg(s.x, s.y, x1, y1, b.x, b.y, b.x + b.vx, b.y + b.vy);
            if (near.d > w.rad + 14) continue;
            const v = Math.hypot(b.vx, b.vy) * 1.1;
            b.vx = Math.cos(f.atkAim) * v; b.vy = Math.sin(f.atkAim) * v; b.by = f.id; b.age = 0;
            this.emit('parry', { x: b.x, y: b.y });
          }
        }
      }
    }

    /** Melee weapons break after a number of hits. */
    wear(f) {
      if (!f.weapon || f.atk === 'kick') return;
      if (--f.ammo > 0) return;
      const p = this.hand(f);
      this.emit('break', { x: p.x, y: p.y, k: f.weapon });
      f.weapon = null;
    }

    stepHazards() {
      for (const h of this.stage.hazards) {
        if (h.type === 'icicles') {
          if (!this.locked && this.tick % h.every === 0) {
            const x = h.xs[Math.floor(this.rand() * h.xs.length)] + (this.rand() - 0.5) * 60;
            const s = this.addShot('icicle', x, 30, 0, 0, null, NR.SHOTS.icicle.dmg, NR.SHOTS.icicle.kb);
            s.wait = 55; // hangs and shakes first, as a warning
          }
          continue;
        }
        const z = NR.hazardAt(h, this.tick);
        if (!z.on) continue;

        for (const f of this.fighters) {
          if (f.st === ST.GONE || f.hazardCd > 0) continue;
          const p = f.body.position;
          if (z.r) {
            const hit = this.hullHit(f, z.x, z.y, z.x, z.y, 0);
            if (hit.d > z.r - 3) continue;
            const dx = p.x - z.x, dy = p.y - z.y, d = Math.hypot(dx, dy) || 1;
            const ball = h.type === 'ball';
            f.hazardCd = 24;
            const before = NR.hazardAt(h, this.tick - 1);
            this.damage(f, ball ? 18 : 30, (dx / d) * (ball ? 12 : 11) + (z.x - before.x) * 0.8, (dy / d) * 9 - 7, null, h.type);
          } else {
            const half = Math.abs(Math.cos(f.body.angle)) * CORE + HALF_W;
            if (p.x + HALF_W < z.x || p.x - HALF_W > z.x + z.w || p.y + half < z.y || p.y - half > z.y + z.h) continue;
            f.hazardCd = 30;
            if (h.type === 'lava') this.damage(f, 34, (800 - p.x) * 0.008, -19, null, 'lava');
            else this.damage(f, 40, (this.rand() - 0.5) * 12, -11, null, 'laser');
          }
        }
        // Hazards also deal with loose objects, so the floor never clogs up.
        for (const o of [...this.items, ...this.props]) {
          const p = o.body.position;
          const inside = z.r ? Math.hypot(p.x - z.x, p.y - z.y) < z.r + 14 : p.x > z.x && p.x < z.x + z.w && p.y > z.y && p.y < z.y + z.h;
          if (!inside) continue;
          if (h.type === 'lava') { o.dead = true; this.emit('sizzle', { x: p.x, y: z.y }); }
          else if (z.r) {
            const dx = p.x - z.x, dy = p.y - z.y, d = Math.hypot(dx, dy) || 1;
            Body.setVelocity(o.body, { x: (dx / d) * 11, y: (dy / d) * 9 - 4 });
            if (o.hp !== undefined) o.hp -= 15;
          }
        }
      }
    }

    // ------------------------------------------------------------ projectiles

    addShot(k, x, y, vx, vy, by, dmg, kb) {
      const s = { id: this.nextId++, k, x, y, vx, vy, by, dmg, kb, age: 0, bounces: NR.SHOTS[k].bounces || 0, wait: 0 };
      this.shots.push(s);
      return s;
    }

    stepShots() {
      for (const s of this.shots) {
        const d = NR.SHOTS[s.k];
        if (s.wait > 0) { s.wait--; continue; }
        if (++s.age > d.life) { s.dead = true; if (d.blast) this.blast(s, d); continue; }
        s.vy += d.grav;
        if (d.accel && Math.hypot(s.vx, s.vy) < 19) { s.vx *= d.accel; s.vy *= d.accel; }
        const x1 = s.x + s.vx, y1 = s.y + s.vy;

        // Find the first thing on this tick's path.
        let t = 2, what = null, ref = null, wall = null;
        for (const b of this.solids) {
          const h = NR.segBox(s.x, s.y, x1, y1, b.x + b.w / 2, b.y + b.h / 2, b.w / 2 + d.r * 0.5, b.h / 2 + d.r * 0.5);
          if (h && h.t < t) { t = h.t; what = 'wall'; wall = h; }
        }
        for (const p of this.props) {
          const half = PROPS[p.kind].size / 2;
          const h = NR.segBox(s.x, s.y, x1, y1, p.body.position.x, p.body.position.y, half, half, p.body.angle);
          if (h && h.t < t) { t = h.t; what = 'prop'; ref = p; wall = h; }
        }
        for (const f of this.fighters) {
          if (f.st === ST.GONE || f.inv > 0) continue;
          if (f.id === s.by && (s.age < 10 || s.k !== 'disc')) continue;
          const h = this.hullHit(f, s.x, s.y, x1, y1, 0);
          if (h.d <= d.r && h.s < t) { t = h.s; what = 'fighter'; ref = f; }
        }
        if (!what) { s.x = x1; s.y = y1; continue; }

        s.x += s.vx * t; s.y += s.vy * t;
        if (d.blast) { s.dead = true; this.blast(s, d); continue; }
        const v = Math.hypot(s.vx, s.vy) || 1;
        if (what === 'fighter') {
          s.dead = true;
          const head = ref.st === ST.ACTIVE && s.y < ref.body.position.y - 17;
          this.damage(ref, s.dmg * (head ? 1.5 : 1), (s.vx / v) * s.kb, (s.vy / v) * s.kb - s.kb * 0.25, s.by, head ? 'head' : s.k, { x: s.x, y: s.y });
        } else {
          if (what === 'prop') {
            ref.hp -= s.dmg; ref.by = s.by;
            Body.setVelocity(ref.body, { x: ref.body.velocity.x + (s.vx / v) * s.kb * 0.5, y: ref.body.velocity.y + (s.vy / v) * s.kb * 0.5 });
          }
          if (s.bounces > 0 && (wall.nx || wall.ny)) {
            s.bounces--;
            const dot = s.vx * wall.nx + s.vy * wall.ny;
            s.vx -= 2 * dot * wall.nx; s.vy -= 2 * dot * wall.ny;
            s.x += wall.nx * 1.5; s.y += wall.ny * 1.5;
            this.emit('ping', { x: s.x, y: s.y });
          } else { s.dead = true; this.emit('spark', { x: s.x, y: s.y, k: s.k }); }
        }
      }
      this.shots = this.shots.filter((s) => !s.dead && s.x > -400 && s.x < C.W + 400 && s.y < C.KILL_Y && s.y > -900);
    }

    blast(s, d) { this.explode(s.x, s.y, d.blast, s.dmg, s.kb, s.by); }

    // --------------------------------------------------------- dropped weapons

    addItem(k, x, y, ammo) {
      const w = NR.WEAPONS[k];
      const opt = { density: 0.001, friction: 0.5, frictionAir: 0.004, restitution: 0.25, collisionFilter: { category: CAT.ITEM, mask: CAT.SOLID | CAT.PROP } };
      const body = w.round ? Bodies.circle(x, y, w.w / 2, opt, 12) : Bodies.rectangle(x, y, w.w, w.h, opt);
      Composite.add(this.world, body);
      const full = w.kind === 'melee' ? w.uses : w.ammo;
      const it = { id: this.nextId++, k, body, ammo: ammo === undefined ? full : ammo, fuse: 0, by: null, flying: 0, idle: 0, chute: false };
      this.items.push(it);
      return it;
    }

    nearestItem(f, range) {
      let best = null, bd = range;
      for (const it of this.items) {
        const d = Math.hypot(it.body.position.x - f.body.position.x, (it.body.position.y - f.body.position.y) * 0.8);
        if (d < bd && !(it.flying && it.by === f.id)) { bd = d; best = it; }
      }
      return best;
    }

    pickUp(f) {
      const it = this.nearestItem(f, 62);
      if (!it) return false;
      f.weapon = it.k; f.ammo = it.ammo; f.fuse = it.fuse; f.cd = 6;
      this.removeItem(it);
      this.emit('pickup', { id: f.id, k: it.k, x: it.body.position.x, y: it.body.position.y });
      return true;
    }

    removeItem(it) {
      Composite.remove(this.world, it.body);
      this.items = this.items.filter((o) => o !== it);
    }

    throwWeapon(f, how) {
      const w = NR.WEAPONS[f.weapon], p = this.hand(f);
      const s = this.shoulder(f);
      if (this.rayBlocked(s.x, s.y, p.x, p.y)) { p.x = s.x; p.y = s.y; }
      const it = this.addItem(f.weapon, p.x, p.y, f.ammo);
      it.fuse = f.fuse;
      const v = f.body.velocity;
      if (how === 'throw') {
        const speed = 17, c = Math.cos(f.aim), sn = Math.sin(f.aim);
        Body.setVelocity(it.body, { x: c * speed + v.x * 0.35, y: sn * speed - 2.2 + v.y * 0.2 });
        // Spears fly point first; everything else spins.
        Body.setAngle(it.body, f.aim);
        Body.setAngularVelocity(it.body, w.stab ? 0 : 0.32 * f.fc);
        it.by = f.id; it.flying = 1;
        if (w.kind === 'bomb' && !it.fuse) it.fuse = w.fuse;
        this.emit('throw', { id: f.id, x: p.x, y: p.y });
        f.cd = 10; f.kickback = 8;
      } else {
        Body.setVelocity(it.body, { x: v.x * 0.5 + (this.rand() - 0.5) * 4, y: v.y * 0.5 - 3 });
        Body.setAngularVelocity(it.body, (this.rand() - 0.5) * 0.4);
      }
      f.weapon = null; f.ammo = 0; f.fuse = 0;
    }

    stepItems() {
      for (const it of this.items) {
        const b = it.body, w = NR.WEAPONS[it.k], sp = Math.hypot(b.velocity.x, b.velocity.y);
        it.idle++;
        if (it.chute) {
          if (b.velocity.y > 2.4) Body.setVelocity(b, { x: b.velocity.x * 0.9, y: 2.4 });
          const touched = Math.abs(b.nrVy - b.velocity.y) > this.gravity + 0.6 && b.velocity.y < 1.5;
          if (touched) it.chute = false;
        }
        if (it.flying) {
          it.flying++;
          if (w.stab && sp > 8) Body.setAngle(b, Math.atan2(b.velocity.y, b.velocity.x));
          if (sp < 6) it.flying = 0;
          for (const f of this.fighters) {
            if (!it.flying) break;
            if (f.st >= ST.DEAD || f.inv > 0 || (f.id === it.by && it.flying < 25)) continue;
            const hit = this.hullHit(f, b.position.x - b.velocity.x, b.position.y - b.velocity.y, b.position.x, b.position.y, 0);
            if (hit.d > 13) continue;
            const kb = 7.5;
            this.damage(f, w.thr, (b.velocity.x / sp) * kb, (b.velocity.y / sp) * kb - 3, it.by, 'thrown', { x: b.position.x, y: b.position.y });
            Body.setVelocity(b, { x: -b.velocity.x * 0.25, y: -5 });
            it.flying = 0;
          }
        }
        if (it.fuse > 0 && --it.fuse === 0) {
          it.dead = true;
          this.explode(b.position.x, b.position.y, 150, w.dmg, w.kb, it.by);
        }
        const empty = it.ammo <= 0;
        if (b.position.y > C.KILL_Y || Math.abs(b.position.x - C.W / 2) > C.W / 2 + 300 || it.idle > (empty ? 150 : 1500)) it.dead = true;
      }
      for (const it of this.items.filter((i) => i.dead)) this.removeItem(it);
    }

    /** Parachute in fresh weapons. */
    stepDrops() {
      if (this.over || --this.nextDrop > 0 || this.items.length >= 7) return;
      this.nextDrop = 150 + this.rand() * 130;
      let pick = this.rand() * NR.SPAWNABLE.reduce((n, k) => n + NR.WEAPONS[k].odds, 0);
      const k = NR.SPAWNABLE.find((id) => (pick -= NR.WEAPONS[id].odds) <= 0) || 'bat';
      const spots = [...this.solids, ...this.planks.filter((p) => !p.gone)];
      const s = spots[Math.floor(this.rand() * spots.length)];
      const it = this.addItem(k, s.x + s.w * (0.2 + this.rand() * 0.6), -60);
      it.chute = true;
      Body.setAngle(it.body, (this.rand() - 0.5) * 0.4);
    }

    // ------------------------------------------------------- crates and barrels

    addProp(kind, x, y) {
      const d = PROPS[kind];
      const body = Bodies.rectangle(x, y, d.size, d.size, {
        density: d.density, friction: 0.5, frictionAir: 0.004, restitution: 0.1,
        collisionFilter: { category: CAT.PROP, mask: 0xffff }
      });
      Composite.add(this.world, body);
      this.props.push({ id: this.nextId++, kind, body, hp: d.hp, by: null });
    }

    stepProps() {
      for (const p of this.props) {
        const b = p.body, sp = Math.hypot(b.velocity.x, b.velocity.y);
        if (sp > 8.5) for (const f of this.fighters) {
          if (f.st >= ST.DEAD || f.propCd > 0 || p.by === f.id) continue;
          if (Math.hypot(f.body.position.x - b.position.x, f.body.position.y - b.position.y) > 62) continue;
          const toward = (f.body.position.x - b.position.x) * b.velocity.x + (f.body.position.y - b.position.y) * b.velocity.y;
          if (toward <= 0) continue;
          f.propCd = 30;
          this.damage(f, Math.min(24, sp * 1.3), b.velocity.x * 0.9, b.velocity.y * 0.5 - 4, p.by, 'prop');
        }
        if (p.hp <= 0) {
          p.dead = true;
          const d = PROPS[p.kind];
          if (d.blast) this.explode(b.position.x, b.position.y, d.blast, d.dmg, d.kb, p.by);
          else this.emit('smash', { x: b.position.x, y: b.position.y });
        }
        if (b.position.y > C.KILL_Y) p.dead = true;
      }
      for (const p of this.props.filter((o) => o.dead)) Composite.remove(this.world, p.body);
      this.props = this.props.filter((o) => !o.dead);
    }

    // ---------------------------------------------------------------- outcome

    stepOutcome() {
      for (const f of this.fighters) {
        const p = f.body.position;
        if (f.st !== ST.GONE && (p.y > C.KILL_Y || p.x < -C.KILL_PAD_X || p.x > C.W + C.KILL_PAD_X)) {
          if (f.st === ST.DEAD) f.st = ST.GONE; else this.kill(f, 'fall');
          this.emit('splash', { x: p.x, y: p.y });
        }
        if (f.st === ST.GONE) { Body.setPosition(f.body, { x: p.x, y: C.KILL_Y + 300 }); Body.setVelocity(f.body, { x: 0, y: 0 }); }
        if (f.respawn > 0 && --f.respawn === 0 && !this.over) this.respawnFighter(f);
      }
      if (this.over || this.fighters.length < 2) return;

      const overtime = this.rules.mode === 'rounds' ? C.OVERTIME : C.OVERTIME * 4;
      if (this.tick === overtime) this.emit('overtime', {});
      let standing = this.fighters.filter((f) => f.st < ST.DEAD || f.lives > 0);
      if (this.tick > overtime && this.tick % 15 === 0) {
        for (const f of standing) {
          if (f.st < ST.DEAD && this.fighters.filter((o) => o.st < ST.DEAD || o.lives > 0).length > 1) {
            f.hp -= 1; if (f.hp <= 0) this.kill(f, 'overtime');
          }
        }
        standing = this.fighters.filter((f) => f.st < ST.DEAD || f.lives > 0);
      }
      if (standing.length <= 1) {
        this.over = true; this.overTick = this.tick;
        this.winner = standing.length ? standing[0].id : null;
        this.emit('roundover', { id: this.winner });
      }
    }

    // ---------------------------------------------------------------- snapshot

    /** Plain-data picture of the round: what the renderer draws and the network sends. */
    snapshot() {
      return {
        tick: this.tick, over: this.over ? 1 : 0, win: this.winner,
        f: this.fighters.map((f) => ({
          id: f.id, x: f.body.position.x, y: f.body.position.y, a: f.body.angle,
          vx: f.body.velocity.x, vy: f.body.velocity.y, hp: Math.max(0, f.hp), st: f.st,
          aim: f.aim, fc: f.fc, w: f.weapon, am: f.ammo === Infinity ? -1 : f.ammo,
          ak: f.atk, at: f.atkT, aa: f.atkAim, g: f.ground, gx: f.gvx, lv: Math.max(0, f.lives),
          inv: f.inv, fu: f.fuse, cb: f.combo, kk: f.kickback, wl: f.wallT > 3 ? f.wallDir : 0, rs: f.respawn
        })),
        i: this.items.map((i) => ({ id: i.id, k: i.k, x: i.body.position.x, y: i.body.position.y, a: i.body.angle, c: i.chute ? 1 : 0, fu: i.fuse, e: i.ammo <= 0 ? 1 : 0 })),
        p: this.props.map((p) => ({ id: p.id, k: p.kind, x: p.body.position.x, y: p.body.position.y, a: p.body.angle })),
        b: this.shots.map((s) => ({ id: s.id, k: s.k, x: s.x, y: s.y, vx: s.vx, vy: s.vy })),
        // crumbling planks: -1 gone, otherwise how long they have been shaking
        pl: this.planks.map((p) => (p.gone ? -1 : p.shake))
      };
    }

    // ------------------------------------------------- prediction (see net.js)

    /** Full-precision movement state of one fighter, sent only to its owner. */
    exportOwn(id) {
      const f = this.fighter(id);
      if (!f) return null;
      const b = f.body, r = (v) => Math.round(v * 1000) / 1000;
      return [r(b.position.x), r(b.position.y), r(b.velocity.x), r(b.velocity.y), r(b.angle), f.st, f.ground, r(f.gvx), r(f.gvy),
        f.coyote, f.jbuf, f.canCut ? 1 : 0, f.wallT, f.wallDir, f.drop, r(f.stun), f.getup, f.weapon, f.ammo === Infinity ? -1 : f.ammo,
        f.atk, f.atkT, r(f.atkAim), f.cd, f.abuf, f.combo, f.comboT, f.prev, f.fc, f.plank ? this.planks.indexOf(f.plank) : -1];
    }

    importOwn(id, s) {
      const f = this.fighter(id), b = f.body;
      [f.st, f.ground, f.gvx, f.gvy, f.coyote, f.jbuf, f.canCut, f.wallT, f.wallDir, f.drop, f.stun, f.getup, f.weapon, f.ammo,
        f.atk, f.atkT, f.atkAim, f.cd, f.abuf, f.combo, f.comboT, f.prev, f.fc] = s.slice(5);
      if (f.ammo === -1) f.ammo = Infinity;
      f.canCut = !!f.canCut;
      f.plank = s[28] >= 0 ? this.planks[s[28]] : null;
      Body.setPosition(b, { x: s[0], y: s[1] });
      Body.setAngle(b, s[4]);
      Body.setVelocity(b, { x: s[2], y: s[3] });
      Body.setAngularVelocity(b, 0);
    }
  }

  /** Lowest point of a body. (Matter's own bounds are padded by velocity.) */
  function lowest(b) {
    let y = -Infinity;
    for (const v of b.vertices) if (v.y > y) y = v.y;
    return y;
  }

  NR.Sim = Sim;
})(globalThis.NR);
