'use strict';
// How well known a club is, from 0 to 100, and what that brings: fuller stands, more fans, more sponsors.
const { sponsors: SPONSORS, slotsAtReputation: SLOTS } = require('../config/sponsors.json');
const config = require('../config/balance.json');

const RULES = config.reputation;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const mean = (levels) => levels.reduce((t, n) => t + Number(n), 0) / levels.length;

// Three parts: the stadium, the division, and what the club has won (its prestige)
function parts({ levels, tier, prestige }) {
  return {
    stadium: Math.round((mean(levels) - 1) / 4 * RULES.stadiumPoints),
    division: Math.round((5 - tier) / 4 * RULES.divisionPoints),
    results: Math.round(clamp(Number(prestige), 0, RULES.resultPoints)),
  };
}
const reputationOf = (club) => { const p = parts(club); return clamp(p.stadium + p.division + p.results, 0, 100); };
const rankOf = (reputation) => [...RULES.ranks].reverse().find(([from]) => reputation >= from)[1];

// A big stadium needs a big name: a famous club fills it, an unknown one plays to empty seats
function neededFor(level) {
  const low = Math.floor(level), f = level - low, at = (n) => RULES.fillsStadium[clamp(n, 1, 5) - 1];
  return at(low) + (at(low + 1) - at(low)) * f;
}
function fillFor(reputation, levels) {
  const needed = neededFor(mean(levels));
  if (reputation < needed) return Math.max(RULES.emptiest, RULES.goodFill * reputation / needed);
  return Math.min(1, RULES.goodFill + (1 - RULES.goodFill) * (reputation - needed) / RULES.fullAfter);
}

// An estimate that moves a little from match to match, but is the same whenever it is worked out for that match
function around(value, spread, ...key) {
  let h = 2166136261;
  for (const c of key.join(':')) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12;
  return value * (1 + ((h >>> 0) / 4294967295 * 2 - 1) * spread);
}

const jerseyCr = (fans, attendance) => fans * RULES.jerseyPerFanCr + attendance * RULES.jerseyPerVisitorCr;
const fansGained = (reputation, outcome, percent = 0, derby = false) => Math.round((RULES.fansBase + reputation * RULES.fansPerPoint)
  * RULES.fansByOutcome[outcome] * (1 + percent / 100) * (derby ? RULES.derbyFans : 1));

const slotsFor = (reputation) => SLOTS.filter((from) => reputation >= from).length;

module.exports = { RULES, SPONSORS, SLOTS, parts, reputationOf, rankOf, fillFor, around, jerseyCr, fansGained, slotsFor };
