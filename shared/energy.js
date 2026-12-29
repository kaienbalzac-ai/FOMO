'use strict';
// Energy between matches. A full match costs about 25; each day gives back half of what is missing.
const { config } = require('./rules');

const RULES = config.energy;
const clamp = (v) => Math.min(100, Math.max(0, Math.round(v * 10) / 10));

// Low stamina costs more; the Fitness talent costs less
function afterMatch(energy, minutes, stamina, talentPct = 0) {
  const cost = RULES.fullMatchCost * Math.min(minutes, 120) / 90 * (1.5 - stamina / 100) * (1 - talentPct / 100);
  return clamp(energy - cost);
}
const afterDays = (energy, days) => clamp(100 - (100 - energy) * RULES.missingAfterOneDay ** days);

module.exports = { RULES, afterMatch, afterDays };
