'use strict';
const crypto = require('node:crypto');
const { nameFrom } = require('../../shared/names');
const { NATIONS } = require('../../shared/nations');
const { talentTotals } = require('./talents');
const { recoverEnergy } = require('./energy');
const { transaction, HttpError } = require('./db');
const { taskImpact, durations } = require('../../shared/playerTasks');
const { generateSquad, generateStaff } = require('../../shared/starter');
const { config, daysBetween, utcDate } = require('../../shared/rules');
const { quoteRenewal } = require('../../shared/contracts');
const { creditClub } = require('./progression');
const { clubForUser, budgetStatus } = require('./recruitment');
const { dailyDrift } = require('../../engine/morale');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Used for new human clubs and for bot clubs. Runs inside the caller's transaction.
async function seedClub(db, clubId) {
  const { rows: [club] } = await db.query('SELECT user_id FROM clubs WHERE id=$1', [clubId]);
  for (const p of generateSquad()) {
    const { rows } = await db.query(
      `INSERT INTO players(club_id, name, position, is_goalkeeper, ovr, attributes, avatar, preferred_foot, traits,
                           preferred_foot_rating, potential, country_code)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
      [clubId, p.name, p.position, p.isGoalkeeper, p.ovr, JSON.stringify(p.attributes), JSON.stringify(p.avatar),
        p.preferredFoot, JSON.stringify(p.traits), p.preferredFootRating, p.potential,
        club?.user_id ? 'GB' : NATIONS[crypto.randomInt(NATIONS.length)].code]); // bots field players from all over the world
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

// The first squad and staff of a new manager come from his country. Only names and flags change, so every
// country starts exactly as strong as any other.
async function settleIn(db, clubId, countryCode) {
  const rng = (n) => crypto.randomInt(n), used = new Set();
  for (const table of ['players', 'staff']) {
    for (const { id } of (await db.query(`SELECT id FROM ${table} WHERE club_id=$1 ORDER BY id`, [clubId])).rows) {
      if (table === 'players') await db.query('UPDATE players SET name=$2, country_code=$3 WHERE id=$1', [id, nameFrom(countryCode, rng, used), countryCode]);
      else await db.query('UPDATE staff SET name=$2 WHERE id=$1', [id, nameFrom(countryCode, rng, used)]);
    }
  }
}

function currentMorale(value, from, date) {
  let morale = Number(value);
  for (let days = from ? daysBetween(from, date) : 0; days > 0; days -= 1) morale = dailyDrift(morale);
  return Math.round(morale * 10) / 10;
}

async function completeReadyTasks(db, clubId, now) {
  await recoverEnergy(db, utcDate(now), [clubId]);
  const { rows: tasks } = await db.query(
    `SELECT id, task_type, duration_hours
       FROM squad_tasks
      WHERE club_id=$1 AND completed_at_utc IS NULL AND finishes_at_utc <= $2
      ORDER BY finishes_at_utc, id FOR UPDATE`,
    [clubId, now]);
  for (const task of tasks) {
    const players = await db.query(
      `SELECT p.id, p.ovr, p.potential, p.attributes, p.experience, p.morale,
              p.morale_date::text AS morale_date, p.energy
         FROM squad_task_players tp JOIN players p ON p.id=tp.player_id
        WHERE tp.task_id=$1 ORDER BY p.id FOR UPDATE OF p`, [task.id]);
    const impact = taskImpact(task.task_type, Number(task.duration_hours));
    for (const player of players.rows) {
      const nextExperience = Number(player.experience) + impact.experience;
      const abilityGain = Math.min(impact.ability, Math.max(0, Number(player.potential) - Number(player.ovr)));
      const attributes = { ...player.attributes };
      if (task.task_type === 'TRAINING' && abilityGain > 0) {
        for (const [key, value] of Object.entries(attributes)) {
          attributes[key] = Math.min(100, Number(value) + abilityGain);
        }
      }
      const morale = currentMorale(player.morale, player.morale_date, utcDate(now));
      await db.query(
        `UPDATE players
            SET experience=$2, ovr=LEAST(potential, ovr+$3), attributes=$4,
                morale=LEAST(100,GREATEST(0,$5::numeric+$6::numeric)), morale_date=$7,
                energy=LEAST(100,GREATEST(0,energy+$8::numeric)), energy_date=$7
          WHERE id=$1`,
        [player.id, nextExperience, abilityGain, JSON.stringify(attributes), morale, impact.morale,
          utcDate(now), impact.condition]);
    }
    await db.query(
      'UPDATE squad_tasks SET completed_at_utc=$2 WHERE id=$1 AND completed_at_utc IS NULL',
      [task.id, now]);
  }
}

async function completeTasks(pool, userId, now) {
  return transaction(pool, async (db) => {
    const club = (await db.query('SELECT id FROM clubs WHERE user_id=$1 FOR UPDATE', [userId])).rows[0];
    if (club) await completeReadyTasks(db, club.id, now);
  });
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
    await completeReadyTasks(db, club.id, now);
    const selected = (await db.query(
      `SELECT id, ovr, potential, attributes, experience, morale, morale_date::text AS morale_date, energy
         FROM players WHERE club_id=$1 AND id=ANY($2::uuid[]) FOR UPDATE`,
      [club.id, playerIds])).rows;
    if (selected.length !== playerIds.length) throw new HttpError(404, 'SQUAD_PLAYER_NOT_FOUND');

    const active = await db.query(
      `SELECT tp.player_id FROM squad_task_players tp JOIN squad_tasks t ON t.id=tp.task_id
        WHERE t.club_id=$1 AND t.completed_at_utc IS NULL AND tp.player_id=ANY($2::uuid[])
        LIMIT 1`,
      [club.id, playerIds]);
    if (active.rows.length) throw new HttpError(409, 'PLAYER_TASK_IN_PROGRESS');

    const impact = taskImpact(taskType, durationHours);
    if (taskType === 'TRAINING' && selected.some((player) => Number(player.energy) < -impact.condition)) {
      throw new HttpError(409, 'INSUFFICIENT_ENERGY');
    }
    const startedAt = new Date(now);
    const finishesAt = new Date(startedAt.getTime() + durationHours * 60 * 60 * 1000);
    const taskId = (await db.query(
      `INSERT INTO squad_tasks(club_id, task_type, duration_hours, started_at_utc, finishes_at_utc)
       VALUES ($1,$2,$3,$4,$5) RETURNING id`,
      [club.id, taskType, durationHours, startedAt, finishesAt])).rows[0].id;

    for (const player of selected) {
      const abilityGain = Math.min(impact.ability, Math.max(0, Number(player.potential) - Number(player.ovr)));
      await db.query('INSERT INTO squad_task_players(task_id, player_id) VALUES ($1,$2)', [taskId, player.id]);
    }
    return {
      status: 202,
      body: {
        taskId,
        taskType,
        durationHours,
        startedAt: startedAt.toISOString(),
        finishesAt: finishesAt.toISOString(),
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

const onLoan = async (db, playerId) => (await db.query('SELECT 1 FROM player_loans WHERE player_id=$1 AND ended_at_utc IS NULL', [playerId])).rows.length > 0;

async function releasePlayer(pool, userId, playerId) {
  if (!UUID.test(playerId ?? '')) throw new HttpError(400, 'BAD_SQUAD_PLAYER');
  return transaction(pool, async (db) => {
    const club = (await db.query('SELECT id FROM clubs WHERE user_id=$1 FOR UPDATE', [userId])).rows[0];
    if (!club) throw new HttpError(404, 'CLUB_NOT_FOUND');
    const player = (await db.query(
      'SELECT id, is_goalkeeper FROM players WHERE id=$1 AND club_id=$2 FOR UPDATE',
      [playerId, club.id])).rows[0];
    if (!player) throw new HttpError(404, 'SQUAD_PLAYER_NOT_FOUND');
    const activeTask = (await db.query(
      `SELECT 1 FROM squad_task_players tp JOIN squad_tasks t ON t.id=tp.task_id
        WHERE tp.player_id=$1 AND t.completed_at_utc IS NULL LIMIT 1`,
      [playerId])).rows[0];
    if (activeTask) throw new HttpError(409, 'PLAYER_TASK_IN_PROGRESS');
    if (await onLoan(db, playerId)) throw new HttpError(409, 'PLAYER_ON_LOAN');
    if ((await db.query("SELECT 1 FROM auctions WHERE player_id=$1 AND status='OPEN'", [playerId])).rows.length) throw new HttpError(409, 'PLAYER_IN_AUCTION');

    const roster = (await db.query(
      `SELECT count(*)::int AS players, count(*) FILTER (WHERE is_goalkeeper)::int AS goalkeepers
         FROM players p WHERE club_id=$1 AND NOT EXISTS (SELECT 1 FROM auctions a WHERE a.player_id=p.id AND a.status='OPEN')`,
      [club.id])).rows[0];
    if (roster.players <= 18) throw new HttpError(409, 'SQUAD_MINIMUM_PLAYERS');
    if (player.is_goalkeeper && roster.goalkeepers <= 2) throw new HttpError(409, 'SQUAD_MINIMUM_GOALKEEPERS');

    await db.query('DELETE FROM club_lineup_slots WHERE club_id=$1 AND player_id=$2', [club.id, playerId]);
    await db.query(
      'DELETE FROM club_player_partnerships WHERE club_id=$1 AND (player_a_id=$2 OR player_b_id=$2)',
      [club.id, playerId]);
    await db.query('UPDATE players SET club_id=NULL, wage_cr=0, clause_type=NULL, clause_cr=0 WHERE id=$1', [playerId]);
    await db.query(
      `INSERT INTO recruitment_market(player_id, listing_type, asking_fee_cr)
       VALUES ($1,'FREE_AGENT',0)
       ON CONFLICT (player_id) DO UPDATE SET listing_type='FREE_AGENT', asking_fee_cr=0`,
      [playerId]);
    return { status: 200, body: { playerId } };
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

// RENEWAL talents make the signing bonus cheaper
async function renewalDiscount(db, userId) {
  const club = (await db.query('SELECT id FROM clubs WHERE user_id=$1', [userId])).rows[0];
  return (await talentTotals(db, club.id)).RENEWAL;
}

async function renewContract(pool, userId, playerId, body) {
  const { years, raisePct, bonus, currentWageCr, currentMonths } = body ?? {};
  if (!UUID.test(playerId ?? '')) throw new HttpError(400, 'BAD_SQUAD_PLAYER');
  return transaction(pool, async (db) => {
    const club = await clubForUser(db, userId, true);
    const player = (await db.query(
      'SELECT id, ovr, potential, wage_cr, contract_months FROM players WHERE id=$1 AND club_id=$2 FOR UPDATE', [playerId, club.id])).rows[0];
    if (!player) throw new HttpError(404, 'SQUAD_PLAYER_NOT_FOUND');
    if (await onLoan(db, player.id)) throw new HttpError(409, 'PLAYER_ON_LOAN');
    const wageCr = Number(player.wage_cr);
    // A second tap, or a page left open, must not pay twice
    if (wageCr !== currentWageCr || player.contract_months !== currentMonths) throw new HttpError(409, 'CONTRACT_CHANGED');
    let quote;
    try {
      quote = quoteRenewal({ ovr: Number(player.ovr), potential: Number(player.potential), wageCr }, { years, raisePct, bonus }, await renewalDiscount(db, userId));
    } catch (err) {
      if (err instanceof RangeError) throw new HttpError(400, 'BAD_CONTRACT_TERMS');
      throw err;
    }
    if (quote.months < player.contract_months) throw new HttpError(409, 'CONTRACT_TOO_SHORT');
    if (!quote.accepted) throw new HttpError(409, 'CONTRACT_REFUSED');
    const budget = await budgetStatus(db, userId, club);
    if (budget.availableBalanceCr < quote.bonusCr) throw new HttpError(409, 'INSUFFICIENT_CR');
    if (budget.availableWageCr < quote.wageCr - wageCr) throw new HttpError(409, 'INSUFFICIENT_WAGE_BUDGET');
    await creditClub(db, userId, -quote.bonusCr, 'CONTRACT_BONUS');
    await db.query('UPDATE players SET wage_cr=$2, contract_months=$3 WHERE id=$1', [player.id, quote.wageCr, quote.months]);
    return { status: 200, body: { playerId: player.id, wageCr: quote.wageCr, months: quote.months, bonusCr: quote.bonusCr } };
  });
}

module.exports = { settleIn, renewContract, renewalDiscount, seedClub, getSquad, assignTask, completeTasks, releasePlayer };
