/* Era Siege — shared game simulation.
 * Runs authoritatively on the server (multiplayer) and in the browser (vs AI).
 * Fixed 20 Hz tick. No DOM or Node APIs used here. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.EraSim = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const TICK_RATE = 20;
  const DT = 1 / TICK_RATE;
  const WORLD_W = 1600;
  const BASE_X = [95, 1505];          // base centres
  const BASE_FRONT = [150, 1450];     // units stop here
  const SPAWN_X = [150, 1450];
  const DIR = [1, -1];
  const SPACING = 6;                  // gap between allies
  const QUEUE_MAX = 5;
  const START_GOLD = 175;

  const AGES = ['Stone Age', 'Medieval', 'Renaissance', 'Modern', 'Future'];
  const AGE_STAT = 2.8;               // hp / damage growth per age
  const AGE_COST = 2.0;               // cost growth per age
  const EVOLVE_XP = [1500, 5000, 14000, 40000];
  const BASE_HP = [700, 1600, 3800, 9000, 21000];

  const KINDS = [
    { key: 'melee',  cost: 15,  hp: 60,  dmg: 9,  range: 6,   speed: 44, cd: 1.0, spawn: 1.0, w: 10 },
    { key: 'ranged', cost: 25,  hp: 42,  dmg: 7,  range: 150, speed: 40, cd: 1.3, spawn: 1.4, w: 10 },
    { key: 'heavy',  cost: 100, hp: 300, dmg: 26, range: 10,  speed: 32, cd: 1.6, spawn: 3.0, w: 20 },
  ];
  const UNIT_NAMES = [
    ['Clubber', 'Slinger', 'Mammoth Rider'],
    ['Swordsman', 'Archer', 'Knight'],
    ['Pikeman', 'Musketeer', 'Cannon'],
    ['Commando', 'Rifleman', 'Tank'],
    ['Blade Droid', 'Plasma Trooper', 'Titan Mech'],
  ];
  // Three turret types per age: light (fast, cheap), long (reach) and heavy (splash).
  const TURRET_NAMES = [
    ['Sling Post', 'Spear Launcher', 'Boulder Catapult'],
    ['Crossbow Perch', 'Ballista', 'Fire Pot Hurler'],
    ['Swivel Gun', 'Long Culverin', 'Mortar'],
    ['Machine Gun Nest', 'Sniper Post', 'Rocket Pod'],
    ['Pulse Blaster', 'Rail Lance', 'Plasma Mortar'],
  ];
  const TURRET_KINDS = [
    { key: 'light', cost: 100, dmg: 6,  cd: 0.75, range: 260, splash: 0 },
    { key: 'long',  cost: 180, dmg: 13, cd: 1.3,  range: 380, splash: 0 },
    { key: 'heavy', cost: 320, dmg: 30, cd: 2.4,  range: 250, splash: 50 },
  ];
  const SLOT_COST = [0, 300, 1200, 4000];   // turret spots 2-4 are bought
  const SLOTS = 4;
  const SPECIAL_NAMES = ['Meteor Shower', 'Arrow Rain', 'Cannon Barrage', 'Airstrike', 'Orbital Laser'];
  const SPECIAL_CD = 75;              // seconds
  const SPECIAL_FIRST = 45;
  const FURY_START = 11 * 60;         // overtime "Siege Storm": bases crumble and take extra damage

  // AI difficulty economy handicaps (applied to the bot's side only)
  const HANDICAP = { easy: { gold: 0.65, xp: 0.6 }, normal: { gold: 1.0, xp: 1.0 }, hard: { gold: 1.3, xp: 1.6 } };

  function pow(b, e) { return Math.pow(b, e); }

  const UNIT_STATS = [];
  for (let a = 0; a < 5; a++) {
    for (let k = 0; k < 3; k++) {
      const b = KINDS[k];
      UNIT_STATS.push({
        type: a * 3 + k, age: a, kind: k, key: b.key, name: UNIT_NAMES[a][k],
        cost: Math.round(b.cost * pow(AGE_COST, a)),
        hp: Math.round(b.hp * pow(AGE_STAT, a)),
        dmg: Math.round(b.dmg * pow(AGE_STAT, a) * 10) / 10,
        range: k === 1 ? Math.round(b.range * (1 + 0.08 * a)) : b.range,
        speed: Math.round(b.speed * (1 + 0.05 * a)),
        cd: b.cd, spawn: b.spawn, w: b.w,
      });
    }
  }
  function unitStats(age, kind) { return UNIT_STATS[age * 3 + kind]; }
  function turretStats(age, kind) {
    kind = kind | 0;
    const b = TURRET_KINDS[kind];
    return {
      type: age * 3 + kind, age, kind, key: b.key, name: TURRET_NAMES[age][kind],
      cost: Math.round(b.cost * pow(AGE_COST + 0.15, age)),
      dmg: Math.round(b.dmg * pow(AGE_STAT, age) * 10) / 10,
      cd: b.cd, range: b.range + 15 * age, splash: b.splash,
    };
  }
  function slotCost(i) { return SLOT_COST[i] || 0; }
  function killGold(st) { return Math.round(st.cost * 1.3); }
  function killXp(st) { return Math.round(st.cost * 2.2); }
  function passiveGold(age) { return 1.4 * pow(AGE_COST, age); }   // per second
  function evolveCost(age) { return age < 4 ? EVOLVE_XP[age] : null; }

  // tiny deterministic RNG so specials can be reproduced if needed
  function rng(seed) {
    let s = seed >>> 0 || 1;
    return function () { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 100000) / 100000; };
  }

  function mkPlayer() {
    return {
      gold: START_GOLD, xp: 0, age: 0, hp: BASE_HP[0], maxHp: BASE_HP[0],
      queue: [], qProg: 0, turrets: [null, null, null, null], slots: 1,
      specialCd: SPECIAL_FIRST, kills: 0, spent: 0, score: 0,
    };
  }

  class Sim {
    constructor(opts) {
      opts = opts || {};
      this.tick = 0;
      this.players = [mkPlayer(), mkPlayer()];
      this.units = [];
      this.nextId = 1;
      this.events = [];
      this.impacts = [];   // pending special impacts
      this.effects = [];   // visual special effects {side, age, start, dur, x0, x1}
      this.winner = -1;
      this.over = false;
      this.reason = '';
      this.goldMult = opts.goldMult || [1, 1];
      this.xpMult = opts.xpMult || [1, 1];
      this.overtime = false;
      this.rand = rng(opts.seed || (Date.now() & 0xffffff));
    }

    get time() { return this.tick * DT; }

    applyInput(side, inp) {
      if (this.over || !inp || (side !== 0 && side !== 1)) return false;
      const p = this.players[side];
      switch (inp.t) {
        case 'spawn': {
          const k = inp.k | 0;
          if (k < 0 || k > 2 || p.queue.length >= QUEUE_MAX) return false;
          const st = unitStats(p.age, k);
          if (p.gold < st.cost) return false;
          p.gold -= st.cost; p.spent += st.cost;
          p.queue.push(st.type);
          return true;
        }
        case 'evolve': {
          if (p.age >= 4 || p.xp < EVOLVE_XP[p.age]) return false;
          p.xp -= EVOLVE_XP[p.age];
          p.age++;
          p.hp = (p.hp / p.maxHp) * BASE_HP[p.age];   // keep the damage ratio
          p.maxHp = BASE_HP[p.age];
          this.events.push(['evolve', side, p.age]);
          return true;
        }
        case 'slot': {   // unlock the next turret spot
          if (p.slots >= SLOTS) return false;
          const c = slotCost(p.slots);
          if (p.gold < c) return false;
          p.gold -= c; p.spent += c;
          p.slots++;
          this.events.push(['slot', side, p.slots - 1]);
          return true;
        }
        case 'turret': {
          const s = inp.slot | 0;
          if (s < 0 || s >= p.slots) return false;
          const t = p.turrets[s];
          if (inp.a === 'buy') {
            const kind = inp.k | 0;
            if (t || kind < 0 || kind > 2) return false;
            const ts = turretStats(p.age, kind);
            if (p.gold < ts.cost) return false;
            p.gold -= ts.cost; p.spent += ts.cost;
            p.turrets[s] = { age: p.age, kind, cd: 0.5, paid: ts.cost };
            this.events.push(['tbuy', side, s]);
            return true;
          }
          if (inp.a === 'sell') {
            if (!t) return false;
            p.gold += Math.floor(t.paid * 0.5);
            p.turrets[s] = null;
            this.events.push(['tsell', side, s]);
            return true;
          }
          return false;
        }
        case 'special': {
          if (p.specialCd > 0) return false;
          p.specialCd = SPECIAL_CD;
          this.launchSpecial(side, p.age);
          return true;
        }
      }
      return false;
    }

    launchSpecial(side, age) {
      const enemies = this.units.filter(u => u.side !== side);
      const dir = DIR[side];
      // target the enemy army if any, else the middle of the enemy half
      let lo, hi;
      if (enemies.length) {
        lo = Math.min(...enemies.map(u => u.x)) - 50;
        hi = Math.max(...enemies.map(u => u.x)) + 50;
      } else if (side === 0) { lo = 800; hi = 1400; } else { lo = 200; hi = 800; }
      lo = Math.max(lo, 160); hi = Math.min(hi, WORLD_W - 160);
      if (hi - lo < 200) { const m = (hi + lo) / 2; lo = Math.max(160, m - 100); hi = Math.min(WORLD_W - 160, m + 100); }
      const m = pow(AGE_STAT, age);
      const t0 = this.tick;
      const R = this.rand;
      const add = (x, delay, dmg, radius) => this.impacts.push({ side, age, x, at: t0 + Math.round(delay * TICK_RATE), dmg, radius });
      let dur = 3;
      if (age === 0) {        // meteors: few, big, random
        for (let i = 0; i < 12; i++) add(lo + R() * (hi - lo), 0.8 + i * 0.2 + R() * 0.15, 45 * m, 45);
        dur = 3.6;
      } else if (age === 1) { // arrow rain: many small hits
        for (let i = 0; i < 40; i++) add(lo + R() * (hi - lo), 0.7 + i * 0.05 + R() * 0.2, 15 * m, 22);
        dur = 3.2;
      } else if (age === 2) { // cannon barrage: walks forward
        for (let i = 0; i < 12; i++) add(lo + (hi - lo) * (i + R() * 0.5) / 12, 0.6 + i * 0.18, 40 * m, 48);
        dur = 3.0;
      } else if (age === 3) { // airstrike: plane sweeps along the lane
        const a = dir > 0 ? lo : hi, b = dir > 0 ? hi : lo;
        for (let i = 0; i < 14; i++) add(a + (b - a) * i / 13, 0.9 + i * 0.12, 38 * m, 46);
        dur = 3.2;
      } else {                 // orbital laser: continuous sweep
        const a = dir > 0 ? lo : hi, b = dir > 0 ? hi : lo;
        for (let i = 0; i < 30; i++) add(a + (b - a) * i / 29, 0.8 + i * 0.06, 20 * m, 30);
        dur = 3.0;
      }
      const a = dir > 0 ? lo : hi, b = dir > 0 ? hi : lo;
      this.effects.push({ side, age, start: t0, dur, x0: a, x1: b });
      this.events.push(['special', side, age]);
    }

    spawnUnit(side, type) {
      const st = UNIT_STATS[type];
      const u = {
        id: this.nextId++, side, type, x: SPAWN_X[side] - DIR[side] * st.w * 0.2,
        hp: st.hp, st, cd: 0.2 + this.rand() * 0.4, state: 0,
      };
      this.units.push(u);
      this.events.push(['spawn', side, type]);
    }

    damageUnit(u, dmg, bySide) {
      if (u.hp <= 0) return;
      const dealt = Math.min(u.hp, dmg);
      u.hp -= dmg;
      const p = this.players[bySide];
      const xm = this.xpMult[bySide];
      p.xp += dealt * 0.35 * xm;
      if (u.hp <= 0) {
        p.gold += killGold(u.st) * this.goldMult[bySide];
        p.xp += killXp(u.st) * xm;
        p.kills++;
        p.score += u.st.cost;
        this.events.push(['die', u.side, u.type, Math.round(u.x)]);
      }
    }

    damageBase(side, dmg, bySide) {
      const p = this.players[side];
      if (p.hp <= 0) return;
      let mult = 1;
      if (this.time > FURY_START) mult += 0.4 * (this.time - FURY_START) / 60;
      dmg *= mult;
      p.hp -= dmg;
      this.players[bySide].score += dmg * 0.05;
      this.players[bySide].xp += dmg * 0.15 * this.xpMult[bySide];
      this.events.push(['bhit', side]);
      if (p.hp <= 0) {
        p.hp = 0;
        this.end(bySide, 'base');
      }
    }

    end(winner, reason) {
      if (this.over) return;
      this.over = true; this.winner = winner; this.reason = reason || '';
      this.events.push(['over', winner, this.reason]);
    }

    step() {
      if (this.over) return;
      this.tick++;
      const units = this.units;
      // economy, queues, cooldowns
      for (let s = 0; s < 2; s++) {
        const p = this.players[s];
        p.gold += passiveGold(p.age) * DT * this.goldMult[s];
        if (p.specialCd > 0) p.specialCd = Math.max(0, p.specialCd - DT);
        if (p.queue.length) {
          const st = UNIT_STATS[p.queue[0]];
          p.qProg = Math.min(st.spawn, p.qProg + DT);
          if (p.qProg >= st.spawn) {
            // spawn only when the spawn point is clear of own units
            let clear = true;
            for (const u of units) {
              if (u.side === s && Math.abs(u.x - SPAWN_X[s]) < u.st.w + st.w + SPACING) { clear = false; break; }
            }
            if (clear) { this.spawnUnit(s, p.queue.shift()); p.qProg = 0; }
          }
        } else p.qProg = 0;
      }

      // overtime "Siege Storm": both bases crumble at a growing rate, faster
      // for the side whose half the enemy has pushed into, so every match ends
      if (this.time > FURY_START) {
        if (!this.overtime) { this.overtime = true; this.events.push(['overtime']); }
        const minPast = (this.time - FURY_START) / 60;
        const rate = 0.003 + 0.004 * minPast;
        const push = this.pressure();
        const before = this.players.map(p => p.hp / p.maxHp);
        for (let s = 0; s < 2; s++) {
          const p = this.players[s];
          p.hp -= p.maxHp * rate * (0.5 + 1.5 * push[s]) * DT;
        }
        const dead = this.players.map(p => p.hp <= 0);
        if (dead[0] || dead[1]) {
          let w;
          if (dead[0] && dead[1]) w = before[0] >= before[1] ? 0 : 1;
          else w = dead[0] ? 1 : 0;
          this.players[1 - w].hp = 0;
          if (this.players[w].hp < 1) this.players[w].hp = 1;
          this.end(w, 'storm');
          return;
        }
      }

      // order each side front-first
      const sides = [[], []];
      for (const u of units) sides[u.side].push(u);
      sides[0].sort((a, b) => b.x - a.x);
      sides[1].sort((a, b) => a.x - b.x);

      for (let s = 0; s < 2; s++) {
        const own = sides[s], foe = sides[1 - s], dir = DIR[s];
        let ei = 0;
        for (let i = 0; i < own.length; i++) {
          const u = own[i], st = u.st;
          if (u.hp <= 0) continue;
          while (ei < foe.length && foe[ei].hp <= 0) ei++;
          const enemyFront = ei < foe.length ? foe[ei] : null;
          u.cd -= DT;
          const front = u.x + dir * st.w;     // leading edge
          // distance to nearest enemy unit and to enemy base front
          let target = null, dist = Infinity;
          if (enemyFront) {
            dist = (enemyFront.x - dir * enemyFront.st.w - front) * dir;
            target = enemyFront;
          }
          const baseDist = (BASE_FRONT[1 - s] - front) * dir;
          let attacking = false;
          if (target && dist <= st.range) {
            attacking = true;
            if (u.cd <= 0) {
              u.cd = st.cd;
              this.events.push(['shot', s, u.type, Math.round(u.x), Math.round(target.x)]);
              this.damageUnit(target, st.dmg, s);
            }
          } else if (baseDist <= st.range && (!target || baseDist < dist)) {
            attacking = true;
            if (u.cd <= 0) {
              u.cd = st.cd;
              this.events.push(['shot', s, u.type, Math.round(u.x), BASE_FRONT[1 - s] + dir * 20]);
              this.damageBase(1 - s, st.dmg, s);
              if (this.over) return;
            }
          }
          if (attacking) { u.state = 1; continue; }
          // move, respecting the ally ahead and the enemy front / base
          let step = st.speed * DT;
          if (i > 0) {
            const ahead = own[i - 1];
            const gap = ((ahead.x - dir * ahead.st.w) - front) * dir - SPACING;
            step = Math.min(step, Math.max(0, gap));
          }
          if (target) step = Math.min(step, Math.max(0, dist));
          step = Math.min(step, Math.max(0, baseDist));
          u.x += dir * step;
          u.state = step > 0.01 ? 0 : 2;
        }
      }

      // turrets
      for (let s = 0; s < 2; s++) {
        const p = this.players[s];
        const foe = sides[1 - s];
        for (let k = 0; k < SLOTS; k++) {
          const t = p.turrets[k];
          if (!t) continue;
          t.cd -= DT;
          if (t.cd > 0) continue;
          const e = foe.find(f => f.hp > 0);
          if (!e) continue;
          const ts = turretStats(t.age, t.kind);
          if (Math.abs(e.x - BASE_FRONT[s]) > ts.range) continue;
          t.cd = ts.cd;
          this.events.push(['tshot', s, k, ts.type, Math.round(e.x)]);
          if (ts.splash) {
            for (const f of foe) if (f.hp > 0 && Math.abs(f.x - e.x) <= ts.splash + f.st.w) this.damageUnit(f, f === e ? ts.dmg : ts.dmg * 0.6, s);
          } else this.damageUnit(e, ts.dmg, s);
        }
      }

      // special impacts
      if (this.impacts.length) {
        const rest = [];
        for (const im of this.impacts) {
          if (im.at > this.tick) { rest.push(im); continue; }
          this.events.push(['boom', im.side, im.age, Math.round(im.x)]);
          for (const u of units) {
            if (u.side !== im.side && u.hp > 0 && Math.abs(u.x - im.x) <= im.radius + u.st.w) this.damageUnit(u, im.dmg, im.side);
          }
        }
        this.impacts = rest;
      }
      if (this.effects.length) this.effects = this.effects.filter(e => (this.tick - e.start) * DT < e.dur);

      // remove the dead
      if (units.some(u => u.hp <= 0)) this.units = units.filter(u => u.hp > 0);
    }

    // 0..1 per side: how far the enemy front line has pushed toward that base
    pressure() {
      let f0 = BASE_FRONT[0], f1 = BASE_FRONT[1];
      for (const u of this.units) {
        if (u.side === 0 && u.x > f0) f0 = u.x;
        if (u.side === 1 && u.x < f1) f1 = u.x;
      }
      const mid = (f0 + f1) / 2, span = BASE_FRONT[1] - BASE_FRONT[0];
      const t = Math.min(1, Math.max(0, (mid - BASE_FRONT[0]) / span));  // 0 = at base 0, 1 = at base 1
      return [1 - t, t];
    }

    drainEvents() { const e = this.events; this.events = []; return e; }

    // compact snapshot for network / rendering
    snapshot(events) {
      return {
        t: this.tick,
        p: this.players.map(p => ({
          g: Math.floor(p.gold), xp: Math.floor(p.xp), a: p.age,
          hp: Math.ceil(p.hp), mhp: p.maxHp,
          q: p.queue.slice(), qp: Math.round(p.qProg * 100) / 100,
          tu: p.turrets.map(t => (t ? t.age * 3 + t.kind : -1)),
          sl: p.slots,
          tp: p.turrets.map(t => (t ? t.paid : 0)),
          sc: Math.ceil(p.specialCd * 10) / 10, k: p.kills,
        })),
        u: this.units.map(u => [u.id, u.side, u.type, Math.round(u.x * 10) / 10, Math.max(0, Math.round((u.hp / u.st.hp) * 100)), u.state]),
        fx: this.effects.map(e => [e.side, e.age, e.start, e.dur, Math.round(e.x0), Math.round(e.x1)]),
        im: this.impacts.map(im => [im.side, im.age, Math.round(im.x), im.at]),
        e: events || [],
        o: this.over ? [this.winner, this.reason] : null,
        ot: this.overtime ? 1 : 0,
        pr: this.overtime ? this.pressure().map(v => Math.round(v * 100) / 100) : null,
      };
    }
  }

  return {
    Sim, TICK_RATE, HANDICAP, DT, WORLD_W, BASE_X, BASE_FRONT, SPAWN_X, DIR, QUEUE_MAX,
    AGES, EVOLVE_XP, BASE_HP, UNIT_STATS, SPECIAL_NAMES, SPECIAL_CD, TURRET_NAMES, FURY_START, SLOTS, SLOT_COST,
    unitStats, turretStats, slotCost, evolveCost, killGold, killXp, passiveGold,
  };
});
