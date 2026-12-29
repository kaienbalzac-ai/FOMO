'use strict';
// Player wages: each day adds one day of the current wages, and every Monday (UTC) the club pays.
// A club that cannot pay everything pays what it has; the rest waits, and the players are unhappy.
const { config, utcDate } = require('../../shared/rules');
const { transaction } = require('./db');
const { creditClub } = require('./progression');
const { post } = require('./inbox');

const DAY = 86400000;
const day = (text) => Date.parse(`${text}T00:00:00Z`) / DAY;
const weekOf = (n) => Math.floor((n + 3) / 7); // day 0 was a Thursday; weeks change on Monday
const nextPayday = (now) => new Date(((weekOf(Math.floor(now / DAY)) + 1) * 7 - 3) * DAY);

function payClub(pool, clubId, today, now) {
  return transaction(pool, async (db) => {
    // Users before clubs, the order matches and claims use
    await db.query('SELECT id FROM users WHERE id=(SELECT user_id FROM clubs WHERE id=$1) FOR UPDATE', [clubId]);
    const club = (await db.query(
      `SELECT user_id, club_balance_cash, wages_owed_cr, wages_date::text AS since, (managed_since_utc AT TIME ZONE 'UTC')::date::text AS joined
         FROM clubs WHERE id=$1 FOR UPDATE`, [clubId])).rows[0];
    if (!club?.user_id || (club.since && club.since >= today)) return 0;
    // A new manager, or a club from before wages were charged, starts counting today
    const from = !club.since || (club.joined && club.joined > club.since) ? today : club.since;
    const fresh = from !== club.since;
    const { total } = (await db.query('SELECT COALESCE(sum(wage_cr),0) AS total FROM players WHERE club_id=$1', [clubId])).rows[0];
    const owed = (fresh ? 0 : Number(club.wages_owed_cr)) + (day(today) - day(from)) * Number(total);
    const payday = weekOf(day(today)) > weekOf(day(from));
    const paid = payday ? Math.min(owed, Number(club.club_balance_cash)) : 0;
    await db.query('UPDATE clubs SET wages_owed_cr=$2, wages_date=$3 WHERE id=$1', [clubId, owed - paid, today]);
    if (paid) await creditClub(db, club.user_id, -paid, 'PLAYER_WAGES');
    if (payday && owed > paid) {
      await db.query('UPDATE players SET morale=GREATEST(0, morale - $2) WHERE club_id=$1', [clubId, config.wages.unpaidMoraleLoss]);
      await post(db, club.user_id, 'WAGES_LATE', `wages:${today}`, { paidCr: paid, owedCr: owed - paid }, now);
    }
    return paid;
  });
}

// Safe to run as often as you like; after a pause it catches up in one payment
async function payWages(pool, now) {
  const today = utcDate(now);
  const { rows } = await pool.query('SELECT id FROM clubs WHERE user_id IS NOT NULL AND (wages_date IS NULL OR wages_date < $1::date) ORDER BY id', [today]);
  let total = 0;
  for (const { id } of rows) total += await payClub(pool, id, today, now);
  return total;
}

module.exports = { payWages, nextPayday };
