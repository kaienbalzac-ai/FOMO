'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../server/api/app');
const { createSeason, scheduleLeagues, drawCupRound } = require('../server/src/schedule');
const { runDue, leagueTable } = require('../server/src/runner');
const { rankPrize, nextDivision, rollover } = require('../server/src/season');
const { config } = require('../shared/rules');
const { createTestPool } = require('./support/pool');

let pool, server, base, clock = new Date('2030-01-10T00:00:00Z'), first, users;
const q = async (sql, p) => (await pool.query(sql, p)).rows;
const count = async (sql, p) => Number((await q(`SELECT count(*) AS n FROM ${sql}`, p))[0].n);
const AFTER = new Date('2030-01-27T00:00:00Z');

async function register(username) {
  const res = await fetch(`${base}/auth/register`, {
    method: 'POST', body: JSON.stringify({ username, password: 'correct horse', clubName: `${username} FC`, continent: 'EUROPE' }),
  });
  assert.strictEqual(res.status, 201);
  const body = await res.json();
  const [club] = await q('SELECT id, club_balance_cash::int AS cr, current_division FROM clubs WHERE user_id=$1', [body.userId]);
  return { ...body, club };
}

test.before(async () => {
  pool = createTestPool();
  await q('TRUNCATE users, clubs, seasons CASCADE'); // this file needs an empty world; tests run one file at a time
  server = createApp({ pool, now: () => clock });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  first = await createSeason(pool, 2030, 1);
  assert.strictEqual(await scheduleLeagues(pool, first, 'EUROPE'), 1);
  await drawCupRound(pool, first, 'EUROPE');
});
test.after(async () => { server.close(); await pool.end(); });

test('new clubs take over different bot slots at once, keeping the fixtures', async () => {
  users = await Promise.all([register('season_a'), register('season_b')]);
  assert.ok(users.every((u) => u.joinedLeague));
  assert.notStrictEqual(users[0].club.id, users[1].club.id);
  assert.strictEqual(await count('clubs'), 14, 'no extra club was created');
  for (const u of users) {
    assert.strictEqual(u.club.cr, config.newClub.cr);
    assert.strictEqual(await count('fixtures WHERE home_club_id=$1 OR away_club_id=$1', [u.club.id]) >= 26, true);
    assert.strictEqual(await count('players WHERE club_id=$1', [u.club.id]), 25);
    assert.strictEqual(await count('stadium_stands WHERE user_id=$1', [u.userId]), 4);
  }
});

test('taking over a bot removes its transfer listings and closes pending offers', async () => {
  const buyer = await register('takeover_buyer');
  const candidate = (await q(
    `WITH next_bot AS (
       SELECT c.id
         FROM clubs c
         JOIN league_entries e ON e.club_id=c.id
         JOIN leagues l ON l.id=e.league_id
         JOIN seasons s ON s.id=l.season_id
        WHERE c.user_id IS NULL AND c.continent='EUROPE' AND c.current_division='DIV_TERRA'
          AND l.division='DIV_TERRA' AND s.settled_at_utc IS NULL
          AND s.starts_utc + make_interval(days => s.days) > $1
          AND NOT EXISTS (
            SELECT 1 FROM fixtures f
             WHERE f.status='LIVE' AND (f.home_club_id=c.id OR f.away_club_id=c.id)
          )
        ORDER BY (s.starts_utc <= $1) DESC, s.starts_utc DESC,
                 e.points, e.goals_for-e.goals_against, e.slot DESC
        LIMIT 1
     )
     SELECT p.id AS player_id, p.club_id
       FROM next_bot b
       JOIN players p ON p.club_id=b.id
       JOIN recruitment_market m ON m.player_id=p.id AND m.listing_type='TRANSFER_LIST'
      ORDER BY p.id LIMIT 1`,
    [clock])).at(0);
  assert.ok(candidate);
  const offerId = (await q(
    `INSERT INTO recruitment_offers(user_id,player_id,offer_type,fee_cr,wage_cr,status)
     VALUES ($1,$2,'TRANSFER',1000,100,'PENDING') RETURNING id`,
    [buyer.userId, candidate.player_id]))[0].id;

  const manager = await register('takeover_manager');
  assert.equal(manager.joinedLeague, true);
  assert.equal((await q('SELECT user_id FROM clubs WHERE id=$1', [candidate.club_id]))[0].user_id, manager.userId);
  assert.equal(await count('recruitment_market WHERE player_id=$1', [candidate.player_id]), 0);
  assert.equal((await q('SELECT status FROM recruitment_offers WHERE id=$1', [offerId]))[0].status, 'REJECTED');

  await pool.query('DELETE FROM users WHERE id=ANY($1::uuid[])', [[buyer.userId, manager.userId]]);
});

test('rank prizes: listed ranks exact, the rest in between; moves follow the approved ranks', () => {
  assert.deepStrictEqual([1, 4, 7, 14].map((r) => rankPrize('DIV_TERRA', r)), [800000, 575000, 350000, 150000]);
  for (let r = 2; r <= 14; r++) assert.ok(rankPrize('DIV_APEX', r) < rankPrize('DIV_APEX', r - 1));
  assert.deepStrictEqual([1, 2, 3].map((r) => nextDivision('DIV_TERRA', r)), ['DIV_ALLOY', 'DIV_ALLOY', 'DIV_TERRA']);
  assert.deepStrictEqual([12, 13].map((r) => nextDivision('DIV_ALLOY', r)), ['DIV_ALLOY', 'DIV_TERRA']);
  assert.strictEqual(nextDivision('DIV_APEX', 1), 'DIV_APEX');
});

test('no rollover while matches are outstanding', async () => {
  assert.deepStrictEqual(await rollover(pool, AFTER), []);
});

test('rollover pays once, promotes, and opens the next season', async () => {
  assert.deepStrictEqual((await runDue(pool, AFTER)).failed, []);
  const [{ id: league }] = await q('SELECT id FROM leagues WHERE season_id=$1', [first]);
  // decide the table: season_a wins the group
  await q('UPDATE league_entries SET points = CASE WHEN club_id=$2 THEN 999 ELSE points END WHERE league_id=$1', [league, users[0].club.id]);
  const table = await leagueTable(pool, league);
  const before = await q('SELECT id, club_balance_cash::int AS cr FROM clubs WHERE user_id IS NOT NULL');

  const [a, b] = await Promise.all([rollover(pool, AFTER), rollover(pool, AFTER)]);
  assert.strictEqual(a.length + b.length, 1);
  assert.deepStrictEqual(await rollover(pool, AFTER), []);

  assert.strictEqual(await count('season_results WHERE season_id=$1', [first]), 14);
  for (const u of users) {
    const rank = table.findIndex((r) => r.club_id === u.club.id) + 1;
    const [now] = await q('SELECT club_balance_cash::int AS cr, current_division FROM clubs WHERE id=$1', [u.club.id]);
    assert.strictEqual(now.cr - before.find((c) => c.id === u.club.id).cr, rankPrize('DIV_TERRA', rank));
    assert.strictEqual(now.current_division, nextDivision('DIV_TERRA', rank));
  }
  assert.strictEqual(await count("cr_ledger WHERE reason='RANK_PRIZE'"), 2);

  const [next] = await q('SELECT id, number, starts_utc FROM seasons ORDER BY starts_utc DESC LIMIT 1');
  assert.deepStrictEqual([next.number, next.starts_utc.toISOString()], [2, '2030-01-29T00:00:00.000Z']);
  const europe = await q("SELECT division FROM leagues WHERE season_id=$1 AND continent='EUROPE' ORDER BY division", [next.id]);
  assert.deepStrictEqual(europe.map((l) => l.division), ['DIV_ALLOY', 'DIV_TERRA']);
  assert.strictEqual(await count('leagues WHERE season_id=$1', [next.id]), 7);
  assert.strictEqual(await count('league_entries WHERE season_id=$1 AND club_id=$2', [next.id, users[0].club.id]), 1);
});

test('bots are reused: the bot count stays bounded over several seasons', async () => {
  const bots = () => count('clubs WHERE user_id IS NULL');
  const sizes = [];
  for (const at of ['2030-02-25', '2030-03-25', '2030-04-22']) {
    const when = new Date(`${at}T00:00:00Z`);
    const skipMatches = () => q("UPDATE fixtures SET status='VOID' WHERE status='SCHEDULED'");
    await skipMatches();
    const early = await rollover(pool, when); // draws playoffs, if any, before settling
    await skipMatches();
    assert.strictEqual(early.length + (await rollover(pool, when)).length, 1);
    sizes.push(await bots());
  }
  assert.ok(sizes[2] <= 6 * 14 + 2 * 14, sizes.join());
  const short = await q('SELECT league_id FROM league_entries GROUP BY league_id HAVING count(*) <> 14');
  assert.strictEqual(short.length, 0);
});

test('after season 13 the next season starts on 1 January', async () => {
  await q("UPDATE fixtures SET status='VOID' WHERE status='SCHEDULED'");
  await q('UPDATE seasons SET settled_at_utc=now() WHERE settled_at_utc IS NULL');
  const last = await createSeason(pool, 2031, 13);
  await q('UPDATE seasons SET settled_at_utc=now() WHERE id=$1', [last]);
  await rollover(pool, new Date('2031-12-31T00:00:00Z'));
  const [s] = await q('SELECT year, number, starts_utc FROM seasons ORDER BY starts_utc DESC LIMIT 1');
  assert.deepStrictEqual([s.year, s.number, s.starts_utc.toISOString()], [2032, 1, '2032-01-01T00:00:00.000Z']);
});
