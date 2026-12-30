'use strict';
// Client-based progression mutations run inside the caller's transaction.
const { addXp, config, utcDate } = require('../../shared/rules');
const { transaction, HttpError } = require('./db');

async function lockUser(db, userId) {
  const { rows } = await db.query(
    `SELECT level, current_xp, streak_count, last_streak_date::text AS last_date,
            freezes_earned, freezes_bought, streak_used_bought_freeze, discord_id
       FROM users WHERE id = $1 FOR UPDATE`, [userId]);
  return rows[0];
}

async function creditClub(db, userId, cr, reason, fans = 0) {
  if (cr === 0 && fans === 0) return;
  const { rows } = await db.query(
    `UPDATE clubs SET club_balance_cash = club_balance_cash + $2, fans = fans + $3
      WHERE user_id = $1 RETURNING id, club_balance_cash`, [userId, cr, fans]);
  if (cr !== 0) {
    await db.query('INSERT INTO cr_ledger(club_id, amount, balance_after, reason) VALUES ($1,$2,$3,$4)',
      [rows[0].id, cr, rows[0].club_balance_cash, reason]);
  }
}

async function awardXp(db, userId, amount, source) {
  const u = await lockUser(db, userId);
  const next = addXp({ level: u.level, currentXp: u.current_xp }, amount);
  await db.query('UPDATE users SET level = $2, current_xp = $3 WHERE id = $1',
    [userId, next.level, next.currentXp]);
  if (amount > 0) {
    await db.query('INSERT INTO xp_ledger(user_id, amount, source) VALUES ($1,$2,$3)', [userId, amount, source]);
  }
  await creditClub(db, userId, next.overflowCr, 'XP_OVERFLOW');
  return next;
}

// One point per level (level 1 starts with 1), minus unlocked nodes.
async function talentPoints(db, userId) {
  const { rows } = await db.query(
    `SELECT level - (SELECT count(*)::int FROM talent_unlocks WHERE user_id = $1) AS points
       FROM users WHERE id = $1`, [userId]);
  return rows[0].points;
}

function nextTalentReset(now) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)).toISOString();
}

// Accounts given test powers (scripts/power.sh) do not wait for builders or scouts
const noWaiting = async (db, userId) => (await db.query("SELECT 1 FROM admin_audit_log WHERE admin_user_id=$1 AND target_user_id=$1 AND action_type='TEST_POWERS' LIMIT 1", [userId])).rows.length > 0;

async function squadCapacity(db, userId) {
  const { rows } = await db.query(
    `SELECT c.squad_slots_max, t.node_id
       FROM clubs c
       LEFT JOIN talent_unlocks t ON t.user_id=c.user_id
      WHERE c.user_id=$1`,
    [userId]);
  if (!rows.length) throw new HttpError(404, 'CLUB_NOT_FOUND');
  const effect = config.talents.effects.find((item) => item.effect === 'SQUAD_SLOT');
  const unlocked = new Set(rows.filter((row) => row.node_id !== null).map((row) => Number(row.node_id)));
  const bonusNodes = effect.nodes.filter((nodeId) => unlocked.has(nodeId)).length;
  return Math.min(35, Number(rows[0].squad_slots_max) + bonusNodes * effect.perNode);
}

async function talentStatus(db, userId, now) {
  const user = (await db.query(
    `SELECT level, talent_resets_left, talent_resets_date::text AS resets_date
       FROM users WHERE id=$1`, [userId])).rows[0];
  if (!user) throw new HttpError(404, 'USER_NOT_FOUND');
  const unlockedNodeIds = (await db.query(
    'SELECT node_id FROM talent_unlocks WHERE user_id=$1 ORDER BY node_id', [userId])).rows.map((row) => row.node_id);
  const resetsToday = user.resets_date === utcDate(now);
  return {
    tree: config.talents,
    level: user.level,
    unlockedNodeIds,
    talentPoints: user.level - unlockedNodeIds.length,
    resetInfo: {
      remaining: resetsToday ? user.talent_resets_left : config.talents.resetsPerUtcDay,
      perDay: config.talents.resetsPerUtcDay,
      refundRatio: config.talents.refundRatio,
      nextResetUtc: nextTalentReset(now),
    },
  };
}

function branchRoot(nodeId) {
  return [...config.talents.roots].reverse().find((root) => nodeId >= root);
}

async function unlockTalent(pool, userId, nodeId, now) {
  if (!Number.isInteger(nodeId) || nodeId < 1 || nodeId > config.talents.count) {
    throw new HttpError(400, 'BAD_TALENT_NODE');
  }
  return transaction(pool, async (db) => {
    const user = (await db.query('SELECT level FROM users WHERE id=$1 FOR UPDATE', [userId])).rows[0];
    if (!user) throw new HttpError(404, 'USER_NOT_FOUND');
    if (user.level < config.talents.minPlayerLevel) throw new HttpError(409, 'TALENT_LEVEL_REQUIRED');

    const unlocked = new Set((await db.query(
      'SELECT node_id FROM talent_unlocks WHERE user_id=$1', [userId])).rows.map((row) => row.node_id));
    if (unlocked.has(nodeId)) throw new HttpError(409, 'TALENT_ALREADY_UNLOCKED');
    if (user.level - unlocked.size < 1) throw new HttpError(409, 'NO_TALENT_POINTS');

    const root = branchRoot(nodeId);
    const prerequisite = nodeId === root ? null : nodeId - 1;
    if (prerequisite !== null && !unlocked.has(prerequisite)) {
      throw new HttpError(409, 'TALENT_PREREQUISITE_REQUIRED');
    }

    await db.query('INSERT INTO talent_unlocks(user_id, node_id) VALUES ($1,$2)', [userId, nodeId]);
    return talentStatus(db, userId, now);
  });
}

async function resetTalents(pool, userId, now) {
  return transaction(pool, async (db) => {
    const user = (await db.query(
      `SELECT level, talent_resets_left, talent_resets_date::text AS resets_date
         FROM users WHERE id=$1 FOR UPDATE`, [userId])).rows[0];
    if (!user) throw new HttpError(404, 'USER_NOT_FOUND');

    const { rows } = await db.query('SELECT count(*)::int AS count FROM talent_unlocks WHERE user_id=$1', [userId]);
    if (rows[0].count === 0) throw new HttpError(409, 'NO_TALENTS_TO_RESET');

    const today = utcDate(now);
    const remaining = user.resets_date === today ? user.talent_resets_left : config.talents.resetsPerUtcDay;
    if (remaining <= 0) throw new HttpError(409, 'NO_TALENT_RESETS');

    await db.query('DELETE FROM talent_unlocks WHERE user_id=$1', [userId]);
    await db.query(
      'UPDATE users SET talent_resets_left=$2, talent_resets_date=$3 WHERE id=$1',
      [userId, remaining - 1, today]);
    return talentStatus(db, userId, now);
  });
}

module.exports = {
  noWaiting, lockUser, creditClub, awardXp, talentPoints, squadCapacity, talentStatus, unlockTalent, resetTalents,
};
