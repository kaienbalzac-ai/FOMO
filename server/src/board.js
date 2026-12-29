'use strict';
const { config } = require('../../shared/rules');
const { RULES, seasonGoals, isMet, nextConfidence } = require('../../shared/board');
const { transaction } = require('./db');
const { creditClub } = require('./progression');
const { post } = require('./inbox');

const DIVISIONS = config.pyramid.divisions;
const rows = async (db, sql, params) => (await db.query(sql, params)).rows;

// The running season, or the next one once this one is settled
async function currentLeague(db, clubId, now) {
  return (await rows(db,
    `SELECT l.id, l.division, s.id AS season_id, s.year, s.number FROM league_entries e
       JOIN leagues l ON l.id=e.league_id JOIN seasons s ON s.id=l.season_id
      WHERE e.club_id=$1 AND s.settled_at_utc IS NULL ORDER BY (s.starts_utc <= $2) DESC, s.starts_utc LIMIT 1`, [clubId, now.toISOString()]))[0] ?? null;
}

const loadGoals = (db, userId, seasonId, lock = '') => rows(db,
  `SELECT goal, target, reward_cr, status, from_utc FROM board_goals WHERE user_id=$1 AND season_id=$2
    ORDER BY array_position(ARRAY['LEAGUE_RANK','HOME_WINS','YOUTH'], goal::text) ${lock}`, [userId, seasonId]);

async function progress(db, clubId, league, from) {
  const { leagueTable } = require('./runner');
  const table = await leagueTable(db, league.id);
  const place = table.findIndex((r) => r.club_id === clubId);
  const played = place >= 0 && table[place].wins + table[place].draws + table[place].losses > 0;
  const [home] = await rows(db,
    `SELECT count(*)::int AS n FROM fixtures f JOIN matches m ON m.fixture_id=f.id
      WHERE f.league_id=$1 AND f.home_club_id=$2 AND f.status='FINISHED' AND f.kickoff_utc >= $3 AND m.home_goals > m.away_goals`,
    [league.id, clubId, from.toISOString()]);
  const [youth] = await rows(db,
    `SELECT count(DISTINCT s.fixture_id)::int AS n FROM player_match_stats s
       JOIN fixtures f ON f.id=s.fixture_id JOIN players p ON p.id=s.player_id
      WHERE s.club_id=$1 AND f.season_id=$2 AND f.kickoff_utc >= $3 AND p.age <= $4 AND s.minutes >= $5`,
    [clubId, league.season_id, from.toISOString(), RULES.youthAge, RULES.youthMinutes]);
  return { LEAGUE_RANK: played ? place + 1 : null, HOME_WINS: home.n, YOUTH: youth.n };
}

// Sets goals once per season. A manager who joins with too little of it left waits for the next one.
async function ensureGoals(db, userId, now) {
  const [club] = await rows(db, 'SELECT id, board_confidence FROM clubs WHERE user_id=$1 FOR UPDATE', [userId]);
  const league = club && await currentLeague(db, club.id, now);
  if (!league || (await loadGoals(db, userId, league.season_id)).length) return;
  const [left] = await rows(db,
    `SELECT count(*)::int AS matches, count(*) FILTER (WHERE home_club_id=$2)::int AS home FROM fixtures
      WHERE league_id=$1 AND status='SCHEDULED' AND kickoff_utc > $3 AND (home_club_id=$2 OR away_club_id=$2)`, [league.id, club.id, now.toISOString()]);
  if (left.matches < RULES.minMatchesLeft) return;
  const squads = await rows(db,
    `SELECT club_id, avg(ovr)::float AS ovr FROM (
       SELECT p.club_id, p.ovr, row_number() OVER (PARTITION BY p.club_id ORDER BY p.ovr DESC) AS n
         FROM players p JOIN league_entries e ON e.club_id=p.club_id WHERE e.league_id=$1) x
      WHERE n <= 11 GROUP BY club_id ORDER BY avg(ovr) DESC, club_id`, [league.id]);
  const goals = seasonGoals({
    strength: squads.findIndex((s) => s.club_id === club.id) + 1, homeMatches: left.home,
    division: DIVISIONS.find((d) => d.id === league.division), confidence: club.board_confidence,
  });
  for (const g of goals) {
    await db.query('INSERT INTO board_goals(user_id, season_id, goal, target, reward_cr, from_utc) VALUES ($1,$2,$3,$4,$5,$6)',
      [userId, league.season_id, g.goal, g.target, g.rewardCr, now.toISOString()]);
  }
  await post(db, userId, 'BOARD_GOALS', `goals:${league.season_id}`, { year: league.year, number: league.number, goals }, now);
}

async function ensureAllGoals(pool, now) {
  const waiting = await rows(pool,
    `SELECT DISTINCT c.user_id FROM clubs c JOIN league_entries e ON e.club_id=c.id JOIN seasons s ON s.id=e.season_id
      WHERE c.user_id IS NOT NULL AND s.settled_at_utc IS NULL
        AND NOT EXISTS (SELECT 1 FROM board_goals g WHERE g.user_id=c.user_id AND g.season_id=s.id)`);
  for (const { user_id: userId } of waiting) await transaction(pool, (db) => ensureGoals(db, userId, now));
}

async function boardView(pool, userId, now) {
  await transaction(pool, (db) => ensureGoals(db, userId, now));
  const [club] = await rows(pool, 'SELECT id, board_confidence FROM clubs WHERE user_id=$1', [userId]);
  const league = await currentLeague(pool, club.id, now);
  const goals = league ? await loadGoals(pool, userId, league.season_id) : [];
  const values = goals.length ? await progress(pool, club.id, league, goals[0].from_utc) : {};
  const last = await rows(pool,
    `SELECT g.goal, g.target, g.reward_cr, g.status, s.year, s.number FROM board_goals g JOIN seasons s ON s.id=g.season_id
      WHERE g.user_id=$1 AND g.status<>'OPEN' ORDER BY s.starts_utc DESC, g.goal LIMIT 3`, [userId]);
  const show = (g) => ({ goal: g.goal, target: g.target, rewardCr: Number(g.reward_cr), status: g.status });
  return {
    confidence: club.board_confidence,
    season: league ? { year: league.year, number: league.number } : null,
    goals: goals.map((g) => ({ ...show(g), value: values[g.goal], onTrack: isMet(g.goal, g.target, values[g.goal]) })),
    last: last.length ? { year: last[0].year, number: last[0].number, goals: last.filter((g) => g.year === last[0].year && g.number === last[0].number).map(show) } : null,
  };
}

// Called once per human club while the season is being settled, with users and clubs already locked
async function settleGoals(db, { userId, clubId, league, seasonId, rank }) {
  const open = (await loadGoals(db, userId, seasonId, 'FOR UPDATE')).filter((g) => g.status === 'OPEN');
  const [{ board_confidence: before }] = await rows(db, 'SELECT board_confidence FROM clubs WHERE id=$1', [clubId]);
  if (!open.length) return { goals: [], bonusCr: 0, confidence: before };
  const values = { ...await progress(db, clubId, { ...league, season_id: seasonId }, open[0].from_utc), LEAGUE_RANK: rank };
  const results = open.map((g) => ({ goal: g.goal, target: g.target, met: isMet(g.goal, g.target, values[g.goal]), rewardCr: Number(g.reward_cr) }));
  for (const r of results) {
    await db.query('UPDATE board_goals SET status=$4 WHERE user_id=$1 AND season_id=$2 AND goal=$3', [userId, seasonId, r.goal, r.met ? 'MET' : 'MISSED']);
  }
  const bonusCr = results.reduce((sum, r) => sum + (r.met ? r.rewardCr : 0), 0);
  await creditClub(db, userId, bonusCr, 'BOARD_BONUS');
  const confidence = nextConfidence(before, results);
  await db.query('UPDATE clubs SET board_confidence=$2 WHERE id=$1', [clubId, confidence]);
  return { goals: results, bonusCr, confidence };
}

module.exports = { ensureAllGoals, boardView, settleGoals };
