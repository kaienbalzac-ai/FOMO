'use strict';
// The club's name in the world, and the money and fans it brings.
const { config } = require('../../shared/rules');
const R = require('../../shared/reputation');
const { HttpError } = require('./db');

const SIDES = ['NORTH', 'SOUTH', 'EAST', 'WEST'];
const tierOf = (division) => config.pyramid.divisions.find((d) => d.id === division).tier;
const capacityAt = (level) => config.stadium.levels.find((l) => l.level === level).capacity;

async function loadStanding(db, clubId) {
  const [club] = (await db.query('SELECT id, user_id, fans, current_division, prestige FROM clubs WHERE id=$1', [clubId])).rows;
  if (!club) throw new HttpError(404, 'CLUB_NOT_FOUND');
  const stands = club.user_id ? (await db.query('SELECT side, level, capacity FROM stadium_stands WHERE user_id=$1', [club.user_id])).rows : [];
  const level = Object.fromEntries(SIDES.map((side) => [side, Number(stands.find((s) => s.side === side)?.level ?? 1)])); // bots have the starter stadium
  const input = { levels: Object.values(level), tier: tierOf(club.current_division), prestige: Number(club.prestige) };
  return { ...club, fans: Number(club.fans), level, input, capacity: stands.reduce((n, s) => n + Number(s.capacity), 0) || capacityAt(1), reputation: R.reputationOf(input), parts: R.parts(input) };
}

// People in the stadium and what they pay. Without a match it is the plain estimate.
function gateOf(standing, fixtureId = null) {
  const fill = R.fillFor(standing.reputation, standing.input.levels);
  const real = fixtureId === null ? fill : Math.min(1, R.around(fill, R.RULES.gateSpread, fixtureId, 'gate'));
  const attendance = Math.round(standing.capacity * real);
  return { fill: real, attendance, cr: attendance * config.pyramid.divisions.find((d) => d.id === standing.current_division).ticketCr };
}
const jerseysOf = (standing, fixtureId, attendance) => Math.round(R.around(R.jerseyCr(standing.fans, attendance), R.RULES.jerseySpread, fixtureId, standing.id, 'jersey'));

const activeSponsors = async (db, userId) => (userId ? (await db.query('SELECT slot, sponsor_id FROM sponsorship_contracts WHERE user_id=$1 ORDER BY slot', [userId])).rows
  .map((c) => R.SPONSORS.find((s) => s.id === c.sponsor_id)).filter(Boolean) : []);
const perk = (standing, side, effect) => standing.level[side] * config.stadium.standPerksPercentPerLevel[side][effect];

async function addPrestige(db, clubId, points) {
  await db.query('UPDATE clubs SET prestige=LEAST($3::numeric, GREATEST(0, prestige + $2::numeric)) WHERE id=$1', [clubId, points, R.RULES.resultPoints]);
}

async function reputationView(db, userId) {
  const [mine] = (await db.query('SELECT id FROM clubs WHERE user_id=$1', [userId])).rows;
  if (!mine) throw new HttpError(404, 'CLUB_NOT_FOUND');
  const s = await loadStanding(db, mine.id), gate = gateOf(s), sponsors = await activeSponsors(db, userId);
  const range = (value, spread) => [Math.round(value * (1 - spread) / 100) * 100, Math.round(value * (1 + spread) / 100) * 100];
  const ticketCr = gate.cr / Math.max(1, gate.attendance);
  // The same club with every stand at each level, at today's reputation apart from what the stands add
  const levels = config.stadium.levels.map((l) => {
    const input = { ...s.input, levels: [l.level, l.level, l.level, l.level] }, reputation = R.reputationOf(input), fill = R.fillFor(reputation, input.levels);
    const attendance = Math.round(l.capacity * fill);
    return { level: l.level, name: l.name, capacity: l.capacity, reputation, fillPct: Math.round(fill * 100), ticketsCr: range(attendance * ticketCr, R.RULES.gateSpread), jerseysCr: range(R.jerseyCr(s.fans, attendance), R.RULES.jerseySpread) };
  });
  const { ranks } = R.RULES, next = ranks.find(([from]) => from > s.reputation);
  return {
    reputation: s.reputation, rank: R.rankOf(s.reputation), next: next ? { at: next[0], name: next[1] } : null, parts: s.parts,
    most: { stadium: R.RULES.stadiumPoints, division: R.RULES.divisionPoints, results: R.RULES.resultPoints },
    fans: s.fans, fansPerWin: R.fansGained(s.reputation, 'win', perk(s, 'SOUTH', 'FAN_GAIN')), capacity: s.capacity, fillPct: Math.round(gate.fill * 100),
    homeMatch: { ticketsCr: range(gate.cr, R.RULES.gateSpread), jerseysCr: range(R.jerseyCr(s.fans, gate.attendance), R.RULES.jerseySpread) },
    awayMatch: { jerseysCr: range(R.jerseyCr(s.fans, 0), R.RULES.jerseySpread) },
    sponsorsCr: Math.round(sponsors.reduce((t, x) => t + x.matchCr, 0) * (1 + perk(s, 'WEST', 'SPONSOR') / 100)),
    slots: { open: R.slotsFor(s.reputation), used: sponsors.length, nextAt: R.SLOTS.find((from) => from > s.reputation) ?? null }, levels,
  };
}

module.exports = { loadStanding, gateOf, jerseysOf, activeSponsors, perk, addPrestige, reputationView };
