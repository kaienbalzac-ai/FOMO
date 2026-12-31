'use strict';
// The engine must punish reckless shapes and tired or unhappy teams, and give a well-set underdog a chance.
// Seeds are fixed, so these numbers never change unless the engine or its settings do.
const test = require('node:test');
const assert = require('node:assert');
const { play } = require('../scripts/balance');
const { afterMatch, afterDays } = require('../shared/energy');

const N = 120;
const points = (r) => r.win * 3 + r.draw;
const LOW_BLOCK = { shape: '5-4-1', style: 'LOW_BLOCK' };

test('balance: leaving two defenders back is punished on the counter-attack', () => {
  // Worth about a quarter of a point a match (1.16 against 1.42 over 1,500 matches), so a small sample can miss it
  const many = 600, reckless = play({ shape: '2-2-6', strategy: 'ATTACKING' }, { shape: '4-4-2', style: 'FLUID_COUNTER_ATTACK' }, many);
  const sensible = play({}, { shape: '4-4-2', style: 'FLUID_COUNTER_ATTACK' }, many);
  assert.ok(points(reckless) < points(sensible) - 0.1, `${points(reckless)} v ${points(sensible)}`);
  assert.ok(reckless.conceded > sensible.conceded);
});

test('balance: tired legs and low morale cost results', () => {
  assert.ok(points(play({ energy: 10 }, {}, N)) < points(play({}, {}, N)) - 0.1);
  // Morale is worth about a fifth of a point a match, too little to see in a hundred matches
  const many = 1000, happy = points(play({}, {}, many)), sad = points(play({ morale: 10 }, {}, many));
  assert.ok(sad < happy - 0.1, `${sad} v ${happy}`);
});

test('balance: a low block helps an underdog', () => {
  const many = 300, plan = play({ ovr: 65, ...LOW_BLOCK }, { ovr: 75 }, many), none = play({ ovr: 65 }, { ovr: 75 }, many);
  assert.ok(points(plan) > points(none), `${points(plan)} v ${points(none)}`);
  assert.ok(plan.win < 0.35 && plan.loss > 0.4, 'the stronger team is still the favourite');
});

test('energy: a match costs more with low stamina, and daily matches settle instead of collapsing', () => {
  assert.ok(afterMatch(100, 90, 30) < afterMatch(100, 90, 80));
  assert.strictEqual(afterMatch(100, 90, 50), 75);
  assert.ok(afterMatch(100, 90, 50, 20) > afterMatch(100, 90, 50));
  let energy = 100;
  for (let day = 0; day < 40; day++) energy = afterDays(afterMatch(energy, 90, 50), 1);
  assert.ok(energy > 70 && energy < 80, String(energy));
  assert.strictEqual(afterDays(20, 10), 99.9);
});
