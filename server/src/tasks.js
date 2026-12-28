'use strict';
const { transaction, HttpError } = require('./db');
const { missionCount: scoutingCount } = require('./scouting');

const ENERGY_COST = 20;
const TASKS = {
  TRAIN: { durationMs: 60 * 60 * 1000 },
  REST: { durationMs: 30 * 60 * 1000 },
};

async function completeDueTasks(db, userId, now) {
  const { rows } = await db.query(
    `SELECT t.id, t.player_id, t.task_type, t.attribute
       FROM player_tasks t
       JOIN players p ON p.id=t.player_id
       JOIN clubs c ON c.id=p.club_id
      WHERE c.user_id=$1 AND t.status='IN_PROGRESS' AND t.finishes_at <= $2
      FOR UPDATE OF t, p`, [userId, now.toISOString()]);
  for (const task of rows) {
    const updated = await db.query(
      `UPDATE player_tasks SET status='COMPLETED', completed_at=$2
        WHERE id=$1 AND status='IN_PROGRESS' AND finishes_at <= $2 RETURNING id`,
      [task.id, now.toISOString()]);
    if (!updated.rows.length) continue;
    if (task.task_type === 'TRAIN') {
      await db.query(
        `UPDATE players SET attributes=jsonb_set(attributes, ARRAY[$2],
           to_jsonb(LEAST(99, (attributes->>$2)::int + 1)), TRUE)
          WHERE id=$1`, [task.player_id, task.attribute]);
    } else {
      await db.query('UPDATE players SET energy=LEAST(100, energy + 35) WHERE id=$1', [task.player_id]);
    }
  }
}

async function startTask(pool, userId, playerId, taskType, attribute, now) {
  if (!Object.hasOwn(TASKS, taskType) || (taskType === 'TRAIN' &&
      (typeof attribute !== 'string' || !/^[a-z_]{1,32}$/.test(attribute)))) {
    throw new HttpError(400, 'BAD_TASK');
  }
  return transaction(pool, async (db) => {
    let player = (await db.query(
      `SELECT p.id, p.energy, p.attributes
         FROM players p JOIN clubs c ON c.id=p.club_id
        WHERE p.id=$1 AND c.user_id=$2 FOR UPDATE OF p`, [playerId, userId])).rows[0];
    if (!player) throw new HttpError(404, 'PLAYER_NOT_FOUND');
    await completeDueTasks(db, userId, now);
    player = (await db.query('SELECT energy, attributes FROM players WHERE id=$1', [playerId])).rows[0];
    if (taskType === 'TRAIN' && !Object.hasOwn(player.attributes, attribute)) {
      throw new HttpError(400, 'BAD_ATTRIBUTE');
    }
    if (taskType === 'TRAIN' && player.energy < ENERGY_COST) throw new HttpError(422, 'ENERGY_TOO_LOW');
    const active = await db.query(
      "SELECT id FROM player_tasks WHERE player_id=$1 AND status='IN_PROGRESS' FOR UPDATE", [playerId]);
    if (active.rows.length) throw new HttpError(409, 'PLAYER_BUSY');
    if (taskType === 'TRAIN') {
      await db.query('UPDATE players SET energy=energy-$2 WHERE id=$1', [playerId, ENERGY_COST]);
    }
    const finishesAt = new Date(now.getTime() + TASKS[taskType].durationMs);
    const { rows } = await db.query(
      `INSERT INTO player_tasks(player_id, task_type, attribute, started_at, finishes_at)
       VALUES ($1,$2,$3,$4,$5)
       RETURNING id, player_id, task_type, attribute, started_at, finishes_at, status`,
      [playerId, taskType, taskType === 'TRAIN' ? attribute : null, now.toISOString(), finishesAt.toISOString()]);
    return rows[0];
  });
}

async function getTasks(pool, userId, now) {
  await settleTasks(pool, userId, now);
  const { rows } = await pool.query(
    `SELECT t.id, t.player_id, p.name AS player_name, t.task_type, t.attribute,
            t.started_at, t.finishes_at, t.status, t.completed_at
       FROM player_tasks t JOIN players p ON p.id=t.player_id JOIN clubs c ON c.id=p.club_id
      WHERE c.user_id=$1 ORDER BY t.started_at DESC LIMIT 50`, [userId]);
  return { tasks: rows };
}

async function missionProgress(pool, userId, now) {
  await settleTasks(pool, userId, now);
  const { rows } = await pool.query(
    `SELECT count(*)::int AS completed FROM player_tasks t
       JOIN players p ON p.id=t.player_id JOIN clubs c ON c.id=p.club_id
      WHERE c.user_id=$1 AND t.task_type='TRAIN' AND t.status='COMPLETED'`, [userId]);
  return {
    training: { completed: rows[0].completed },
    scouting: { completed: await scoutingCount(pool, userId, now) },
  };
}

const settleTasks = (pool, userId, now) => transaction(pool, (db) => completeDueTasks(db, userId, now));

module.exports = { startTask, getTasks, missionProgress, completeDueTasks, settleTasks };
