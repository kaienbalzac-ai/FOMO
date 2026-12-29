'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../server/api/app');
const { createLive } = require('../server/realtime/live');
const { createSeason, insertFixture } = require('../server/src/schedule');
const { runDue, leagueTable, replayFixture } = require('../server/src/runner');
const { seedClub } = require('../server/src/squad');
const { releaseBotFriendlies } = require('../server/src/friendlies');
const { transaction } = require('../server/src/db');
const { config } = require('../shared/rules');
const { createTestPool } = require('./support/pool');

// Own season in 2025, removed at the end, so other test files are not affected.
const START = new Date('2025-01-10T12:00:00Z');
const RULES = config.friendlies;
let clock = START;
let pool, server, base, a, b, c, bot, seasonId, leagueId;
const q = async (sql, p) => (await pool.query(sql, p)).rows;
const after = (minutes, from = clock) => new Date(from.getTime() + minutes * 60000);

async function call(user, method, path, body) {
  const res = await fetch(base + path, { method, headers: user ? { authorization: `Bearer ${user.token}` } : {}, body: body && JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
}
const post = (user, path, body) => call(user, 'POST', path, body);
const inbox = async (user) => (await call(user, 'GET', '/friendlies')).body;
const challenge = (user, opponent, kickoff) => post(user, '/friendlies/challenges', { opponentClubId: opponent.clubId, kickoffUtc: kickoff?.toISOString() });

async function register(name) {
  const { body } = await post(null, '/auth/register', { username: name, password: 'correct horse', clubName: `${name} FC`, continent: 'AFRICA' });
  const [club] = await q('SELECT id FROM clubs WHERE user_id=$1', [body.userId]);
  return { ...body, clubId: club.id };
}

// Everything a friendly must leave alone
const untouched = async () => ({
  table: await leagueTable(pool, leagueId),
  clubs: await q('SELECT id, club_balance_cash::text AS cr, fans FROM clubs WHERE id IN ($1,$2) ORDER BY id', [a.clubId, b.clubId]),
  users: await q('SELECT id, level, current_xp FROM users WHERE id IN ($1,$2) ORDER BY id', [a.userId, b.userId]),
  players: await q('SELECT id, morale::text AS morale, morale_date::text AS d FROM players WHERE club_id IN ($1,$2) ORDER BY id', [a.clubId, b.clubId]),
  partnerships: await q('SELECT count(*)::int AS n FROM club_player_partnerships WHERE club_id IN ($1,$2)', [a.clubId, b.clubId]),
  ledger: await q('SELECT count(*)::int AS n FROM cr_ledger WHERE club_id IN ($1,$2)', [a.clubId, b.clubId]),
  rewards: await q('SELECT count(*)::int AS n FROM match_rewards WHERE club_id IN ($1,$2)', [a.clubId, b.clubId]),
  results: (await call(a, 'GET', '/results')).body,
  missions: (await call(a, 'GET', '/sponsorship')).body.missions,
});

test.before(async () => {
  pool = createTestPool();
  server = createApp({ pool, now: () => clock });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  a = await register('friendly_a');
  b = await register('friendly_b');
  c = await register('friendly_c');
  bot = { clubId: (await q("INSERT INTO clubs(name, continent) VALUES ('Friendly Bot','AFRICA') RETURNING id"))[0].id };
  await seedClub(pool, bot.clubId);
  seasonId = await createSeason(pool, 2025, 1);
  [{ id: leagueId }] = await q("INSERT INTO leagues(season_id, continent, division, group_no) VALUES ($1,'AFRICA','DIV_TERRA',1) RETURNING id", [seasonId]);
  for (const [i, u] of [a, b].entries()) {
    await q("INSERT INTO league_entries(league_id, season_id, continent, club_id, slot) VALUES ($1,$2,'AFRICA',$3,$4)", [leagueId, seasonId, u.clubId, i + 1]);
  }
});
test.after(async () => {
  await q('DELETE FROM friendly_challenges');
  const old = "SELECT id FROM fixtures WHERE competition='FRIENDLY' OR season_id=$1";
  for (const t of ['match_events', 'match_inputs', 'match_lineups', 'match_rewards', 'matches']) await q(`DELETE FROM ${t} WHERE fixture_id IN (${old})`, [seasonId]);
  await q(`DELETE FROM fixtures WHERE id IN (${old})`, [seasonId]);
  await q('DELETE FROM league_entries WHERE season_id=$1', [seasonId]);
  await q('DELETE FROM leagues WHERE season_id=$1', [seasonId]);
  await q('DELETE FROM seasons WHERE id=$1', [seasonId]);
  server.close();
  await pool.end();
});

test('friendly: bad challenges are refused', async () => {
  const code = async (p) => { const r = await p; return [r.status, r.body.error]; };
  assert.deepStrictEqual(await code(challenge(a, a)), [400, 'CANNOT_CHALLENGE_SELF']);
  assert.deepStrictEqual(await code(challenge(a, { clubId: 'nope' })), [400, 'BAD_OPPONENT']);
  assert.deepStrictEqual(await code(challenge(a, { clubId: '00000000-0000-4000-8000-000000000000' })), [404, 'OPPONENT_NOT_FOUND']);
  assert.deepStrictEqual(await code(challenge(a, b, after(-1))), [400, 'KICKOFF_IN_PAST']);
  assert.deepStrictEqual(await code(challenge(a, b, after((RULES.maxDaysAhead + 1) * 1440))), [400, 'KICKOFF_TOO_FAR']);
  assert.deepStrictEqual(await code(post(a, '/friendlies/challenges', { opponentClubId: b.clubId, kickoffUtc: '2025-01-11T20:00' })), [400, 'BAD_KICKOFF']);
  assert.strictEqual((await call(null, 'GET', '/friendlies')).status, 401);
  assert.strictEqual((await q('SELECT count(*)::int AS n FROM friendly_challenges'))[0].n, 0);
});

test('friendly: opponents can be searched, never include you, and list managers before bots', async () => {
  const { opponents } = (await call(a, 'GET', '/friendlies/opponents?search=FRIENDLY')).body;
  assert.deepStrictEqual(opponents.map((o) => o.name), ['friendly_b FC', 'friendly_c FC', 'Friendly Bot']);
  assert.deepStrictEqual((await call(a, 'GET', '/friendlies/opponents?search=%25')).body.opponents, []); // not a wildcard
});

let id;
test('friendly: only the asked club can accept, and accepting creates one fixture outside any season', async () => {
  const kickoff = after(120);
  const sent = await challenge(a, b, kickoff);
  assert.deepStrictEqual([sent.status, sent.body.status, sent.body.side], [201, 'PENDING', 'home']);
  id = sent.body.id;
  assert.strictEqual((await challenge(b, a)).body.error, 'FRIENDLY_ALREADY_OPEN');
  assert.strictEqual((await inbox(b)).incoming[0].awaitingYou, true);
  assert.strictEqual((await inbox(a)).outgoing[0].id, id);
  assert.strictEqual((await post(a, `/friendlies/${id}/accept`)).body.error, 'FRIENDLY_NOT_YOURS_TO_ANSWER');
  assert.strictEqual((await post(c, `/friendlies/${id}/accept`)).status, 404);

  const answers = await Promise.all([post(b, `/friendlies/${id}/accept`), post(b, `/friendlies/${id}/accept`)]);
  assert.deepStrictEqual(answers.map((r) => r.status).sort(), [200, 409]);
  const fixtures = await q("SELECT * FROM fixtures WHERE competition='FRIENDLY'");
  assert.strictEqual(fixtures.length, 1);
  assert.deepStrictEqual([fixtures[0].season_id, fixtures[0].matchday, fixtures[0].league_id], [null, null, null]);
  assert.strictEqual(fixtures[0].kickoff_utc.toISOString(), kickoff.toISOString());
  assert.strictEqual((await call(b, 'GET', '/fixtures')).body.fixtures[0].competition, 'FRIENDLY');
});

test('friendly: a new time needs a new yes, and nothing changes just before kickoff', async () => {
  const moved = await post(a, `/friendlies/${id}/schedule`, { kickoffUtc: after(180).toISOString() });
  assert.deepStrictEqual([moved.body.status, moved.body.fixtureId], ['PENDING', null]);
  assert.strictEqual((await q("SELECT count(*)::int AS n FROM fixtures WHERE competition='FRIENDLY'"))[0].n, 0);
  assert.strictEqual((await post(b, `/friendlies/${id}/accept`)).body.status, 'SCHEDULED');
  clock = after(180 - RULES.lockMinutes / 2);
  assert.strictEqual((await post(a, `/friendlies/${id}/schedule`, { kickoffUtc: after(60).toISOString() })).body.error, 'FRIENDLY_LOCKED');
  assert.strictEqual((await post(b, `/friendlies/${id}/cancel`)).body.error, 'FRIENDLY_LOCKED');
});

test('friendly: playing it saves the score and changes nothing else', async () => {
  const before = await untouched();
  clock = after(5);
  const { played, failed } = await runDue(pool, clock);
  assert.deepStrictEqual([played.length, failed], [1, []]);
  assert.deepStrictEqual(await untouched(), before);
  const [match] = (await inbox(a)).recent;
  assert.strictEqual(match.status, 'COMPLETED');
  assert.ok(Number.isInteger(match.score.home) && Number.isInteger(match.score.away));
  assert.deepStrictEqual((await inbox(b)).recent[0].score, match.score);
  const replayed = await replayFixture(pool, match.fixtureId);
  assert.deepStrictEqual(replayed.score, match.score);
  assert.strictEqual((await call(a, 'GET', `/matches/${match.fixtureId}/data-hub`)).status, 200);
  const report = (await call(b, 'GET', `/matches/${match.fixtureId}/report`)).body;
  assert.deepStrictEqual([report.score, report.lineups.home.filter((p) => p.starter).length], [match.score, 11]);
  assert.ok(report.dataHub.teamStats && report.lineups.away.every((p) => p.name));
});

test('friendly: decline, cancel and unanswered challenges leave no fixture', async () => {
  const declined = (await challenge(a, b, after(60))).body.id;
  assert.strictEqual((await post(a, `/friendlies/${declined}/decline`)).status, 403);
  assert.strictEqual((await post(b, `/friendlies/${declined}/decline`)).body.status, 'DECLINED');
  assert.strictEqual((await post(b, `/friendlies/${declined}/accept`)).body.error, 'FRIENDLY_NOT_PENDING');
  assert.strictEqual((await inbox(a)).outgoing[0].status, 'DECLINED');

  const cancelled = (await challenge(a, b)).body.id;
  assert.strictEqual((await post(a, `/friendlies/${cancelled}/cancel`)).body.status, 'CANCELLED');

  await challenge(a, b, after(10));
  clock = after(11);
  assert.deepStrictEqual((await inbox(b)).incoming, []);
  assert.strictEqual((await challenge(b, a)).status, 201); // the pair is free again
  await post(b, `/friendlies/${(await inbox(b)).outgoing[0].id}/cancel`);
  assert.strictEqual((await q("SELECT count(*)::int AS n FROM fixtures WHERE competition='FRIENDLY' AND status<>'FINISHED'"))[0].n, 0);
});

test('friendly: bots accept at once; both sides are kept clear of real matches', async () => {
  const league = after(24 * 60);
  await insertFixture(pool, { seasonId, competition: 'LEAGUE', leagueId, matchday: 12, home: b.clubId, away: a.clubId, kickoffUtc: league.toISOString() });
  assert.strictEqual((await challenge(a, bot, after(-RULES.officialMatchGapMinutes + 1, league))).body.error, 'FRIENDLY_CLASHES_OFFICIAL');
  assert.strictEqual((await challenge(c, b, after(RULES.officialMatchGapMinutes - 1, league))).body.error, 'FRIENDLY_CLASHES_OFFICIAL');
  const { body } = await challenge(a, bot);
  assert.deepStrictEqual([body.status, body.opponent.isBot, body.kickoffUtc], ['SCHEDULED', true, after(RULES.instantDelayMinutes).toISOString()]);
  assert.strictEqual((await challenge(c, bot)).body.error, 'FRIENDLY_CLASHES_FRIENDLY');

  // The bot gets a manager: they are not bound by it
  await transaction(pool, (db) => releaseBotFriendlies(db, bot.clubId, clock));
  assert.deepStrictEqual((await inbox(a)).scheduled, []);
  assert.strictEqual((await q("SELECT count(*)::int AS n FROM fixtures WHERE competition='FRIENDLY' AND status='SCHEDULED'"))[0].n, 0);
});

test('friendly: runs on the live server, pays nothing, and never holds up a real match', async () => {
  const sent = (await challenge(a, bot)).body;
  const live = createLive({ pool, lobbySeconds: 0, now: () => clock, log: () => {} });
  clock = new Date(sent.kickoffUtc);
  assert.strictEqual(await live.startDue(), 1);
  assert.strictEqual((await inbox(a)).scheduled[0].score, null, 'no score is leaked while live');
  assert.strictEqual((await post(a, `/friendlies/${sent.id}/cancel`)).body.error, 'FRIENDLY_LOCKED');

  // A real match that comes due while the friendly is still on
  clock = after(1);
  await insertFixture(pool, { seasonId, competition: 'LEAGUE', leagueId, matchday: 11, home: a.clubId, away: b.clubId, kickoffUtc: clock.toISOString() });
  assert.strictEqual(await live.startDue(), 1);
  const before = await q('SELECT club_balance_cash::text AS cr FROM clubs WHERE id=$1', [a.clubId]);
  const league = live.matches.get([...live.matches.keys()].find((k) => k !== sent.fixtureId));
  live.matches.delete(String(league.fixture.id)); // finish only the friendly
  clock = after(10);
  await live.pump();
  assert.strictEqual(live.matches.size, 0);
  assert.deepStrictEqual(await q('SELECT club_balance_cash::text AS cr FROM clubs WHERE id=$1', [a.clubId]), before);
  assert.strictEqual((await inbox(a)).recent[0].fixtureId, sent.fixtureId);
  live.stop();
});
