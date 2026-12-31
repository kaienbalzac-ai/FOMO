'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { answersFor, silence } = require('../shared/talks');
const { createApp } = require('../server/api/app');
const { insertFixture, createSeason } = require('../server/src/schedule');
const { runDue } = require('../server/src/runner');
const { seedClub } = require('../server/src/squad');
const { dailyTalks } = require('../server/src/talks');
const { config } = require('../shared/rules');
const { createTestPool } = require('./support/pool');

const DAY = 86400000;
let clock = new Date('2023-03-02T12:00:00Z'), pool, server, base, a, bot, seasonId, leagueId, saved;
const q = async (sql, p) => (await pool.query(sql, p)).rows;
const call = async (method, url, body) => {
  const res = await fetch(base + url, { method, headers: { authorization: `Bearer ${a?.token}` }, body: body && JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
};
const player = async (id) => (await q('SELECT id, name, morale::float, wage_cr::int AS wage, contract_months AS months, club_id FROM players WHERE id=$1', [id]))[0];
const put = async (kind, playerId, data, hours = 24) => (await q('INSERT INTO player_talks(club_id, player_id, kind, data, opened_at_utc, expires_at_utc) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id',
  [a.clubId, playerId, kind, JSON.stringify(data), clock.toISOString(), new Date(clock.getTime() + hours * 3600000).toISOString()]))[0].id;

test.before(async () => {
  saved = structuredClone(config.talks);
  pool = createTestPool();
  server = createApp({ pool, now: () => clock });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  a = (await call('POST', '/auth/register', { username: 'talker', password: 'correct horse', clubName: 'Talker FC', continent: 'AFRICA' })).body;
  a.clubId = (await q('SELECT id FROM clubs WHERE user_id=$1', [a.userId]))[0].id;
  bot = (await q("INSERT INTO clubs(name, continent, club_balance_cash) VALUES ('Rich Bot','AFRICA',900000000) RETURNING id"))[0].id;
  await seedClub(pool, bot);
  seasonId = await createSeason(pool, 2023, 3);
  [{ id: leagueId }] = await q("INSERT INTO leagues(season_id, continent, division, group_no) VALUES ($1,'AFRICA','DIV_TERRA',1) RETURNING id", [seasonId]);
  for (const [i, id] of [a.clubId, bot].entries()) await q("INSERT INTO league_entries(league_id, season_id, continent, club_id, slot) VALUES ($1,$2,'AFRICA',$3,$4)", [leagueId, seasonId, id, i + 1]);
});
test.after(async () => {
  Object.assign(config.talks, saved);
  const old = 'SELECT id FROM fixtures WHERE season_id=$1';
  for (const t of ['player_match_stats', 'club_match_stats', 'player_shots', 'match_highlights', 'match_events', 'match_inputs', 'match_lineups', 'match_rewards', 'matches']) await q(`DELETE FROM ${t} WHERE fixture_id IN (${old})`, [seasonId]);
  await q('DELETE FROM fixtures WHERE season_id=$1', [seasonId]);
  for (const t of ['league_entries', 'leagues']) await q(`DELETE FROM ${t} WHERE season_id=$1`, [seasonId]);
  await q('DELETE FROM seasons WHERE id=$1', [seasonId]);
  await q('DELETE FROM player_talks');
  server.close();
  await pool.end();
});

test('answers: temper changes how hard a no lands', () => {
  const p = { wageCr: 100, personality: 'LOYAL' }, talk = { kind: 'RAISE', data: { pct: 20 } };
  const no = (personality) => answersFor(talk, { ...p, personality }).find((x) => x.id === 'NO').morale;
  assert.ok(no('FIERY') < no('PROFESSIONAL') && no('PROFESSIONAL') < no('LOYAL') && no('LOYAL') < 0);
  assert.equal(answersFor(talk, p)[0].wageCr, 120);
  assert.ok(silence({ personality: 'CALM' }) < 0);
});

test('players speak up only after five matches, at most once a day, for real reasons', async () => {
  config.talks.chancePerDay = 1;
  await dailyTalks(pool, clock);
  assert.deepEqual((await call('GET', '/talks')).body.open, []);
  for (let i = 0; i < 5; i++) {
    clock = new Date(clock.getTime() + DAY);
    await insertFixture(pool, { seasonId, competition: 'LEAGUE', leagueId, matchday: i + 1, home: i % 2 ? bot : a.clubId, away: i % 2 ? a.clubId : bot, kickoffUtc: clock.toISOString() }).catch(() => insertFixture(pool, { seasonId, competition: 'PLAYOFF', matchday: i + 1, home: a.clubId, away: bot, kickoffUtc: clock.toISOString() }));
  }
  assert.deepEqual((await runDue(pool, clock)).failed, []);
  clock = new Date(clock.getTime() + 3600000);
  await dailyTalks(pool, clock); await dailyTalks(pool, clock);
  const { open } = (await call('GET', '/talks')).body;
  assert.equal(open.length, 1);
  assert.ok(open[0].answers.length === 3 && new Date(open[0].expiresAtUtc) > clock);
  assert.ok((await call('GET', '/inbox')).body.messages.some((m) => m.kind === 'TALK' && m.data.player === open[0].player.name));
  if (open[0].kind === 'BENCHED') assert.equal((await q('SELECT 1 FROM player_match_stats WHERE player_id=$1', [open[0].player.id])).length, 0);
  await q('DELETE FROM player_talks');
});

test('a raise and a contract change the wage; a second answer is refused', async () => {
  const [p] = await q('SELECT id FROM players WHERE club_id=$1 ORDER BY id LIMIT 1', [a.clubId]), before = await player(p.id);
  const id = await put('RAISE', p.id, { pct: 20, apps: 5, rating: 7.2, goals: 1 });
  assert.equal((await call('POST', `/talks/${id}`, { answer: 'MAYBE' })).body.error, 'BAD_ANSWER');
  assert.equal((await call('POST', `/talks/${id}`, { answer: 'YES' })).status, 200);
  const after = await player(p.id);
  assert.equal(after.wage, Math.ceil(before.wage * 1.2));
  assert.ok(after.morale > before.morale);
  assert.equal((await call('POST', `/talks/${id}`, { answer: 'YES' })).body.error, 'TALK_OVER');
  const c = await put('CONTRACT', p.id, { months: 24, pct: 5 });
  await call('POST', `/talks/${c}`, { answer: 'YES' });
  assert.equal((await player(p.id)).months, before.months + 24);
});

test('silence hurts, and so does a broken promise', async () => {
  const two = await q('SELECT id FROM players WHERE club_id=$1 ORDER BY id DESC LIMIT 2', [a.clubId]);
  // The same start every time: an earlier test may have left one of them so low that a few quiet days lift him again
  await q('UPDATE players SET morale=65, morale_date=$2 WHERE id = ANY($1::uuid[])', [two.map((p) => p.id), clock.toISOString().slice(0, 10)]);
  await put('RAISE', two[0].id, { pct: 10, apps: 5, rating: 7, goals: 0 }, 1);
  const id = await put('BENCHED', two[1].id, { matches: 5 }, 24);
  await call('POST', `/talks/${id}`, { answer: 'PROMISE' });
  const [m0, m1] = [(await player(two[0].id)).morale, (await player(two[1].id)).morale];
  clock = new Date(clock.getTime() + (config.talks.promise.days * 24 + 1) * 3600000);
  config.talks.chancePerDay = 0;
  await dailyTalks(pool, clock);
  assert.ok((await player(two[0].id)).morale < m0);
  assert.ok((await player(two[1].id)).morale < m1 - 10);
  assert.equal((await call('GET', '/talks')).body.past.find((t) => t.player.id === two[0].id).answer, 'NONE');
  assert.ok((await call('GET', '/inbox')).body.messages.some((m) => m.kind === 'PROMISE' && !m.data.kept));
});

test('selling to a club that came for him moves the player and the money', async () => {
  const [p] = await q("SELECT id FROM players WHERE club_id=$1 AND position='CM' ORDER BY id LIMIT 1", [a.clubId]);
  const cash = async () => (await q('SELECT club_balance_cash::int AS n FROM clubs WHERE id=$1', [a.clubId]))[0].n, before = await cash();
  const id = await put('OFFER', p.id, { clubId: bot, club: 'Rich Bot', feeCr: 123400 });
  assert.equal((await call('POST', `/talks/${id}`, { answer: 'SELL' })).body.result.feeCr, 123400);
  assert.equal((await player(p.id)).club_id, bot);
  assert.equal(await cash(), before + 123400);
});
