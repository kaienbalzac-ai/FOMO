'use strict';
// The looks a stadium can have, and their price in diamonds. The colours are in app/src/ground.js.
const SKINS = [
  { id: 'MIDNIGHT', name: 'Midnight', diamonds: 0 }, { id: 'OCEAN', name: 'Deep Ocean', diamonds: 60 }, { id: 'SAKURA', name: 'Sakura', diamonds: 60 },
  { id: 'INFERNO', name: 'Inferno', diamonds: 90 }, { id: 'AURORA', name: 'Aurora', diamonds: 90 }, { id: 'ROYAL', name: 'Royal Gold', diamonds: 150 },
];
module.exports = { SKINS, isSkin: (id) => SKINS.some((s) => s.id === id) };
