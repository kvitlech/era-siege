/* Era Siege — AI opponent. Reads snapshots (same format clients receive)
 * and returns a list of inputs, so it can run in the browser, on the server,
 * or inside a headless test client. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./sim.js'));
  else root.EraAI = factory(root.EraSim);
})(typeof self !== 'undefined' ? self : this, function (S) {
  'use strict';

  const PROFILES = {
    easy:   { every: 30, evolveDelay: 400, turrets: 1, specialMin: 1, specialChance: 0.25, spendChance: 0.55, heavyBias: 0.10, upgrade: false, defend: false },
    normal: { every: 16, evolveDelay: 60,  turrets: 2, specialMin: 4, specialChance: 1.0,  spendChance: 0.9,  heavyBias: 0.22, upgrade: true,  defend: true },
    hard:   { every: 8,  evolveDelay: 0,   turrets: 4, specialMin: 5, specialChance: 1.0,  spendChance: 1.0,  heavyBias: 0.3,  upgrade: true,  defend: true },
  };
  const PATTERN = [0, 1, 0, 1, 0, 1, 2];

  class Bot {
    constructor(side, difficulty, seed) {
      this.side = side;
      this.diff = PROFILES[difficulty] ? difficulty : 'normal';
      this.cfg = PROFILES[this.diff];
      this.nextThink = 10 + (side * 3);
      this.evolveReadyAt = -1;
      this.pi = 0;
      let s = (seed || 12345) >>> 0;
      this.rand = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 10000) / 10000; };
    }

    // snap: compact snapshot; returns array of inputs
    think(snap) {
      if (!snap || snap.o) return [];
      if (snap.t < this.nextThink) return [];
      const c = this.cfg, R = this.rand;
      this.nextThink = snap.t + c.every + Math.floor(R() * c.every * 0.5);
      const me = snap.p[this.side], foe = snap.p[1 - this.side];
      const out = [];
      const side = this.side, dir = S.DIR[side];
      const myBase = S.BASE_FRONT[side];

      // threat assessment
      let threat = 0, enemyNear = 0, enemyCount = 0, myCount = 0;
      for (const u of snap.u) {
        const st = S.UNIT_STATS[u[2]];
        if (u[1] === side) { myCount++; continue; }
        enemyCount++;
        const d = Math.abs(u[3] - myBase);
        if (d < 700) { enemyNear++; threat += st.cost * (u[4] / 100); }
      }
      let gold = me.g;

      // evolve
      const ec = S.evolveCost(me.a);
      if (ec !== null && me.xp >= ec) {
        if (this.evolveReadyAt < 0) this.evolveReadyAt = snap.t;
        if (snap.t - this.evolveReadyAt >= c.evolveDelay) { out.push({ t: 'evolve' }); this.evolveReadyAt = -1; return out; }
      }

      // special ability
      if (me.sc <= 0 && (this.diff === 'easy' ? enemyNear : enemyCount) >= c.specialMin && R() < c.specialChance) out.push({ t: 'special' });

      // turrets: unlock spots, buy one of the three types, replace outdated ones
      const reserve = S.unitStats(me.a, 0).cost * 3;
      const owned = me.tu.filter(t => t >= 0).length;
      const pressured = enemyNear > 0 && threat > S.unitStats(me.a, 0).cost * 4;
      if ((pressured || owned === 0) && myCount >= 2) {
        const empty = me.tu.findIndex((t, i) => i < me.sl && t < 0);
        const want = Math.min(c.turrets, S.SLOTS);
        // preferred type: heavy when rich, long when comfortable, light otherwise
        const pick = () => {
          for (const k of this.diff === 'easy' ? [0] : [2, 1, 0]) {
            const ts = S.turretStats(me.a, k);
            if (gold >= ts.cost + reserve * (k === 0 ? 1 : 2)) return k;
          }
          return -1;
        };
        if (empty >= 0 && owned < want && R() < 0.7) {
          const k = pick();
          if (k >= 0) { out.push({ t: 'turret', slot: empty, a: 'buy', k }); gold -= S.turretStats(me.a, k).cost; }
        } else if (empty < 0 && me.sl < want && gold >= S.slotCost(me.sl) + reserve * 2) {
          out.push({ t: 'slot' }); gold -= S.slotCost(me.sl);
        } else if (c.upgrade) {
          // sell a turret from an older age and buy a current one in its place
          for (let i = 0; i < me.sl; i++) {
            const tt = me.tu[i];
            if (tt < 0 || Math.floor(tt / 3) >= me.a) continue;
            const kind = tt % 3, ts = S.turretStats(me.a, kind);
            const refund = Math.floor(me.tp[i] * 0.5);
            if (gold + refund >= ts.cost + reserve) {
              out.push({ t: 'turret', slot: i, a: 'sell' }, { t: 'turret', slot: i, a: 'buy', k: kind });
              gold += refund - ts.cost;
            }
            break;
          }
        }
      }

      // units
      if (R() < c.spendChance) {
        let qlen = me.q.length;
        const danger = c.defend && threat > 0 && enemyNear > myCount;
        let guard = 0;
        while (qlen < S.QUEUE_MAX && guard++ < 5) {
          let k = PATTERN[this.pi % PATTERN.length];
          const heavy = S.unitStats(me.a, 2).cost;
          if (danger) k = R() < 0.6 ? 0 : 1;
          else if (gold > heavy * 1.5 && R() < c.heavyBias) k = 2;
          else if (this.diff !== 'easy' && gold > heavy * 4) k = R() < 0.65 ? 2 : 1;
          const st = S.unitStats(me.a, k);
          if (gold < st.cost) {
            const cheap = S.unitStats(me.a, 0);
            if (gold >= cheap.cost && (danger || qlen === 0)) k = 0; else break;
          }
          const st2 = S.unitStats(me.a, k);
          out.push({ t: 'spawn', k }); gold -= st2.cost; qlen++;
          if (!danger) this.pi++;
          if (this.diff === 'easy' && qlen >= 2) break;
        }
      }
      return out;
    }
  }

  return { Bot, PROFILES };
});
