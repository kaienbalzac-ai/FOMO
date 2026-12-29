'use strict';
// End of season: playoffs, rank prizes, promotion and relegation, payouts, then the next season.
const { config } = require('../../shared/rules');
const { transaction } = require('./db');
const { creditClub } = require('./progression');
const { leagueTable } = require('./runner');
const { createSeason, scheduleLeagues, drawCupRound, insertFixture, kickoff } = require('./schedule');
const { drawUlc, advanceUlc } = require('./ulc');
const { ensureAllGoals, settleGoals } = require('./board');
const { post } = require('./inbox');
const { addPrestige } = require('./reputation');
const { endSeasonLoans } = require('./loans');
const { holdAwardsNight } = require('./honours');
const { giveSeasonAwards } = require('./stats');
const { refreshFreeAgents } = require('./youth');
const { payStreakLeaderboard } = require('./leaderboard');

const DIVISIONS = config.pyramid.divisions; // Apex first

// The blueprint lists ranks 1, 7 and 14; the others are filled in between them.
function rankPrize(divisionId, rank) {
  const listed = DIVISIONS.find((d) => d.id === divisionId).rankPrizeCr;
  const points = Object.keys(listed).map(Number).sort((a, b) => a - b);
  const hi = points.find((p) => p >= rank), lo = [...points].reverse().find((p) => p <= rank);
  const value = hi === lo ? listed[hi] : listed[lo] + (listed[hi] - listed[lo]) * (rank - lo) / (hi - lo);
  const step = config.pyramid.rankPrizes.roundTo;
  return Math.round(value / step) * step;
}

function nextDivision(divisionId, rank) {
  const i = DIVISIONS.findIndex((d) => d.id === divisionId);
  if (DIVISIONS[i].autoPromoteRanks.includes(rank)) return DIVISIONS[i - 1].id;
  if (DIVISIONS[i].autoRelegateRanks.includes(rank)) return DIVISIONS[i + 1].id;
  return divisionId;
}

const PLAYOFFS = config.pyramid.playoffs;
const strength = (a, b) => b.points - a.points || (b.goals_for - b.goals_against) - (a.goals_for - a.goals_against) || b.goals_for - a.goals_for;

// Worst upper club against best lower club; whoever is left over stays put.
function pairPlayoffs(uppers, lowers) {
  const worst = [...uppers].sort((a, b) => strength(b, a));
  const best = [...lowers].sort(strength);
  return worst.slice(0, best.length).map((upper, i) => ({ upper, lower: best[i] }));
}

async function drawPlayoffs(db, seasonId, startsUtc, leagues) {
  for (const continent of config.continents) {
    const placed = async (divisionId, rank) => {
      const rows = [];
      for (const l of leagues.filter((x) => x.continent === continent.id && x.division === divisionId)) {
        rows.push((await leagueTable(db, l.id))[rank - 1]);
      }
      return rows;
    };
    for (let i = 0; i + 1 < DIVISIONS.length; i++) {
      const ties = pairPlayoffs(await placed(DIVISIONS[i].id, PLAYOFFS.upperRank), await placed(DIVISIONS[i + 1].id, PLAYOFFS.lowerRank));
      for (const { upper, lower } of ties) {
        const id = await insertFixture(db, {
          seasonId, competition: 'PLAYOFF', matchday: PLAYOFFS.matchday, home: lower.club_id, away: upper.club_id,
          kickoffUtc: kickoff(startsUtc, PLAYOFFS.matchday, continent.domesticKickoffUtc),
        });
        await db.query('INSERT INTO playoff_ties(fixture_id, season_id, upper_club_id, lower_club_id) VALUES ($1,$2,$3,$4)',
          [id, seasonId, upper.club_id, lower.club_id]);
      }
    }
  }
}

// Clubs that change places because the lower side won its playoff
async function playoffMoves(db, seasonId) {
  const { rows } = await db.query(
    `SELECT t.upper_club_id, t.lower_club_id FROM playoff_ties t JOIN matches m ON m.fixture_id = t.fixture_id
      WHERE t.season_id=$1 AND m.winner_club_id = t.lower_club_id`, [seasonId]);
  return new Map(rows.flatMap((t) => [[t.lower_club_id, -1], [t.upper_club_id, 1]]));
}

// Pays and moves every club once. Returns false if not yet due or already done.
function settleSeason(pool, seasonId, now) {
  return transaction(pool, async (db) => {
    const season = (await db.query(
      'SELECT year, number, starts_utc, settled_at_utc, playoffs_drawn_at_utc, status FROM seasons WHERE id=$1 FOR UPDATE', [seasonId])).rows[0];
    const lastLeagueDay = config.calendar.leagueDays[1];
    if (!season || season.status !== 'ACTIVE' || season.settled_at_utc ||
        now - season.starts_utc < lastLeagueDay * 86400000) return false;
    const open = async (competition) => (await db.query(
      "SELECT 1 FROM fixtures WHERE season_id=$1 AND competition=$2 AND status IN ('SCHEDULED','LIVE') LIMIT 1",
      [seasonId, competition])).rows.length > 0;
    if (await open('LEAGUE')) return false;
    const leagues = (await db.query('SELECT id, continent, division FROM leagues WHERE season_id=$1 ORDER BY id', [seasonId])).rows;
    if (!leagues.length) return false;
    if (PLAYOFFS.enabled && !season.playoffs_drawn_at_utc) {
      await drawPlayoffs(db, seasonId, season.starts_utc, leagues);
      await db.query('UPDATE seasons SET playoffs_drawn_at_utc=$2 WHERE id=$1', [seasonId, now.toISOString()]);
    }
    if (await open('PLAYOFF')) return false;

    // Same lock order as matches and claims: users, then clubs
    await db.query(
      `SELECT id FROM users WHERE id IN (SELECT c.user_id FROM clubs c JOIN league_entries e ON e.club_id=c.id
        WHERE e.season_id=$1) ORDER BY id FOR UPDATE`, [seasonId]);
    await db.query('SELECT id FROM clubs WHERE id IN (SELECT club_id FROM league_entries WHERE season_id=$1) ORDER BY id FOR UPDATE', [seasonId]);

    await holdAwardsNight(db, seasonId, now);
    await endSeasonLoans(db, seasonId, now);
    const moves = await playoffMoves(db, seasonId);
    for (const league of leagues) {
      const tier = DIVISIONS.findIndex((d) => d.id === league.division);
      const table = await leagueTable(db, league.id);
      await giveSeasonAwards(db, seasonId, league.id, table[0].club_id, now);
      for (const [i, row] of table.entries()) {
        const rank = i + 1;
        const to = moves.has(row.club_id) ? DIVISIONS[tier + moves.get(row.club_id)].id : nextDivision(league.division, rank);
        const club = (await db.query('SELECT user_id, managed_since_utc FROM clubs WHERE id=$1', [row.club_id])).rows[0];
        // Matches the current manager has been in charge for this season, in any competition
        const managed = (await db.query(
          `SELECT count(*)::int AS n FROM fixtures WHERE season_id=$1 AND status='FINISHED'
              AND (home_club_id=$2 OR away_club_id=$2) AND ($3::timestamptz IS NULL OR kickoff_utc >= $3)`,
          [seasonId, row.club_id, club.managed_since_utc?.toISOString() ?? null])).rows[0].n;
        const eligible = club.user_id && managed >= config.pyramid.rankPrizes.minMatches;
        const prize = eligible ? rankPrize(league.division, rank) : 0;
        await db.query(
          `INSERT INTO season_results(season_id, club_id, rank, division_from, division_to, prize_cr, matches_managed)
           VALUES ($1,$2,$3,$4,$5,$6,$7)`, [seasonId, row.club_id, rank, league.division, to, prize, club.user_id ? managed : 0]);
        await db.query('UPDATE clubs SET current_division=$2 WHERE id=$1', [row.club_id, to]);
        if (club.user_id) await db.query('DELETE FROM sponsorship_contracts WHERE user_id=$1', [club.user_id]); // one season each: new sponsors, new bonus
        const tiers = [league.division, to].map((id) => DIVISIONS.findIndex((d) => d.id === id)), { champion, promoted, relegated } = config.reputation.prestige;
        await addPrestige(db, row.club_id, (rank === 1 ? champion : 0) + (tiers[1] < tiers[0] ? promoted : tiers[1] > tiers[0] ? relegated : 0));
        if (prize) await creditClub(db, club.user_id, prize, 'RANK_PRIZE');
        if (!club.user_id) continue;
        const board = await settleGoals(db, { userId: club.user_id, clubId: row.club_id, league, seasonId, rank });
        const tierOf = (id) => DIVISIONS.findIndex((d) => d.id === id);
        await post(db, club.user_id, 'SEASON', `season:${seasonId}`, {
          year: season.year, number: season.number, rank, division: DIVISIONS[tier].name, nextDivision: DIVISIONS[tierOf(to)].name,
          move: tierOf(to) < tier ? 'UP' : tierOf(to) > tier ? 'DOWN' : 'STAY', prizeCr: prize, ...board,
        }, now);
      }
    }
    await db.query("UPDATE seasons SET settled_at_utc=$2, status='COMPLETE' WHERE id=$1", [seasonId, now.toISOString()]);
    return true;
  });
}

// Creates and schedules the season after this one. Safe to repeat after a crash.
async function openNextSeason(pool, season) {
  const last = config.calendar.seasonsPerYear;
  const [year, number] = season.number === last ? [season.year + 1, 1] : [season.year, season.number + 1];
  const find = async () => (await pool.query('SELECT id FROM seasons WHERE year=$1 AND number=$2', [year, number])).rows[0]?.id;
  let id = await find();
  if (!id) id = await createSeason(pool, year, number).catch(async (err) => { if (err.code !== '23505') throw err; return find(); });
  for (const { id: continent } of config.continents) {
    const done = async () => (await pool.query('SELECT 1 FROM leagues WHERE season_id=$1 AND continent=$2 LIMIT 1', [id, continent])).rows.length;
    if (!await done()) {
      await scheduleLeagues(pool, id, continent).catch(async (err) => { if (err.code !== '23505' || !await done()) throw err; });
    }
    await drawCupRound(pool, id, continent);
  }
  await drawUlc(pool, id);
  return id;
}

async function rollover(pool, now = new Date()) {
  const due = (await pool.query("SELECT id FROM seasons WHERE settled_at_utc IS NULL AND status='ACTIVE' ORDER BY starts_utc")).rows;
  const settled = [];
  for (const { id } of due) if (await settleSeason(pool, id, now)) settled.push(id);
  // Also finishes the job if a previous run stopped between settling and scheduling
  const latest = (await pool.query(
    'SELECT id, year, number, settled_at_utc FROM seasons ORDER BY starts_utc DESC LIMIT 1')).rows[0];
  if (latest?.settled_at_utc) await openNextSeason(pool, latest);
  else if (latest) {
    const previous = (await pool.query(
      'SELECT year, number FROM seasons WHERE settled_at_utc IS NOT NULL ORDER BY starts_utc DESC LIMIT 1')).rows[0];
    if (previous) await openNextSeason(pool, previous);
  }
  const newest = (await pool.query('SELECT id, youth_added_at_utc FROM seasons ORDER BY starts_utc DESC LIMIT 1')).rows[0];
  if (newest && !newest.youth_added_at_utc) await refreshFreeAgents(pool, newest.id, now);
  await ensureAllGoals(pool, now);
  const unpaid = (await pool.query('SELECT id FROM seasons WHERE streak_paid_at_utc IS NULL ORDER BY starts_utc')).rows;
  for (const { id } of unpaid) await payStreakLeaderboard(pool, id, now);
  // Covers a crash between a ULC result and the next draw
  for (const { season_id: id } of (await pool.query('SELECT DISTINCT season_id FROM ulc_entries')).rows) await advanceUlc(pool, id);
  return settled;
}

module.exports = { rankPrize, nextDivision, pairPlayoffs, settleSeason, rollover };
