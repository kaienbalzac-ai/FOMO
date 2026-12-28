'use strict';
const { generateSquad, generateStaff } = require('../../shared/starter');

// Used for new human clubs and for bot clubs. Runs inside the caller's transaction.
async function seedClub(db, clubId) {
  for (const p of generateSquad()) {
    const { rows } = await db.query(
      `INSERT INTO players(club_id, name, position, is_goalkeeper, ovr, potential, attributes, avatar)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
      [clubId, p.name, p.position, p.isGoalkeeper, p.ovr, p.potential,
        JSON.stringify(p.attributes), JSON.stringify(p.avatar)]);
    await db.query(
      `INSERT INTO player_hidden(player_id, consistency, important_matches, injury_proneness, dirtiness, versatility)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [rows[0].id, p.hidden.consistency, p.hidden.important_matches, p.hidden.injury_proneness, p.hidden.dirtiness, p.hidden.versatility]);
  }
  for (const s of generateStaff()) {
    await db.query('INSERT INTO staff(club_id, role, tier, name, salary_cr) VALUES ($1,$2,$3,$4,$5)',
      [clubId, s.role, s.tier, s.name, s.salaryCr]);
  }
}

// Never joins player_hidden
async function getSquad(db, userId) {
  const players = await db.query(
    `SELECT p.id, p.name, p.position, p.ovr, p.attributes, p.avatar
       FROM players p JOIN clubs c ON c.id = p.club_id WHERE c.user_id = $1 ORDER BY p.ovr DESC, p.name`, [userId]);
  const staff = await db.query(
    `SELECT s.role, s.tier, s.name, s.salary_cr FROM staff s JOIN clubs c ON c.id = s.club_id
      WHERE c.user_id = $1 ORDER BY s.role`, [userId]);
  return { players: players.rows, staff: staff.rows.map((s) => ({ ...s, salary_cr: Number(s.salary_cr) })) };
}

module.exports = { seedClub, getSquad };
