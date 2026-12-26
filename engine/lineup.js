'use strict';
// Highest-rated eligible players in a 4-3-3. Also the over-cap bot lineup.
const SHAPE = [
  ['GK', 5, 34], ['FB', 25, 10], ['CB', 20, 25], ['CB', 20, 43], ['FB', 25, 58],
  ['DM', 38, 34], ['CM', 48, 20], ['CM', 48, 48], ['W', 68, 10], ['ST', 74, 34], ['W', 68, 58],
];
const BENCH_SIZE = 9;

function pickLineup(players) {
  const pool = [...players].filter((p) => !p.unavailable)
    .sort((a, b) => b.ovr - a.ovr || String(a.id).localeCompare(String(b.id)));
  const take = (test) => { const i = pool.findIndex(test); return i < 0 ? null : pool.splice(i, 1)[0]; };
  const starters = SHAPE.map(([pos]) => take((p) => p.position === pos));
  starters.forEach((p, i) => {
    if (!p) starters[i] = take((q) => (q.position === 'GK') === (SHAPE[i][0] === 'GK')) ?? take(() => true);
  });
  if (starters.some((p) => !p)) throw new Error('not enough eligible players');
  const spareKeeper = take((p) => p.position === 'GK');
  const bench = [spareKeeper, ...pool].filter(Boolean).slice(0, BENCH_SIZE);
  return { starters, bench };
}

module.exports = { pickLineup, SHAPE };
