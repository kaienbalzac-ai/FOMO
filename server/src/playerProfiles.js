'use strict';
const { HttpError } = require('./db');

const PLAYER_FIELDS = `p.id, p.name, p.position, p.ovr, NULL::int AS potential, p.attributes, c.name AS club_name,
  (c.user_id=$1 OR EXISTS (
    SELECT 1 FROM scouting_jobs j JOIN staff s ON s.id=j.scout_id
      WHERE j.player_id=p.id AND s.club_id IN (SELECT id FROM clubs WHERE user_id=$1)
        AND (j.status='COMPLETED' OR j.finishes_at <= $2)
  )) AS fully_scouted`;

function forViewer(row) {
  const { fully_scouted: fullyScouted, ...player } = row;
  return fullyScouted ? { ...player, fullyScouted: true } : {
    ...player, ovr: null, potential: null, attributes: null, fullyScouted: false,
  };
}

async function listPlayers(db, userId, now) {
  const { rows } = await db.query(
    `SELECT ${PLAYER_FIELDS}
       FROM players p JOIN clubs c ON c.id=p.club_id
      WHERE c.user_id IS DISTINCT FROM $1
      ORDER BY p.name, p.id LIMIT 100`, [userId, now.toISOString()]);
  return { players: rows.map(forViewer) };
}

async function playerProfile(db, userId, playerId, now) {
  const { rows } = await db.query(
    `SELECT ${PLAYER_FIELDS} FROM players p JOIN clubs c ON c.id=p.club_id WHERE p.id=$3`,
    [userId, now.toISOString(), playerId]);
  if (!rows.length) throw new HttpError(404, 'PLAYER_NOT_FOUND');
  return forViewer(rows[0]);
}

module.exports = { listPlayers, playerProfile };
