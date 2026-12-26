'use strict';
// Builds match setups from the starter generator, for simulation and tests.
const { generateSquad } = require('../shared/starter');
const { stream } = require('../engine/rng');
const { pickLineup } = require('../engine/lineup');

function team(label, { boost = 0, divisionTier = 5, morale = 50 } = {}) {
  const r = stream('squad', label, 0);
  const players = generateSquad((n) => Math.floor(r() * n)).map((p, i) => ({
    ...p, id: `${label}-${i}`, morale, ovr: p.ovr + boost,
    attributes: Object.fromEntries(Object.entries(p.attributes).map(([k, v]) => [k, v + boost])),
  }));
  return { divisionTier, ...pickLineup(players) };
}

const setup = (i, opts = {}) => ({
  matchId: `m${i}`, seed: `seed-${i}`, competition: opts.competition ?? 'LEAGUE', knockout: opts.knockout ?? false,
  home: team(`h${i}`, opts.home), away: team(`a${i}`, opts.away),
});

module.exports = { team, setup };
