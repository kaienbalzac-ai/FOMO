'use strict';
// Invented club names for bots. "(Bot)" tells managers nobody runs the club. Migration 036 holds the same lists.
const HEAD = ['Amber', 'Birch', 'Cedar', 'Dawn', 'Elder', 'Falcon', 'Glen', 'Harbour', 'Iron', 'Juniper', 'Knoll', 'Lake',
  'Maple', 'Nettle', 'Oak', 'Pine', 'Quarry', 'River', 'Saffron', 'Thorn', 'Upper', 'Vale', 'Willow', 'Yarrow'];
const TAIL = ['bridge', 'brook', 'cliff', 'crest', 'dale', 'field', 'ford', 'gate', 'haven', 'mere', 'moor', 'mouth',
  'port', 'ridge', 'shore', 'side', 'stead', 'stone', 'ton', 'wick'];
const LAST = ['FC', 'United', 'City', 'Town', 'Rovers', 'Athletic', 'Wanderers', 'Albion'];

function botClubName(rng) {
  const pick = (list) => list[rng(list.length)];
  return `${pick(HEAD)}${pick(TAIL)} ${pick(LAST)} (Bot)`;
}

module.exports = { botClubName, HEAD, TAIL, LAST };
