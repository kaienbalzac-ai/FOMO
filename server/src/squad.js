'use strict';
const { generateSquad, generateStaff } = require('../../shared/starter');
const { config } = require('../../shared/rules');
const { transaction, HttpError } = require('./db');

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

const SLOT_NODES = config.talents.effects.filter((e) => e.effect === 'SQUAD_SLOT').flatMap((e) => e.nodes);

async function getSquadLimit(db, userId) {
  const { rows } = await db.query(
    `SELECT count(p.id)::int AS used, c.squad_slots_max,
            (SELECT count(*)::int FROM talent_unlocks WHERE user_id=$1 AND node_id=ANY($2::int[])) AS bonus
       FROM clubs c LEFT JOIN players p ON p.club_id=c.id
      WHERE c.user_id=$1 GROUP BY c.id`, [userId, SLOT_NODES]);
  const { used, squad_slots_max: base, bonus } = rows[0];
  return { used, max: Math.min(config.squad.maxSlots, Number(base) + bonus) };
}

async function releasePlayer(pool, userId, playerId) {
  return transaction(pool, async (db) => {
    const club = (await db.query('SELECT id FROM clubs WHERE user_id=$1 FOR UPDATE', [userId])).rows[0];
    if (!club) throw new HttpError(404, 'CLUB_NOT_FOUND');
    const player = (await db.query(
      'SELECT id, is_goalkeeper FROM players WHERE id=$1 AND club_id=$2 FOR UPDATE', [playerId, club.id])).rows[0];
    if (!player) throw new HttpError(404, 'PLAYER_NOT_FOUND');
    const busy = await db.query(
      "SELECT id FROM player_tasks WHERE player_id=$1 AND status='IN_PROGRESS' FOR UPDATE", [playerId]);
    if (busy.rows.length) throw new HttpError(409, 'PLAYER_BUSY');
    const { rows } = await db.query(
      `SELECT count(*)::int AS players, count(*) FILTER (WHERE is_goalkeeper)::int AS keepers
         FROM players WHERE club_id=$1`, [club.id]);
    if (rows[0].players <= config.squad.minPlayers) throw new HttpError(409, 'MIN_SQUAD_SIZE');
    if (player.is_goalkeeper && rows[0].keepers <= config.squad.minGoalkeepers) {
      throw new HttpError(409, 'MIN_GOALKEEPERS');
    }
    await db.query('UPDATE players SET club_id=NULL WHERE id=$1', [player.id]);
    return { released: true, playerId: player.id };
  });
}

module.exports = { seedClub, getSquad, getSquadLimit, releasePlayer };
