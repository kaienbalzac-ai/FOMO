'use strict';
// Pure game rules. No database, no clock: callers pass everything in.
const config = require('../config/balance.json');

const DAY_MS = 86400000;
const utcDate = (d) => d.toISOString().slice(0, 10);
const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);

// Day 1..28 of the season, or null on the year-end buffer day(s).
function seasonDay(date) {
  const dayOfYear = daysBetween(`${date.getUTCFullYear()}-01-01`, utcDate(date)) + 1;
  const { season_days: len, seasonsPerYear } = config.calendar;
  return dayOfYear > len * seasonsPerYear ? null : ((dayOfYear - 1) % len) + 1;
}

const xpForLevel = (level) =>
  config.xp.segments.find((s) => level >= s.fromLevel && level < s.toLevel).xpPerLevel;

// current_xp is progress inside the level. At max level it holds the unconverted remainder.
function addXp({ level, currentXp }, amount) {
  if (!Number.isSafeInteger(amount) || amount < 0) throw new RangeError('bad XP amount');
  let xp = currentXp + amount;
  while (level < config.xp.maxLevel && xp >= xpForLevel(level)) xp -= xpForLevel(level++);
  let overflowCr = 0;
  if (level === config.xp.maxLevel) {
    overflowCr = Math.floor(xp / config.xp.overflow.xp) * config.xp.overflow.cr;
    xp %= config.xp.overflow.xp;
  }
  return { level, currentXp: xp, overflowCr };
}

// state: { count, lastDate, earned, bought, usedBought }
function advanceStreak(state, today) {
  const s = { ...state, consumed: null };
  const gap = state.lastDate === null ? null : daysBetween(state.lastDate, today);
  if (gap !== null && gap <= 0) throw new RangeError('streak already counted for this date');
  if (gap === 1) s.count += 1;
  else if (gap === config.streak.maxGapDaysCoveredByFreeze && s.earned + s.bought > 0) {
    s.consumed = s.earned > 0 ? 'earned' : 'bought'; // count is preserved, not increased
    s[s.consumed] -= 1;
    if (s.consumed === 'bought') s.usedBought = true;
  } else {
    s.count = 1;
    s.usedBought = false;
  }
  s.lastDate = today;
  return s;
}

function grantEarnedFreezes(earned, n) {
  const total = earned + n;
  const over = Math.max(0, total - config.streak.earnedFreezeCap);
  return { earned: total - over, overflowCr: over * config.streak.earnedOverflowCr };
}

function leaderboardReward(rank, usedBoughtFreeze) {
  const r = config.streak.leaderboard.rewards.find((x) => rank >= x.ranks[0] && rank <= x.ranks[1]);
  if (!r) return null;
  const { ranks, ...reward } = r;
  return usedBoughtFreeze ? { ...reward, cr: 0 } : reward;
}

module.exports = { config, daysBetween, utcDate, seasonDay, xpForLevel, addXp, advanceStreak, grantEarnedFreezes, leaderboardReward };
