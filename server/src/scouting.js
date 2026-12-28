'use strict';
const crypto = require('node:crypto');
const { transaction, HttpError } = require('./db');

async function completeDueJobs(db, userId, now) {
  const { rows } = await db.query(
    `SELECT j.id FROM scouting_jobs j
       JOIN staff s ON s.id=j.scout_id
       JOIN clubs c ON c.id=s.club_id
      WHERE c.user_id=$1 AND j.status='IN_PROGRESS' AND j.finishes_at <= $2
      FOR UPDATE OF j`, [userId, now.toISOString()]);
  for (const job of rows) {
    await db.query(
      `UPDATE scouting_jobs SET status='COMPLETED', completed_at=$2
        WHERE id=$1 AND status='IN_PROGRESS' AND finishes_at <= $2`,
      [job.id, now.toISOString()]);
  }
}

async function startScoutJob(pool, userId, playerId, now) {
  if (typeof playerId !== 'string' || !/^[0-9a-f-]{36}$/i.test(playerId)) throw new HttpError(400, 'BAD_PLAYER_ID');
  return transaction(pool, async (db) => {
    const scout = (await db.query(
      `SELECT s.id FROM staff s JOIN clubs c ON c.id=s.club_id
        WHERE c.user_id=$1 AND s.role='SCOUT' FOR UPDATE OF s`, [userId])).rows[0];
    if (!scout) throw new HttpError(409, 'NO_SCOUT');
    await completeDueJobs(db, userId, now);
    const target = (await db.query(
      `SELECT p.id FROM players p JOIN clubs c ON c.id=p.club_id
        WHERE p.id=$1 AND c.user_id IS DISTINCT FROM $2`, [playerId, userId])).rows[0];
    if (!target) throw new HttpError(404, 'PLAYER_NOT_FOUND');
    const active = await db.query(
      "SELECT id FROM scouting_jobs WHERE scout_id=$1 AND status='IN_PROGRESS' FOR UPDATE", [scout.id]);
    if (active.rows.length) throw new HttpError(409, 'SCOUT_BUSY');
    const durationMs = 60 * 60 * 1000 + crypto.randomInt(3 * 60 * 60 * 1000 + 1);
    const finishesAt = new Date(now.getTime() + durationMs);
    const { rows } = await db.query(
      `INSERT INTO scouting_jobs(scout_id, player_id, started_at, finishes_at)
       VALUES ($1,$2,$3,$4)
       RETURNING id, player_id, started_at, finishes_at, status`,
      [scout.id, target.id, now.toISOString(), finishesAt.toISOString()]);
    return rows[0];
  });
}

async function report(pool, userId, reportId, now) {
  await transaction(pool, (db) => completeDueJobs(db, userId, now));
  const { rows } = await pool.query(
    `SELECT j.id, j.player_id, j.started_at, j.finishes_at, j.status, j.completed_at,
            p.name, p.position, p.ovr, p.potential, p.attributes
       FROM scouting_jobs j JOIN staff s ON s.id=j.scout_id
       JOIN clubs c ON c.id=s.club_id JOIN players p ON p.id=j.player_id
      WHERE j.id=$1 AND c.user_id=$2`, [reportId, userId]);
  const found = rows[0];
  if (!found) throw new HttpError(404, 'REPORT_NOT_FOUND');
  const { name, position, ovr, potential, attributes, ...job } = found;
  return {
    ...job,
    ...(job.status === 'COMPLETED' && { player: { id: job.player_id, name, position, ovr, potential, attributes } }),
  };
}

async function reports(pool, userId, now) {
  await transaction(pool, (db) => completeDueJobs(db, userId, now));
  const { rows } = await pool.query(
    `SELECT j.id, j.player_id, p.name AS player_name, j.started_at, j.finishes_at, j.status, j.completed_at
       FROM scouting_jobs j JOIN staff s ON s.id=j.scout_id
       JOIN clubs c ON c.id=s.club_id JOIN players p ON p.id=j.player_id
      WHERE c.user_id=$1 ORDER BY j.started_at DESC LIMIT 50`, [userId]);
  return { reports: rows };
}

async function missionCount(pool, userId, now) {
  await transaction(pool, (db) => completeDueJobs(db, userId, now));
  const { rows } = await pool.query(
    `SELECT count(*)::int AS completed FROM scouting_jobs j
       JOIN staff s ON s.id=j.scout_id JOIN clubs c ON c.id=s.club_id
      WHERE c.user_id=$1 AND j.status='COMPLETED'`, [userId]);
  return rows[0].completed;
}

module.exports = { startScoutJob, report, reports, missionCount, completeDueJobs };
