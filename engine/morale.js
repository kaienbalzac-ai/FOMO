'use strict';
const { config } = require('../shared/rules');
const M = config.morale;
const clamp = (v) => Math.min(M.max, Math.max(M.min, Math.round(v * 10) / 10));

// 0.95 .. 1.05 multiplier on attributes
const moraleModifier = (morale) => 1 + (morale - M.neutral) * M.attributeModifierPercentPerPoint / 100;

// outcome: win | draw | loss | leftOutOfMatchdaySquad
function applyResult(morale, outcome, { northLevel = 0, lossMoraleReductionPct = 0 } = {}) {
  let change = M.change[outcome];
  if (change > 0) change *= 1 + northLevel * config.stadium.standPerksPercentPerLevel.NORTH.MORALE / 100;
  else change *= 1 - lossMoraleReductionPct / 100;
  return clamp(morale + change);
}

const dailyDrift = (morale) => clamp(morale + (M.neutral - morale) * M.dailyPullToNeutral);

module.exports = { moraleModifier, applyResult, dailyDrift };
