'use strict';
// All functions run inside the caller's transaction.
const { addXp } = require('../../shared/rules');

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

module.exports = { lockUser, creditClub, awardXp, talentPoints };
