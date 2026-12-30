'use strict';
const { lockSlots } = require('./schedule');
const { seedClub } = require('./squad');
const { endBorrowed } = require('./loans');
const { releaseBotFriendlies } = require('./friendlies');

// Hands the lowest-placed Terra bot in an unfinished season to a new manager.
// The club keeps its fixtures and table record. Returns false if no slot is free.
async function takeOverBot(db, { userId, name, continent, now }) {
  await lockSlots(db, continent);
  const bot = (await db.query(
    `SELECT c.id FROM clubs c
       JOIN league_entries e ON e.club_id = c.id
       JOIN leagues l ON l.id = e.league_id
       JOIN seasons s ON s.id = l.season_id
      WHERE c.user_id IS NULL AND c.continent = $1 AND c.current_division = 'DIV_TERRA' AND l.division = 'DIV_TERRA'
        AND s.settled_at_utc IS NULL AND s.starts_utc + make_interval(days => s.days) > $2
        AND NOT EXISTS (SELECT 1 FROM fixtures f WHERE f.status = 'LIVE' AND (f.home_club_id = c.id OR f.away_club_id = c.id))
        AND NOT EXISTS (SELECT 1 FROM auctions a WHERE a.status = 'OPEN' AND (a.seller_club_id = c.id OR a.top_club_id = c.id))
      ORDER BY (s.starts_utc <= $2) DESC, s.starts_utc DESC, e.points, e.goals_for - e.goals_against, e.slot DESC
      LIMIT 1 FOR UPDATE OF c SKIP LOCKED`, [continent, now.toISOString()])).rows[0];
  if (!bot) return false;
  await db.query(
    `DELETE FROM recruitment_market market
      USING players player
      WHERE player.club_id=$1 AND market.player_id=player.id AND market.listing_type='TRANSFER_LIST'`,
    [bot.id]);
  await db.query(
    `UPDATE recruitment_offers offer SET status='REJECTED'
      FROM players player
      WHERE player.club_id=$1 AND offer.player_id=player.id AND offer.status='PENDING'`,
    [bot.id]);
  await releaseBotFriendlies(db, bot.id, now);
  await endBorrowed(db, bot.id, now);
  await db.query('UPDATE clubs SET user_id=$2, name=$3, club_balance_cash=0, fans=0, prestige=5, board_confidence=50, managed_since_utc=$4 WHERE id=$1',
    [bot.id, userId, name, now.toISOString()]);
  await db.query('UPDATE players SET morale=50, morale_date=NULL, suspended_matches=0, injured_until_utc=NULL WHERE club_id=$1', [bot.id]);
  const squad = await db.query('SELECT 1 FROM players WHERE club_id=$1 LIMIT 1', [bot.id]);
  if (!squad.rows.length) await seedClub(db, bot.id);
  return true;
}

module.exports = { takeOverBot };
