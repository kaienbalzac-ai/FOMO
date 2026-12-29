'use strict';
const { config } = require('../../shared/rules');

// What a club's unlocked talents add up to, as positive numbers: { TRANSFER_FEE: 3, ... }
async function talentTotals(db, clubId) {
  const { rows } = await db.query(
    'SELECT t.node_id FROM talent_unlocks t JOIN clubs c ON c.user_id=t.user_id WHERE c.id=$1', [clubId]);
  const nodes = new Set(rows.map((row) => Number(row.node_id)));
  const totals = {};
  for (const e of config.talents.effects) {
    totals[e.effect] = (totals[e.effect] ?? 0) + Math.abs(e.perNode) * e.nodes.filter((n) => nodes.has(n)).length;
  }
  return {
    ...totals,
    seesFairValue: nodes.has(config.contracts.fairValue.talentNode),
    extraHints: config.preparation.hintTalentNodes.filter((n) => nodes.has(n)).length,
  };
}

module.exports = { talentTotals };
