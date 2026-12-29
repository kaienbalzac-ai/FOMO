'use strict';
// Prices and squad roles on the market. The server decides; nothing here is hidden information.
const { config } = require('./rules');
const { familiarity } = require('./tactics');

const RULES = config.market;

// Best rating the club already has for each position, counting players who can cover it
function bestByPosition(squad) {
  const best = {};
  for (const position of RULES.positions) {
    const able = squad.filter((p) => (p.position === 'GK') === (position === 'GK'));
    best[position] = Math.max(0, ...able.map((p) => Number(p.ovr) * (1 - familiarity(p.position, position).penaltyPercent / 100)));
  }
  return best;
}

// What this player would be at your club
function squadRole(player, best) {
  const gap = Number(player.ovr) - best[player.position];
  return gap >= RULES.starGap ? 'STAR' : gap >= RULES.importantGap ? 'IMPORTANT' : 'SQUAD';
}

const lower = (value, pct, floor) => Math.max(Math.min(value, floor), Math.round(value * (100 - pct) / 100));

function deal({ wageCr, feeCr }, talents, agent) {
  const feePct = talents.TRANSFER_FEE + (agent ? RULES.agentDiscountPct : 0);
  return {
    fullWageCr: wageCr, minimumWageCr: lower(wageCr, talents.WAGE_BILL, 100),
    fullFeeCr: feeCr, askingFeeCr: feeCr ? lower(feeCr, feePct, 1000) : 0,
  };
}

// Compares the real price with what a player of this ability normally costs
function fairValue({ ovr, wageCr, feeCr }, transfer) {
  const fair = transfer ? Math.max(1000, Number(ovr) * 1000) : Math.max(100, Number(ovr) * 10);
  const ratio = (transfer ? feeCr : wageCr) / fair;
  return { fairCr: fair, stamp: ratio <= RULES.goodValue ? 'GOOD' : ratio <= RULES.fairValue ? 'FAIR' : 'HIGH' };
}

module.exports = { RULES, bestByPosition, squadRole, deal, fairValue };
