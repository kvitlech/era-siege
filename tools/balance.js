// Runs bot-vs-bot matches at full speed and reports match length and age timings.
// Usage: node tools/balance.js [n] [diffA] [diffB]
const S = require('../public/shared/sim.js');
const { Bot } = require('../public/shared/ai.js');

const n = +process.argv[2] || 20;
const dA = process.argv[3] || 'normal', dB = process.argv[4] || dA;
const res = [];
for (let m = 0; m < n; m++) {
  const H = S.HANDICAP, hc = process.env.NOHC ? [H.normal, H.normal] : [H[dA], H[dB]];
  const sim = new S.Sim({ seed: 1000 + m, goldMult: hc.map(h => h.gold), xpMult: hc.map(h => h.xp) });
  const bots = [new Bot(0, dA, 7 + m), new Bot(1, dB, 99 + m * 3)];
  const ageAt = [[0], [0]];
  let maxUnits = 0;
  while (!sim.over && sim.tick < 30 * 60 * 20) {
    const snap = sim.snapshot();
    for (const b of bots) for (const inp of b.think(snap)) sim.applyInput(b.side, inp);
    sim.step();
    for (const e of sim.drainEvents()) if (e[0] === 'evolve') ageAt[e[1]][e[2]] = Math.round(sim.time);
    maxUnits = Math.max(maxUnits, sim.units.length);
  }
  res.push({ min: +(sim.time / 60).toFixed(1), winner: sim.winner, ages: ageAt.map(a => a.join('/')), maxUnits,
    finalAge: sim.players.map(p => p.age).join('v'), reason: sim.reason });
}
for (const r of res) console.log(JSON.stringify(r));
const mins = res.map(r => r.min).sort((a, b) => a - b);
console.log(`median ${mins[Math.floor(mins.length / 2)]} min, range ${mins[0]}–${mins[mins.length - 1]}, wins A:${res.filter(r => r.winner === 0).length} B:${res.filter(r => r.winner === 1).length}`);
