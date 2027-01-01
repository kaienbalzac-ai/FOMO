'use strict';
const { RULES, afterMatch } = require('../../shared/energy');
const { talentTotals } = require('./talents');

// Gives back what the days since the last update are worth. Safe to run as often as you like.
function recoverEnergy(db, date, clubIds = null) {
  return db.query(
    `UPDATE players SET energy=LEAST(100, round(100 - (100 - energy) * power($2::numeric * (1 - (COALESCE((attributes->>'stamina')::numeric, 50) - 50) * $4::numeric), $1::date - COALESCE(energy_date, $1::date)), 1)), energy_date=$1::date
      WHERE energy < 100 AND (energy_date IS NULL OR energy_date < $1::date) AND ($3::uuid[] IS NULL OR club_id=ANY($3::uuid[]))`,
    [date, RULES.missingAfterOneDay, clubIds, RULES.fitness]);
}

async function spendEnergy(db, clubs, result, date) {
  const talents = {};
  for (const [side, clubId] of Object.entries(clubs)) talents[side] = (await talentTotals(db, clubId)).STAMINA;
  const minutes = new Map(result.dataHub.players.filter((p) => p.minutesPlayed > 0).map((p) => [p.playerId, p]));
  const { rows } = await db.query('SELECT id, ovr, energy, attributes FROM players WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE', [[...minutes.keys()]]);
  if (!rows.length) return;
  await db.query(
    `UPDATE players p SET energy=r.energy, energy_date=$2::date
       FROM jsonb_to_recordset($1::jsonb) AS r(id uuid, energy numeric) WHERE p.id=r.id`,
    [JSON.stringify(rows.map((p) => {
      const played = minutes.get(p.id);
      return { id: p.id, energy: afterMatch(Number(p.energy), played.minutesPlayed, Number(p.attributes.stamina ?? p.ovr), talents[played.side]) };
    })), date]);
}

module.exports = { recoverEnergy, spendEnergy };
