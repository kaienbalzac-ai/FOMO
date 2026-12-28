'use strict';

const traits = [
  {
    id: 'CUTS_INSIDE', name: 'Cuts Inside', description: 'Carries infield from wide areas.',
    positions: ['W', 'AM'], attributes: ['dribbling', 'technique'], styles: ['TIKI_TAKA', 'DIRECT_COUNTER_ATTACK'],
  },
  {
    id: 'TRIES_KILLER_BALLS', name: 'Tries Killer Balls', description: 'Looks for ambitious passes in behind.',
    positions: ['CM', 'AM', 'W'], attributes: ['creativity', 'passing'], styles: ['TIKI_TAKA', 'DIRECT_COUNTER_ATTACK'],
  },
  {
    id: 'BEATS_OFFSIDE_TRAP', name: 'Beats Offside Trap', description: 'Times runs beyond the defensive line.',
    positions: ['W', 'ST'], attributes: ['movement', 'decisions'], styles: ['GEGENPRESS', 'DIRECT_COUNTER_ATTACK'],
  },
  {
    id: 'DICTATES_TEMPO', name: 'Dictates Tempo', description: 'Keeps possession moving at a measured pace.',
    positions: ['DM', 'CM'], attributes: ['decisions', 'passing'], styles: ['TIKI_TAKA', 'LOW_BLOCK'],
  },
  {
    id: 'STAYS_BACK', name: 'Stays Back', description: 'Prioritizes defensive cover over forward runs.',
    positions: ['CB', 'FB', 'DM', 'CM'], attributes: ['positioning', 'tackling'], styles: ['LOW_BLOCK', 'WING_PLAY'],
  },
];

const byId = new Map(traits.map((trait) => [trait.id, trait]));

function traitsForPlayer(position, attributes = {}) {
  return traits
    .filter((trait) => trait.positions.includes(position))
    .map((trait) => ({
      trait,
      rating: trait.attributes.reduce((sum, key) => sum + Number(attributes[key] ?? 0), 0) / trait.attributes.length,
    }))
    .filter(({ rating }) => rating >= 60)
    .sort((a, b) => b.rating - a.rating || a.trait.id.localeCompare(b.trait.id))
    .slice(0, 2)
    .map(({ trait }) => trait.id);
}

function traitDetails(ids = []) {
  return ids.map((id) => byId.get(id)).filter(Boolean);
}

module.exports = { traits, traitDetails, traitsForPlayer };
