'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../server/api/app');
const { createTestPool } = require('./support/pool');
const { createSeason, scheduleLeagues } = require('../server/src/schedule');
const { runDue, leagueTable } = require('../server/src/runner');
const { rollover } = require('../server/src/season');
const { refreshFreeAgents } = require('../server/src/youth');
const { config } = require('../shared/rules');

let pool, server, base, token, clubId, season, league;
let clock = new Date('2031-01-01T00:00:00Z');
const q = async (sql, p) => (await pool.query(sql, p)).rows;
const get = async (path) => {
  const r = await fetch(base + path, { headers: { authorization: `Bearer ${token}` } });
  return { status: r.status, body: await r.json() };
};

test.before(async () => {
  pool = createTestPool();
  await q('TRUNCATE users, clubs, seasons CASCADE');
  server = createApp({ pool, now: () => clock });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  season = await createSeason(pool, 2031, 1);
  await scheduleLeagues(pool, season, 'ASIA');
  const user = await (await fetch(`${base}/auth/register`, { method: 'POST', body: JSON.stringify({ username: 'stats_a', password: 'correct horse', clubName: 'Stats FC', continent: 'ASIA' }) })).json();
  token = user.token;
  clubId = (await q('SELECT id FROM clubs WHERE user_id=$1', [user.userId]))[0].id;
  league = (await q('SELECT league_id FROM league_entries WHERE club_id=$1', [clubId]))[0].league_id;
});
test.after(async () => {
  server.close();
  await q('TRUNCATE users, clubs, seasons, fixtures CASCADE');
  await pool.end();
});

test('season stats: nothing to show before the first match', async () => {
  assert.deepStrictEqual((await get('/club/stats')).body, { league: null, played: 0, metrics: [], squad: [] });
});

test('season stats: players and clubs add up to the real results', async () => {
  clock = new Date('2031-01-07T00:00:00Z');
  assert.deepStrictEqual((await runDue(pool, clock)).failed, []);
  const [sum] = await q(`SELECT sum(s.goals)::int AS goals, (SELECT sum(home_goals+away_goals)::int FROM matches) AS real FROM player_match_stats s`);
  assert.strictEqual(sum.goals, sum.real);
  assert.strictEqual((await q('SELECT 1 FROM player_match_stats WHERE rating IS NULL')).length, 0);

  const { body } = await get('/club/stats');
  assert.deepStrictEqual([body.played, body.metrics.length, body.league.season], [6, 8, '2031 · Season 1']);
  const goals = body.metrics.find((m) => m.id === 'goals');
  const [entry] = await q('SELECT goals_for, goals_against FROM league_entries WHERE club_id=$1', [clubId]);
  assert.strictEqual(goals.value, Math.round(entry.goals_for / 6 * 10) / 10);
  assert.strictEqual(goals.of, 14);
  const conceded = body.metrics.find((m) => m.id === 'conceded');
  const better = await q('SELECT 1 FROM league_entries WHERE league_id=$1 AND goals_against < $2', [league, entry.goals_against]);
  assert.strictEqual(conceded.rank, better.length + 1, 'fewer conceded ranks higher');
  assert.strictEqual(body.squad.reduce((n, p) => n + p.goals, 0), entry.goals_for);

  const regular = [...body.squad].sort((a, b) => b.apps - a.apps)[0];
  const profile = (await get(`/squad/players/${regular.id}/profile`)).body;
  assert.deepStrictEqual(profile.history.thisSeason.map((x) => [x.competition, x.apps, x.goals]), [['LEAGUE', regular.apps, regular.goals]]);
  assert.deepStrictEqual(profile.history.career.map((x) => [x.season, x.club, x.apps]), [['2031 · Season 1', 'Stats FC', regular.apps]]);
  assert.strictEqual(profile.recentForm.length, Math.min(5, regular.apps));
  assert.ok(profile.recentForm.every((m) => m.rating >= 3 && m.rating <= 10));
});

test('energy: matches tire the players who played, the next match uses it, and days bring it back', async () => {
  const today = (await q("SELECT max(energy_date)::text AS d FROM players"))[0].d;
  const rows = await q('SELECT p.energy::float AS energy, (SELECT count(*) FROM player_match_stats s WHERE s.player_id=p.id)::int AS apps FROM players p WHERE club_id=$1', [clubId]);
  assert.ok(rows.filter((p) => p.apps >= 5).every((p) => Number(p.energy) < 85));
  assert.ok(rows.filter((p) => p.apps === 0).every((p) => Number(p.energy) === 100));
  const setups = await q(`SELECT m.setup FROM matches m JOIN fixtures f ON f.id=m.fixture_id WHERE f.home_club_id=$1 ORDER BY f.kickoff_utc DESC LIMIT 1`, [clubId]);
  assert.ok(setups[0].setup.home.starters.some((p) => p.energy < 95));
  const { recoverEnergy } = require('../server/src/energy');
  const later = new Date(Date.parse(today) + 86400000).toISOString().slice(0, 10);
  const total = async () => Number((await q('SELECT sum(100-energy) AS s FROM players'))[0].s);
  await recoverEnergy(pool, today);
  const before = await total();
  await recoverEnergy(pool, later);
  const after = await total();
  assert.ok(Math.abs(after - before / 2) < before * 0.02, `${before} -> ${after}`);
  await recoverEnergy(pool, later);
  assert.strictEqual(await total(), after, 'running it twice on one day changes nothing');
});

test('end of season: champions, top scorer and best player get their trophies once', async () => {
  await q("UPDATE fixtures SET status='VOID' WHERE status='SCHEDULED'");
  const champion = (await leagueTable(pool, league))[0].club_id;
  const before = config.awards.minAppsForBestPlayer;
  config.awards.minAppsForBestPlayer = 3; // only six rounds were played here
  try { await rollover(pool, new Date('2031-01-27T00:00:00Z')); await rollover(pool, new Date('2031-01-27T00:01:00Z')); } finally { config.awards.minAppsForBestPlayer = before; }
  const awards = await q('SELECT a.*, p.club_id FROM player_awards a JOIN players p ON p.id=a.player_id');
  const medals = awards.filter((a) => a.award_name === 'League Champion');
  assert.ok(medals.length >= 5 && medals.every((a) => a.club_id === champion && a.season_label === '2031 · Season 1'));
  const [top] = await q('SELECT max(g)::int AS goals FROM (SELECT sum(goals) AS g FROM player_match_stats GROUP BY player_id) x');
  assert.strictEqual(awards.filter((a) => a.award_name === `Top Scorer (${top.goals})`).length, 1);
  assert.strictEqual(awards.filter((a) => /^Player of the Season/.test(a.award_name)).length, 1);
});

test('youth: every new season tops the free agents up to the same size, with new teenagers, once', async () => {
  const { freeAgentsPerPosition: size, newPerPosition: fresh } = config.youth;
  const positions = Object.keys(config.newClub.composition).length;
  const all = () => q(`SELECT p.*, m.listed_at_utc, m.academy_club_id FROM recruitment_market m JOIN players p ON p.id=m.player_id WHERE m.listing_type='FREE_AGENT' AND p.club_id IS NULL`);
  const free = async () => (await all()).filter((p) => !p.academy_club_id); // academy players are for one club only
  const first = await free(); // added by the rollover above
  assert.strictEqual(first.length, size * positions);
  const [latest] = await q('SELECT id FROM seasons ORDER BY starts_utc DESC LIMIT 1');
  assert.strictEqual(await refreshFreeAgents(pool, latest.id, clock), 0, 'only once per season');
  const known = new Set((await all()).map((p) => p.id));
  const next = await createSeason(pool, 2031, 5);
  const [a, b] = await Promise.all([refreshFreeAgents(pool, next, clock), refreshFreeAgents(pool, next, clock)]);
  assert.strictEqual(a + b, fresh * positions);
  const second = await free();
  assert.strictEqual(second.length, size * positions);
  const young = second.filter((p) => !known.has(p.id));
  assert.strictEqual(young.length, fresh * positions);
  assert.ok(young.every((p) => p.age >= 16 && p.age <= 19 && p.potential > p.ovr && p.potential <= config.youth.maxPotential));
});
