'use strict';
// The number a player usually wears in each position. The best player there gets the first choice.
const USUAL = {
  GK: [1, 13, 23], CB: [4, 5, 15], FB: [2, 3, 12], DM: [6, 16], CM: [8, 14, 18], AM: [10, 20], W: [7, 11, 17], ST: [9, 19, 21],
};

// Numbers for the players without one: { id: number }. `players`: { id, position, ovr, starter, number }
function giveNumbers(players) {
  const taken = new Set(players.map((p) => p.number).filter(Boolean)), given = {};
  const waiting = players.filter((p) => !p.number)
    .sort((a, b) => (b.starter ?? 0) - (a.starter ?? 0) || b.ovr - a.ovr || String(a.id).localeCompare(String(b.id)));
  const next = (list) => list.find((n) => !taken.has(n));
  const rest = Array.from({ length: 99 }, (_, i) => i + 1);
  // Everyone who can have a usual number gets it first, so nobody loses the 9 to a spare goalkeeper
  for (const usual of [true, false]) for (const p of waiting) {
    if (given[p.id]) continue;
    const number = next(usual ? USUAL[p.position] ?? [] : [...rest.slice(21), ...rest]);
    if (!number) continue;
    given[p.id] = number;
    taken.add(number);
  }
  return given;
}

module.exports = { giveNumbers };
