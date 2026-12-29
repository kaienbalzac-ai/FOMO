'use strict';
const crypto = require('node:crypto');
const { config, utcDate, seasonDay, advanceStreak, grantEarnedFreezes } = require('../../shared/rules');
const { transaction, HttpError } = require('./db');
const { giveDiamonds } = require('./diamonds');
const { lockUser, creditClub, awardXp } = require('./progression');

const CHOICES = ['cr', 'fans', 'xp'];

async function claimDaily(pool, userId, key, choice, now) {
  if (!key || key.length > 128) throw new HttpError(400, 'IDEMPOTENCY_KEY_REQUIRED');
  const hash = crypto.createHash('sha256').update(JSON.stringify({ choice: choice ?? null })).digest('hex');

  return transaction(pool, async (db) => {
    const user = await lockUser(db, userId); // serialises all claims for this user

    const seen = (await db.query(
      'SELECT endpoint, request_hash, response_code, response_body FROM idempotency_log WHERE user_id=$1 AND idempotency_key=$2',
      [userId, key])).rows[0];
    if (seen) {
      if (seen.endpoint !== '/daily/claim' || seen.request_hash !== hash) throw new HttpError(422, 'IDEMPOTENCY_KEY_REUSED');
      return { status: seen.response_code, body: seen.response_body };
    }

    const today = utcDate(now);
    const done = await db.query("SELECT 1 FROM daily_claims WHERE user_id=$1 AND claim_date=$2 AND claim_type='LOGIN'", [userId, today]);
    if (done.rows.length) throw new HttpError(409, 'ALREADY_CLAIMED');

    const day = seasonDay(now);
    const milestone = day === null ? undefined : config.dailyTrack.milestones[day];
    let track = milestone;
    if (day !== null && !milestone) {
      if (!CHOICES.includes(choice)) throw new HttpError(400, 'CHOICE_REQUIRED');
      track = { [choice]: config.dailyTrack.standardChooseOne[choice] };
    }

    const streak = advanceStreak({
      count: user.streak_count, lastDate: user.last_date, earned: user.freezes_earned,
      bought: user.freezes_bought, usedBought: user.streak_used_bought_freeze,
    }, today);
    const freezes = grantEarnedFreezes(streak.earned, track?.freezes ?? 0);

    await db.query(
      `UPDATE users SET streak_count=$2, last_streak_date=$3, freezes_earned=$4, freezes_bought=$5,
              streak_used_bought_freeze=$6 WHERE id=$1`,
      [userId, streak.count, today, freezes.earned, streak.bought, streak.usedBought]);
    if (streak.consumed) {
      await db.query("INSERT INTO inbox_messages(user_id, kind, payload) VALUES ($1,'STREAK_FREEZE_USED',$2)",
        [userId, JSON.stringify({ type: streak.consumed, streak: streak.count, date: today })]);
    }

    const types = ['LOGIN', user.discord_id && 'DISCORD', track && 'TRACK'].filter(Boolean);
    for (const t of types) {
      await db.query('INSERT INTO daily_claims(user_id, claim_date, claim_type) VALUES ($1,$2,$3)', [userId, today, t]);
    }
    await db.query(
      `UPDATE daily_claims SET streak_after=$3, used_bought=$4, freezes_after=$5
        WHERE user_id=$1 AND claim_date=$2 AND claim_type='LOGIN'`,
      [userId, today, streak.count, streak.usedBought, freezes.earned + streak.bought]);

    const xpGained = config.xp.dailyLogin + (user.discord_id ? config.xp.dailyDiscord : 0) + (track?.xp ?? 0);
    const xp = await awardXp(db, userId, xpGained, 'DAILY_CLAIM');
    await creditClub(db, userId, track?.cr ?? 0, 'DAILY_TRACK', track?.fans ?? 0);
    await creditClub(db, userId, freezes.overflowCr, 'FREEZE_OVERFLOW');

    const diamonds = config.diamonds.dailyLogin;
    await giveDiamonds(db, userId, diamonds, 'DAILY_LOGIN', now, `login:${today}`);
    const body = {
      diamonds, date: today, seasonDay: day, xpGained, level: xp.level, currentXp: xp.currentXp,
      streak: streak.count, freezeUsed: streak.consumed,
      freezes: { earned: freezes.earned, bought: streak.bought },
      cr: (track?.cr ?? 0) + freezes.overflowCr + xp.overflowCr, fans: track?.fans ?? 0,
    };
    await db.query(
      `INSERT INTO idempotency_log(user_id, idempotency_key, endpoint, request_hash, response_code, response_body)
       VALUES ($1,$2,'/daily/claim',$3,200,$4)`, [userId, key, hash, JSON.stringify(body)]);
    return { status: 200, body };
  });
}

module.exports = { claimDaily };
