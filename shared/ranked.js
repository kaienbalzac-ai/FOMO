'use strict';
// The ranked ladder: which tier some points are, and what a result is worth. Pure sums, used by the server and the app.
const config = require('../config/balance.json');

const RULES = config.ranked;
const TIERS = RULES.tiers;
const clamp = (v, [a, b]) => Math.min(b, Math.max(a, v));
const ROMAN = ['', 'I', 'II', 'III'];

// { id, name, step, label, index, from, to } where `to` is the first point of the next step (null at the very top)
function tierOf(rp) {
  const index = TIERS.findLastIndex((t) => rp >= t.from), t = TIERS[index], next = TIERS[index + 1]?.from ?? null;
  if (!t.steps) return { id: t.id, name: t.name, step: null, label: t.name, index, from: t.from, to: next };
  const size = (next - t.from) / t.steps, done = Math.min(t.steps - 1, Math.floor((rp - t.from) / size)), step = ROMAN[t.steps - done];
  return { id: t.id, name: t.name, step, label: `${t.name} ${step}`, index, from: Math.ceil(t.from + done * size), to: Math.ceil(t.from + (done + 1) * size) };
}
const nextLabel = (rp) => { const { to } = tierOf(rp); return to === null ? null : tierOf(to).label; };

const expected = (mine, theirs) => 1 / (1 + 10 ** ((theirs - mine) / 400));

// What the points change by. `result` is 1 for a win, 0.5 for a draw, 0 for a defeat.
function pointsFor(mine, theirs, result) {
  const k = RULES.k.findLast(([from]) => mine >= from)[1], change = Math.round(k * (result - expected(mine, theirs)));
  let delta;
  if (result === 1) delta = clamp(change, RULES.win);
  else if (result === 0) delta = clamp(change, RULES.loss);
  else if (mine <= theirs) delta = clamp(RULES.draw[0] + change, RULES.draw);
  else delta = mine - theirs > RULES.drawFarAbove ? 0 : 2;
  return Math.max(-mine, delta) + 0; // never -0
}

// A bot is only there so nobody waits for ever: small wins, real losses, and nothing at all above Semi-Pro
function pointsForBot(mine, result) {
  const { cap, win, loss } = RULES.bot;
  if (mine >= cap || result === 0.5) return 0;
  return result === 1 ? Math.min(win, cap - mine) : Math.max(-mine, loss) + 0;
}

// How far away an opponent may be, the longer you wait
const rangeAt = (seconds) => RULES.search.findLast(([from]) => seconds >= from)[1];

// A new season starts lower than the last one ended, but not from nothing
const carried = (rp) => (rp > RULES.keep.base ? Math.round(RULES.keep.base + (rp - RULES.keep.base) * RULES.keep.share) : Math.round(rp * RULES.keep.share));

module.exports = { RULES, TIERS, tierOf, nextLabel, expected, pointsFor, pointsForBot, rangeAt, carried };
