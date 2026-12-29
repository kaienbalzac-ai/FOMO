'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../shared/reputation');
const { playerTitle } = require('../shared/playerTitles');
const { createApp } = require('../server/api/app');
const { insertFixture, createSeason } = require('../server/src/schedule');
const { runDue } = require('../server/src/runner');
const { seedClub } = require('../server/src/squad');
const { config } = require('../shared/rules');
const { createTestPool } = require('./support/pool');

const all = (n) => [n, n, n, n];

test('reputation: stadium, division and results add up to 100', () => {
  assert.equal(R.reputationOf({ levels: all(1), tier: 5, prestige: 5 }), 5);
  assert.equal(R.reputationOf({ levels: all(5), tier: 1, prestige: 45 }), 100);
  assert.deepEqual([R.rankOf(0), R.rankOf(100)], ['Local', 'Legendary']);
});

test('crowd: a big stadium needs a big name', () => {
  assert.ok(R.fillFor(5, all(1)) >= 0.7, 'a new club fills most of its small ground');
  for (const level of [2, 3, 4, 5]) {
    assert.ok(R.fillFor(5, all(level)) < 0.45, `an unknown club at level ${level}`);
    const known = R.RULES.fillsStadium[level - 1];
    assert.ok(R.fillFor(known, all(level)) >= 0.7 && R.fillFor(known + 20, all(level)) === 1);
  }
  // Building bigger must never bring fewer people, or nobody would
  const capacity = (n) => config.stadium.levels[n - 1].capacity;
  for (const prestige of [0, 5, 20, 45]) for (const tier of [5, 3, 1]) for (const n of [1, 2, 3, 4]) {
    const people = (k) => capacity(k) * R.fillFor(R.reputationOf({ levels: all(k), tier, prestige }), all(k));
    assert.ok(people(n + 1) > people(n), `level ${n + 1}, tier ${tier}, prestige ${prestige}`);
  }
});

test('estimates move a little, stay in range, and are the same for the same match', () => {
  const values = Array.from({ length: 400 }, (_, i) => R.around(1000, 0.2, i, 'x'));
  assert.ok(Math.min(...values) >= 800 && Math.max(...values) <= 1200 && Math.max(...values) - Math.min(...values) > 300);
  assert.equal(R.around(1000, 0.2, 7, 'x'), values[7]);
  assert.ok(R.fansGained(80, 'win') > R.fansGained(10, 'win') && R.fansGained(10, 'win') > R.fansGained(10, 'loss'));
  assert.equal(R.fansGained(40, 'win', 0, true), 2 * R.fansGained(40, 'win'));
});

test('sponsors: more places and richer names as the club grows', () => {
  assert.deepEqual([R.slotsFor(5), R.slotsFor(20), R.slotsFor(100)], [2, 3, 6]);
  assert.equal(new Set(R.SPONSORS.map((s) => s.id)).size, R.SPONSORS.length);
  for (const n of R.SLOTS) assert.ok(R.SPONSORS.filter((s) => s.reputation <= n).length >= R.slotsFor(n), 'a sponsor for every place');
});

test('titles: earned by playing well, and by awards above all', () => {
  const season = { apps: 10, goals: 1, assists: 0, rating: 6.7 };
  assert.equal(playerTitle({ age: 18, position: 'CM', season }), 'Wonderkid');
  assert.equal(playerTitle({ age: 21, position: 'CM', season }), 'Rising Star');
  assert.equal(playerTitle({ age: 27, position: 'ST', season: { ...season, goals: 8 } }), 'The Finisher');
  assert.equal(playerTitle({ age: 27, position: 'ST', season, awards: ['Top Scorer (20)', 'FOMO Golden Ball'] }), 'The Chosen One');
  assert.equal(playerTitle({ age: 27, position: 'CM', season }), null);
  assert.equal(playerTitle({ age: 18, position: 'CM', season: { ...season, apps: 2 } }), null);
});

// --- with a database ---------------------------------------------------------
let clock = new Date('2024-03-10T12:00:00Z'), pool, server, base, a, b, bot, seasonId, leagueId;
const q = async (sql, p) => (await pool.query(sql, p)).rows;
const call = async (user, method, url, body) => {
  const res = await fetch(base + url, { method, headers: user ? { authorization: `Bearer ${user.token}` } : {}, body: body && JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
};
async function register(name) {
  const { body } = await call(null, 'POST', '/auth/register', { username: name, password: 'correct horse', clubName: `${name} FC`, continent: 'AFRICA' });
  return { ...body, clubId: (await q('SELECT id FROM clubs WHERE user_id=$1', [body.userId]))[0].id };
}
let day = 0;
const play = async (competition, home, away) => {
  clock = new Date(clock.getTime() + 3600000);
  const id = await insertFixture(pool, { seasonId: competition === 'FRIENDLY' ? null : seasonId, competition, leagueId: competition === 'LEAGUE' ? leagueId : null, matchday: competition === 'FRIENDLY' ? null : ++day, home, away, kickoffUtc: clock.toISOString() });
  assert.deepEqual((await runDue(pool, clock)).failed, []);
  return id;
};
const club = async (user) => (await q('SELECT club_balance_cash::int AS cr, fans::int, prestige::float FROM clubs WHERE id=$1', [user.clubId]))[0];

test.before(async () => {
  pool = createTestPool();
  server = createApp({ pool, now: () => clock });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  a = await register('famous_a'); b = await register('famous_b');
  bot = (await q("INSERT INTO clubs(name, continent) VALUES ('Famous Bot','AFRICA') RETURNING id"))[0].id;
  await seedClub(pool, bot);
  seasonId = await createSeason(pool, 2024, 3);
  [{ id: leagueId }] = await q("INSERT INTO leagues(season_id, continent, division, group_no) VALUES ($1,'AFRICA','DIV_TERRA',1) RETURNING id", [seasonId]);
  for (const [i, id] of [a.clubId, b.clubId, bot].entries()) await q("INSERT INTO league_entries(league_id, season_id, continent, club_id, slot) VALUES ($1,$2,'AFRICA',$3,$4)", [leagueId, seasonId, id, i + 1]);
});
test.after(async () => {
  const old = "SELECT id FROM fixtures WHERE (competition='FRIENDLY' AND kickoff_utc < '2025-01-01') OR season_id=$1";
  for (const t of ['player_match_stats', 'club_match_stats', 'player_shots', 'match_highlights', 'match_events', 'match_inputs', 'match_lineups', 'match_rewards', 'matches']) await q(`DELETE FROM ${t} WHERE fixture_id IN (${old})`, [seasonId]);
  await q(`DELETE FROM fixtures WHERE id IN (${old})`, [seasonId]);
  for (const t of ['league_entries', 'leagues']) await q(`DELETE FROM ${t} WHERE season_id=$1`, [seasonId]);
  await q('DELETE FROM seasons WHERE id=$1', [seasonId]);
  server.close();
  await pool.end();
});

test('a league match brings tickets, jerseys, sponsors, fans and reputation', async () => {
  assert.equal((await call(a, 'POST', '/sponsorship/contracts/activate', { slot: 1, sponsorId: 'northstar' })).status, 200);
  assert.equal((await call(a, 'POST', '/sponsorship/contracts/activate', { slot: 3, sponsorId: 'union' })).body.error, 'REPUTATION_TOO_LOW');
  assert.equal((await call(a, 'POST', '/sponsorship/contracts/activate', { slot: 2, sponsorId: 'kaplix' })).body.error, 'REPUTATION_TOO_LOW');
  const before = await club(a), view = (await call(a, 'GET', '/club/reputation')).body;
  assert.deepEqual([view.reputation, view.rank, view.slots.open, view.levels.length], [5, 'Local', 2, 5]);
  const id = await play('LEAGUE', a.clubId, bot), after = await club(a);
  const [r] = await q('SELECT match_cr::int, ticket_cr::int, prize_cr::int, jersey_cr::int, sponsor_cr::int, tv_cr::int, fans_gained, attendance FROM match_rewards WHERE fixture_id=$1 AND club_id=$2', [id, a.clubId]);
  assert.ok(r.ticket_cr >= view.homeMatch.ticketsCr[0] - 100 && r.ticket_cr <= view.homeMatch.ticketsCr[1] + 100);
  assert.ok(r.jersey_cr > 0 && r.sponsor_cr >= 1500 && r.fans_gained > 0);
  assert.equal(after.cr - before.cr, r.match_cr + r.ticket_cr + r.prize_cr + r.jersey_cr + r.sponsor_cr + r.tv_cr);
  assert.equal(after.fans - before.fans, r.fans_gained);
  assert.notEqual(after.prestige, before.prestige);
});

test('friendlies: XP five times a day and experience for the players, but no money and no fans', async () => {
  const before = await club(a), xp = async () => (await q("SELECT COALESCE(sum(amount),0)::int AS n, count(*)::int AS c FROM xp_ledger WHERE user_id=$1 AND source='FRIENDLY'", [a.userId]))[0];
  for (let i = 0; i < config.friendlies.paidPerDay + 1; i++) await play('FRIENDLY', a.clubId, bot);
  const { n, c } = await xp();
  assert.equal(c, config.friendlies.paidPerDay);
  assert.ok(n >= 30 * c && n <= 60 * c);
  assert.deepEqual(await club(a), before);
  assert.ok((await q('SELECT max(experience)::int AS n FROM players WHERE club_id=$1', [a.clubId]))[0].n >= config.friendlies.playerExperience);
});

test('rivals: three meetings of two real managers make a derby', async () => {
  for (let i = 0; i < 3; i++) await play('FRIENDLY', a.clubId, b.clubId);
  const mine = (await call(a, 'GET', '/club/rivals')).body.rivals, theirs = (await call(b, 'GET', '/club/rivals')).body.rivals;
  assert.deepEqual([mine.length, mine[0].played, mine[0].derby], [1, 3, true]);
  assert.deepEqual([mine[0].won, mine[0].lost, mine[0].goalsFor], [theirs[0].lost, theirs[0].won, theirs[0].goalsAgainst]);
  const fans = async (home, away) => { const id = await play('LEAGUE', home, away); return (await q('SELECT fans_gained AS n, club_id FROM match_rewards WHERE fixture_id=$1', [id])).reduce((t, r) => t + r.n, 0); };
  assert.ok(await fans(a.clubId, b.clubId) > 300, 'twice the fans');
});
