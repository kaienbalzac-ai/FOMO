'use strict';
// Usage: node scripts/simulate.js [matches] [homeBoost]
const { createMatch } = require('../engine');
const { setup } = require('./fixtures');

const n = Number(process.argv[2] || 200), boost = Number(process.argv[3] || 0);
const sum = {}, add = (k, v) => { sum[k] = (sum[k] || 0) + v; };
let maxSeconds = 0, minSeconds = 1e9;
const start = process.hrtime.bigint();
for (let i = 0; i < n; i++) {
  const r = createMatch(setup(i, { home: { boost } })).run();
  maxSeconds = Math.max(maxSeconds, r.seconds);
  minSeconds = Math.min(minSeconds, r.seconds);
  const { home, away } = r.score;
  add(home > away ? 'homeWin' : home < away ? 'awayWin' : 'draw', 1);
  add('goals', home + away);
  add('reviews', r.reviews);
  for (const s of Object.values(r.stats)) for (const [k, v] of Object.entries(s)) if (k !== 'possessionTicks') add(k, v);
  add('varOffsideGoals', r.events.filter((e) => e.type === 'GOAL_DISALLOWED').length);
  add('penalties', r.events.filter((e) => e.type === 'PENALTY_AWARDED').length);
}
const per = Object.fromEntries(Object.entries(sum).map(([k, v]) => [k, +(v / n).toFixed(3)]));
console.log({ matches: n, ...per, minSeconds, maxSeconds, msPerMatch: Number(process.hrtime.bigint() - start) / 1e6 / n });
