'use strict';
// The weather of a match is known before it, so both managers can plan for it. It is the same for both teams.
const WEATHER = {
  CLEAR: { name: 'Clear', icon: '☀', text: 'Good weather for football.', passing: 0, saving: 0, fatigue: 1, touch: 0, spill: 0, air: 0 },
  NIGHT: { name: 'Clear night', icon: '☾', text: 'A cool night under the lights.', passing: 0, saving: 0, fatigue: 0.96, touch: 0, spill: 0, air: 0 },
  RAIN: { name: 'Rain', icon: '☂', text: 'A wet, fast ball: passes go astray more often and shots are harder to hold. The pitch gets muddier as the match goes on.', passing: -0.02, saving: -0.02, fatigue: 1.04, touch: 0.02, spill: 0.07, air: 0 },
  HOT: { name: 'Hot', icon: '♨', text: 'Players tire faster. Save energy and use your bench.', passing: 0, saving: 0, fatigue: 1.18, touch: 0, spill: 0, air: 0 },
  WIND: { name: 'Windy', icon: '≋', text: 'Long balls and crosses drift. Keep it short and on the ground.', passing: 0, saving: 0, fatigue: 1, touch: 0.005, spill: 0.02, air: -0.06 },
};
const ORDER = ['CLEAR', 'NIGHT', 'CLEAR', 'RAIN', 'NIGHT', 'HOT', 'WIND', 'NIGHT', 'RAIN', 'CLEAR'];

function weatherOf(fixtureId) {
  let h = Number(fixtureId) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b); h = Math.imul(h ^ (h >>> 16), 0x45d9f3b); h = (h ^ (h >>> 16)) >>> 0;
  return ORDER[h % ORDER.length];
}

module.exports = { WEATHER, weatherOf };
