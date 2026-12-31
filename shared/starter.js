'use strict';
// Starter squad and staff generator. rng(n) returns an integer from 0 to n-1.
const crypto = require('node:crypto');
const { config } = require('./rules');
const { nameFrom } = require('./names');
const { traitsForPlayer } = require('./playerTraits');

const OUTFIELD = ['aerial', 'crossing', 'dribbling', 'passing', 'shooting', 'tackling', 'technique', 'aggression',
  'creativity', 'decisions', 'leadership', 'movement', 'positioning', 'teamwork', 'pace', 'stamina', 'strength'];
const KEEPER = ['agility', 'handling', 'kicking', 'reflexes', 'throwing',
  'decisions', 'leadership', 'positioning', 'teamwork', 'strength'];
const HIDDEN = ['consistency', 'important_matches', 'injury_proneness', 'dirtiness', 'versatility'];

// [strong, weak] attribute lists, equal length so the average stays equal to OVR
const PROFILE = {
  GK: [['handling', 'reflexes'], ['kicking', 'leadership']],
  CB: [['tackling', 'aerial', 'strength'], ['shooting', 'crossing', 'dribbling']],
  FB: [['pace', 'crossing', 'tackling'], ['aerial', 'shooting', 'leadership']],
  DM: [['tackling', 'positioning', 'stamina'], ['crossing', 'shooting', 'dribbling']],
  CM: [['passing', 'stamina', 'decisions'], ['aerial', 'crossing', 'aggression']],
  AM: [['creativity', 'passing', 'technique'], ['tackling', 'aerial', 'strength']],
  W: [['pace', 'dribbling', 'crossing'], ['tackling', 'aerial', 'strength']],
  ST: [['shooting', 'movement', 'pace'], ['tackling', 'crossing', 'passing']],
};

// Invented names only
const FIRST = ['Aren', 'Bexo', 'Cato', 'Daren', 'Eziq', 'Falo', 'Gavi', 'Hedo', 'Ilan', 'Jorin', 'Kael', 'Luko',
  'Mavi', 'Nilo', 'Orin', 'Pax', 'Rafe', 'Sefa', 'Tavo', 'Ulan', 'Veko', 'Wim', 'Yaro', 'Zek'];
const HEAD = ['Ash', 'Bran', 'Cor', 'Dray', 'Fen', 'Gal', 'Hol', 'Kest', 'Lorn', 'Mar', 'Nov', 'Orv', 'Pell',
  'Quor', 'Rud', 'Sol', 'Tam', 'Vant', 'Wes', 'Zor'];
const TAIL = ['aby', 'edo', 'enik', 'ford', 'ix', 'mont', 'ovan', 'quist', 'ran', 'sella', 'vik', 'wyn'];

const AVATAR_PARTS = { background: 8, head: 10, expression: 10, hair: 20, beard: 8, collar: 12 };

const pick = (rng, list) => list[rng(list.length)];
const between = (rng, min, max) => min + rng(max - min + 1);

function makeName(rng, used) {
  let name;
  do name = `${pick(rng, FIRST)} ${pick(rng, HEAD)}${pick(rng, TAIL)}`; while (used.has(name));
  used.add(name);
  return name;
}

function makeAttributes(rng, position, ovr) {
  const keys = position === 'GK' ? KEEPER : OUTFIELD;
  const attrs = Object.fromEntries(keys.map((k) => [k, ovr]));
  const [strong, weak] = PROFILE[position];
  strong.forEach((k) => { attrs[k] += 8; });
  weak.forEach((k) => { attrs[k] -= 8; });
  // Noise in +/- pairs keeps the total unchanged
  const order = [...keys];
  for (let i = order.length - 1; i > 0; i--) { const j = rng(i + 1); [order[i], order[j]] = [order[j], order[i]]; }
  for (let i = 0; i + 1 < order.length; i += 2) {
    const n = between(rng, -4, 4);
    attrs[order[i]] += n;
    attrs[order[i + 1]] -= n;
  }
  return attrs;
}

function makePlayer(rng, position, ovr, name) {
  const footSeed = [...name].reduce((sum, character) => sum + character.charCodeAt(0), 0);
  const data = generatePlayerData(position, ovr, rng);
  return {
    name, position, isGoalkeeper: position === 'GK', ovr, potential: data.potential,
    preferredFoot: footSeed % 2 === 0 ? 'LEFT' : 'RIGHT',
    preferredFootRating: footSeed % 5 + 1,
    attributes: data.attributes,
    traits: traitsForPlayer(position, data.attributes),
    hidden: data.hidden,
    avatar: Object.fromEntries(Object.entries(AVATAR_PARTS).map(([k, n]) => [k, rng(n)])),
  };
}

function generateSquad(rng = (n) => crypto.randomInt(n)) {
  const { composition, ovrRange } = config.newClub;
  const used = new Set();
  return Object.entries(composition).flatMap(([position, count]) => Array.from({ length: count }, () => {
    const ovr = between(rng, ovrRange[0], ovrRange[1]);
    return makePlayer(rng, position, ovr, makeName(rng, used));
  }));
}

// A teenager with little ability today and a lot of room to grow
function generateYouth(position, rng = (n) => crypto.randomInt(n), country = null) {
  const { age, ovr, growth, maxPotential, countries } = config.youth;
  const now = between(rng, ovr[0], ovr[1]);
  const countryCode = country ?? pick(rng, countries); // changes his name and flag, never his numbers
  return {
    ...makePlayer(rng, position, now, nameFrom(countryCode, rng)),
    potential: Math.min(maxPotential, now + between(rng, growth[0], growth[1])),
    age: between(rng, age[0], age[1]), countryCode,
  };
}

// A player for the special auctions: a teenager who can become a star, or a star with a few seasons left
function generateSpecial(kind, position, rng = (n) => crypto.randomInt(n)) {
  const { ovr, potential, age } = config.auctions.special[kind], now = between(rng, ovr[0], ovr[1]), countryCode = pick(rng, config.youth.countries);
  return {
    ...makePlayer(rng, position, now, nameFrom(countryCode, rng)),
    potential: potential ? between(rng, potential[0], potential[1]) : now, age: between(rng, age[0], age[1]), countryCode,
  };
}

function generatePlayerData(position, ovr, rng = (n) => crypto.randomInt(n)) {
  if (!PROFILE[position] || !Number.isInteger(ovr) || ovr < 1 || ovr > 99) {
    throw new RangeError('Invalid generated player');
  }
  const attributes = makeAttributes(rng, position, ovr);
  const hidden = Object.fromEntries(HIDDEN.map((key) => [key, between(rng, 20, 80)]));
  const potentialRange = Math.min(20, 99 - ovr);
  const potential = ovr + (hidden.versatility % (potentialRange + 1));
  return { attributes, hidden, potential };
}

function generateStaff(rng = (n) => crypto.randomInt(n)) {
  const [min, max] = config.newClub.staffSalaryCr;
  const used = new Set();
  return config.newClub.staffRoles.map((role) => (
    { role, tier: 1, name: makeName(rng, used), salaryCr: min + rng((max - min) / 1000 + 1) * 1000 }));
}

module.exports = { generateSpecial, generateSquad, generateYouth, generateStaff, generatePlayerData };
