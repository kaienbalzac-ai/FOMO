'use strict';
// Day 28 streak leaderboard. Ranks the streaks as they stood when day 28 ended.
const { config, utcDate, leaderboardReward, grantEarnedFreezes } = require('../../shared/rules');
const { transaction } = require('./db');
const { creditClub } = require('./progression');

const DAY_MS = 86400000;

// A streak is alive if claimed on day 28, or on day 27 with a freeze to cover the gap.
async function standings(db, starts) {
  const day = (n) => utcDate(new Date(starts.getTime() + (n - 1) * DAY_MS));
  const last = config.calendar.season_days;
  const places = Math.max(...config.streak.leaderboard.rewards.map((r) => r.ranks[1]));
  const { rows } = await db.query(
    `SELECT s.user_id, s.streak_after AS streak, s.used_bought FROM (
        SELECT DISTINCT ON (user_id) user_id, claim_date, streak_after, used_bought, freezes_after FROM daily_claims
         WHERE claim_type='LOGIN' AND claim_date BETWEEN $1 AND $2 AND streak_after IS NOT NULL
         ORDER BY user_id, claim_date DESC) s
       JOIN users u ON u.id = s.user_id
      WHERE s.claim_date = $2 OR s.freezes_after > 0
      ORDER BY s.streak_after DESC, u.level DESC, u.current_xp DESC, u.created_at_utc, u.id
      LIMIT $3`, [day(last - 1), day(last), places]);
  return rows.map((r, i) => ({ ...r, rank: i + 1 }));
}

function payStreakLeaderboard(pool, seasonId, now) {
  return transaction(pool, async (db) => {
    const season = (await db.query('SELECT starts_utc, days, streak_paid_at_utc FROM seasons WHERE id=$1 FOR UPDATE', [seasonId])).rows[0];
    if (!season || season.streak_paid_at_utc || now - season.starts_utc < season.days * DAY_MS) return false;
    const winners = await standings(db, season.starts_utc);
    const users = new Map();
    for (const id of winners.map((w) => w.user_id).sort()) {
      users.set(id, (await db.query('SELECT freezes_earned FROM users WHERE id=$1 FOR UPDATE', [id])).rows[0]);
    }
    for (const w of winners) {
      const reward = leaderboardReward(w.rank, w.used_bought);
      const freezes = grantEarnedFreezes(users.get(w.user_id).freezes_earned, reward.freezes ?? 0);
      // A streak excluded from leaderboard CR gets none through freeze overflow either
      const cr = reward.cr + (w.used_bought ? 0 : freezes.overflowCr);
      await db.query('UPDATE users SET freezes_earned=$2 WHERE id=$1', [w.user_id, freezes.earned]);
      await creditClub(db, w.user_id, cr, 'STREAK_LEADERBOARD', reward.fans ?? 0);
      if (reward.cosmetic) {
        await db.query('INSERT INTO user_cosmetics(user_id, season_id, cosmetic) VALUES ($1,$2,$3)', [w.user_id, seasonId, reward.cosmetic]);
      }
      await db.query('INSERT INTO streak_payouts(season_id, user_id, rank, streak, cr) VALUES ($1,$2,$3,$4,$5)',
        [seasonId, w.user_id, w.rank, w.streak, cr]);
      await db.query("INSERT INTO inbox_messages(user_id, kind, payload) VALUES ($1,'STREAK_LEADERBOARD',$2)",
        [w.user_id, JSON.stringify({ rank: w.rank, streak: w.streak, cr })]);
    }
    await db.query('UPDATE seasons SET streak_paid_at_utc=$2 WHERE id=$1', [seasonId, now.toISOString()]);
    return true;
  });
}

module.exports = { payStreakLeaderboard };
