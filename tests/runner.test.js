'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createSeason, scheduleLeagues, drawCupRound, cupDay } = require('../server/src/schedule');
const { runDue, replayFixture, leagueTable } = require('../server/src/runner');
const { seedClub } = require('../server/src/squad');
const { createTestPool } = require('./support/pool');

// Uses OCEANIA only, so it does not collide with the other test files.
let pool, seasonId, leagueId, clubId;
const q = async (sql, params) => (await pool.query(sql, params)).rows;
const count = async (sql, params) => Number((await q(`SELECT count(*) AS n FROM ${sql}`, params))[0].n);
// matchday d of this season at the given UTC time
const day = (d, time = '23:00') => {
  const [h, m] = time.split(':').map(Number);
  return new Date(Date.UTC(2027, 0, 28 + d, h, m));
};

test.before(async () => {
  pool = createTestPool();
  clubId = (await q("INSERT INTO clubs(name, continent) VALUES ('Runner FC','OCEANIA') RETURNING id"))[0].id;
  await seedClub(pool, clubId);
  seasonId = await createSeason(pool, 2027, 2); // starts 29 January 2027
  assert.strictEqual(await scheduleLeagues(pool, seasonId, 'OCEANIA'), 1);
  assert.strictEqual(await drawCupRound(pool, seasonId, 'OCEANIA'), 6); // 14 clubs: 2 byes
  leagueId = (await q('SELECT id FROM leagues WHERE season_id=$1', [seasonId]))[0].id;
});
test.after(async () => { await pool.end(); });

test('schedule: 14 clubs, 26 matchdays, every ordered pair once; reruns are refused', async () => {
  assert.strictEqual(await count('league_entries WHERE league_id=$1', [leagueId]), 14);
  assert.strictEqual(await count("fixtures WHERE league_id=$1", [leagueId]), 182);
  const pairs = await count('(SELECT DISTINCT home_club_id, away_club_id FROM fixtures WHERE league_id=$1) x', [leagueId]);
  assert.strictEqual(pairs, 182);
  assert.strictEqual(await count("fixtures WHERE league_id=$1 AND (home_club_id=$2 OR away_club_id=$2)", [leagueId, clubId]), 26);
  await assert.rejects(scheduleLeagues(pool, seasonId, 'OCEANIA'));
  assert.strictEqual(await drawCupRound(pool, seasonId, 'OCEANIA'), 0); // round not finished
});

test('nothing runs before kickoff', async () => {
  assert.deepStrictEqual(await runDue(pool, day(1, '08:29')), { played: [], failed: [] });
});

test('matchday 1: two runners in parallel play each fixture exactly once', async () => {
  const [a, b] = await Promise.all([runDue(pool, day(1)), runDue(pool, day(1))]);
  assert.deepStrictEqual([...a.failed, ...b.failed], []);
  assert.strictEqual(a.played.length + b.played.length, 7);
  assert.strictEqual(new Set([...a.played, ...b.played].map(String)).size, 7);
  assert.strictEqual((await leagueTable(pool, leagueId)).reduce((s, r) => s + r.wins + r.draws + r.losses, 0), 14);
});

test('saved match has lineups and events, replays exactly, and moved morale', async () => {
  const [m] = await q(
    `SELECT f.id, f.home_club_id, f.away_club_id, m.home_goals, m.away_goals FROM fixtures f JOIN matches m ON m.fixture_id=f.id
      WHERE f.home_club_id=$1 OR f.away_club_id=$1`, [clubId]);
  const replayed = await replayFixture(pool, m.id);
  assert.deepStrictEqual(replayed.score, { home: m.home_goals, away: m.away_goals });
  const saved = await q('SELECT tick, event_type FROM match_events WHERE fixture_id=$1 ORDER BY seq', [m.id]);
  assert.deepStrictEqual(saved.map((e) => [e.tick, e.event_type]), replayed.events.map((e) => [e.tick, e.type]));
  assert.strictEqual(await count('match_lineups WHERE fixture_id=$1', [m.id]), 40);

  const mine = m.home_club_id === clubId ? m.home_goals - m.away_goals : m.away_goals - m.home_goals;
  const expected = mine > 0 ? 56 : mine < 0 ? 44 : 51; // no user, so no stand bonus
  const morale = await q(
    `SELECT p.morale, l.player_id IS NOT NULL AS picked FROM players p
       LEFT JOIN match_lineups l ON l.player_id=p.id AND l.fixture_id=$2 WHERE p.club_id=$1`, [clubId, m.id]);
  assert.strictEqual(morale.length, 25);
  for (const p of morale) assert.strictEqual(Number(p.morale), p.picked ? expected : 49);
});

test('a club that cannot field a team is reported and does not block the others', async () => {
  const [f] = await q(
    `SELECT id, home_club_id FROM fixtures WHERE league_id=$1 AND matchday=2 AND home_club_id<>$2 AND away_club_id<>$2 LIMIT 1`, [leagueId, clubId]);
  await q('UPDATE players SET suspended_matches=1 WHERE club_id=$1', [f.home_club_id]);
  const r = await runDue(pool, day(4, '09:00'));
  // only that club's own fixtures fail; every other match through day 4 is still played
  assert.ok(r.failed.length >= 1 && r.failed.some((x) => String(x.id) === String(f.id)));
  assert.strictEqual(await count(
    `fixtures WHERE season_id=$1 AND status='SCHEDULED' AND kickoff_utc <= $2 AND home_club_id<>$3 AND away_club_id<>$3`,
    [seasonId, day(4, '09:00').toISOString(), f.home_club_id]), 0);
  assert.strictEqual(await count('matches WHERE fixture_id=$1', [f.id]), 0);
  await q('UPDATE players SET suspended_matches=0 WHERE club_id=$1', [f.home_club_id]);
});

test('full season: every league match is played and the cup produces one winner', async () => {
  const r = await runDue(pool, day(28));
  assert.deepStrictEqual(r.failed, []);
  assert.strictEqual(await count("fixtures WHERE season_id=$1 AND status<>'FINISHED'", [seasonId]), 0);
  for (const row of await leagueTable(pool, leagueId)) {
    assert.strictEqual(row.wins + row.draws + row.losses, 26);
    assert.strictEqual(row.points, row.wins * 3 + row.draws);
  }
  const cup = await q("SELECT f.matchday, m.winner_club_id FROM fixtures f JOIN matches m ON m.fixture_id=f.id WHERE f.season_id=$1 AND f.competition='LOC_CUP'", [seasonId]);
  assert.strictEqual(cup.length, 13);
  assert.ok(cup.every((f) => f.winner_club_id));
  assert.deepStrictEqual([...new Set(cup.map((f) => f.matchday))].sort((a, b) => a - b), [1, 2, 3, 4].map((n) => cupDay(n, 4)));
});
