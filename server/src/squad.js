'use strict';
const { transaction, HttpError } = require('./db');
const { taskImpact, durations } = require('../../shared/playerTasks');
const { generateSquad, generateStaff } = require('../../shared/starter');
const { daysBetween, utcDate } = require('../../shared/rules');
const { dailyDrift } = require('../../engine/morale');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Used for new human clubs and for bot clubs. Runs inside the caller's transaction.
async function seedClub(db, clubId) {
  for (const p of generateSquad()) {
    const { rows } = await db.query(
      `INSERT INTO players(club_id, name, position, is_goalkeeper, ovr, attributes, avatar, preferred_foot, traits,
                           preferred_foot_rating)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
      [clubId, p.name, p.position, p.isGoalkeeper, p.ovr, JSON.stringify(p.attributes), JSON.stringify(p.avatar),
        p.preferredFoot, JSON.stringify(p.traits), p.preferredFootRating]);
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

function currentMorale(value, from, date) {
  let morale = Number(value);
  for (let days = from ? daysBetween(from, date) : 0; days > 0; days -= 1) morale = dailyDrift(morale);
  return Math.round(morale * 10) / 10;
}

async function assignTask(pool, userId, body, now = new Date()) {
  const { taskType, durationHours, playerIds } = body ?? {};
  if (!['TRAINING', 'REST'].includes(taskType) || !durations.includes(durationHours)
    || !Array.isArray(playerIds) || playerIds.length < 1 || playerIds.length > 35
    || playerIds.some((id) => typeof id !== 'string' || !UUID.test(id))
    || new Set(playerIds).size !== playerIds.length) {
    throw new HttpError(400, 'BAD_SQUAD_TASK');
  }

  return transaction(pool, async (db) => {
    const club = (await db.query('SELECT id FROM clubs WHERE user_id=$1 FOR UPDATE', [userId])).rows[0];
    if (!club) throw new HttpError(404, 'CLUB_NOT_FOUND');
    const selected = (await db.query(
      `SELECT id, ovr, potential, attributes, experience, morale, morale_date::text AS morale_date, energy
         FROM players WHERE club_id=$1 AND id=ANY($2::uuid[]) FOR UPDATE`,
      [club.id, playerIds])).rows;
    if (selected.length !== playerIds.length) throw new HttpError(404, 'SQUAD_PLAYER_NOT_FOUND');

    const impact = taskImpact(taskType, durationHours);
    const taskId = (await db.query(
      `INSERT INTO squad_tasks(club_id, task_type, duration_hours)
       VALUES ($1,$2,$3) RETURNING id`,
      [club.id, taskType, durationHours])).rows[0].id;

    for (const player of selected) {
      const nextExperience = Number(player.experience) + impact.experience;
      const abilityGain = Math.min(impact.ability, Math.max(0, Number(player.potential) - Number(player.ovr)));
      const attributes = { ...player.attributes };
      if (taskType === 'TRAINING' && abilityGain > 0) {
        for (const [key, value] of Object.entries(attributes)) {
          attributes[key] = Math.min(100, Number(value) + abilityGain);
        }
      }
      const morale = currentMorale(player.morale, player.morale_date, utcDate(now));
      await db.query(
        `UPDATE players
            SET experience=$2, ovr=LEAST(potential, ovr+$3), attributes=$4,
                morale=LEAST(100,GREATEST(0,$5::numeric+$6::numeric)), morale_date=$7,
                energy=LEAST(100,GREATEST(0,energy+$8::numeric))
          WHERE id=$1`,
        [player.id, nextExperience, abilityGain, JSON.stringify(attributes), morale, impact.morale,
          utcDate(now), impact.condition]);
      await db.query('INSERT INTO squad_task_players(task_id, player_id) VALUES ($1,$2)', [taskId, player.id]);
    }
    return {
      status: 200,
      body: {
        taskId,
        taskType,
        durationHours,
        players: selected.map((player) => ({
          id: player.id,
          experienceGained: impact.experience,
          abilityGained: Math.min(impact.ability, Math.max(0, Number(player.potential) - Number(player.ovr))),
          moraleChange: impact.morale,
          conditionChange: impact.condition,
        })),
      },
    };
  });
}

// Never joins player_hidden
async function getSquad(db, userId) {
  const players = await db.query(
    `SELECT p.id, p.name, p.position, p.ovr, p.attributes, p.avatar, p.traits
       FROM players p JOIN clubs c ON c.id = p.club_id WHERE c.user_id = $1 ORDER BY p.ovr DESC, p.name`, [userId]);
  const staff = await db.query(
    `SELECT s.role, s.tier, s.name, s.salary_cr FROM staff s JOIN clubs c ON c.id = s.club_id
      WHERE c.user_id = $1 ORDER BY s.role`, [userId]);
  return { players: players.rows, staff: staff.rows.map((s) => ({ ...s, salary_cr: Number(s.salary_cr) })) };
}

module.exports = { seedClub, getSquad, assignTask };
