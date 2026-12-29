'use strict';
// The looks a stadium can have. The colours are in app/src/ground.js.
const SKINS = [
  { id: 'MIDNIGHT', name: 'Midnight' }, { id: 'ROYAL', name: 'Royal Gold' }, { id: 'OCEAN', name: 'Deep Ocean' },
  { id: 'INFERNO', name: 'Inferno' }, { id: 'AURORA', name: 'Aurora' }, { id: 'SAKURA', name: 'Sakura' },
];
module.exports = { SKINS, isSkin: (id) => SKINS.some((s) => s.id === id) };
