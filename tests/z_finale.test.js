'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createSeason, scheduleLeagues } = require('../server/src/schedule');
const { runDue } = require('../server/src/runner');
const { rollover, pairPlayoffs, rankPrize } = require('../server/src/season');
const { payStreakLeaderboard } = require('../server/src/leaderboard');
const { drawUlc } = require('../server/src/ulc');
const { claimDaily } = require('../server/src/claims');
const { seedClub } = require('../server/src/squad');
const { config } = require('../shared/rules');
const { createTestPool } = require('./support/pool');

let pool, serial = 0;
const q = async (sql, p) => (await pool.query(sql, p)).rows;
const count = async (sql, p) => Number((await q(`SELECT count(*) AS n FROM ${sql}`, p))[0].n);
const wipe = () => q('TRUNCATE users, clubs, seasons CASCADE');
const at = (s) => new Date(`${s}Z`);

async function human(continent, division = 'DIV_TERRA', { squad = false, since = null } = {}) {
  const name = `finale_${++serial}`;
  const [{ id: userId }] = await q('INSERT INTO users(username) VALUES ($1) RETURNING id', [name]);
  const [{ id: clubId }] = await q(
    'INSERT INTO clubs(user_id, name, continent, current_division, club_balance_cash, managed_since_utc) VALUES ($1,$2,$3,$4,0,$5) RETURNING id',
    [userId, name, continent, division, since]);
  if (squad) await seedClub(pool, clubId);
  return { userId, clubId };
}

test.before(async () => { pool = createTestPool(); });
test.beforeEach(wipe);
test.after(async () => { await wipe(); await pool.end(); });

test('playoff pairing: worst upper meets best lower, spare clubs stay put', () => {
  const row = (club_id, points) => ({ club_id, points, goals_for: 0, goals_against: 0 });
  const ties = pairPlayoffs([row('u1', 20), row('u2', 11)], [row('l1', 40), row('l2', 55), row('l3', 33)]);
  assert.deepStrictEqual(ties.map((t) => [t.upper.club_id, t.lower.club_id]), [['u2', 'l2'], ['u1', 'l1']]);
  assert.deepStrictEqual(pairPlayoffs([], [row('l1', 1)]), []);
});

test('day 27: playoffs are played, the winner takes the upper place, then the season settles', async () => {
  const divisions = config.pyramid.divisions.map((d) => d.id);
  const people = [];
  for (const d of divisions) people.push(await human('ASIA', d, { squad: true }));
  const late = await human('ASIA', 'DIV_TERRA', { since: '2040-01-27T00:00:00Z' });
  const season = await createSeason(pool, 2040, 1);
  assert.strictEqual(await scheduleLeagues(pool, season, 'ASIA'), 5);
  // decide the tables without playing 26 days
  await q('UPDATE league_entries SET points = 100 - slot');
  // the late joiner trades points with the bottom club, so it can never be drawn into a playoff
  await q(`UPDATE league_entries e SET points = CASE WHEN e.club_id = x.club_id THEN 100 - 14 ELSE 100 - x.slot END
             FROM league_entries x WHERE x.club_id = $1 AND x.league_id = e.league_id AND (e.club_id = x.club_id OR e.slot = 14)`, [late.clubId]);
  await q("UPDATE fixtures SET status='VOID'");

  assert.deepStrictEqual(await rollover(pool, at('2040-01-26T23:59:00')), []);
  assert.strictEqual(await count("fixtures WHERE competition='PLAYOFF'"), 0);
  assert.deepStrictEqual(await rollover(pool, at('2040-01-27T00:00:00')), []);
  const ties = await q(
    `SELECT f.matchday, f.kickoff_utc, f.home_club_id, f.away_club_id, t.upper_club_id, t.lower_club_id,
            u.points AS upper_points, l.points AS lower_points
       FROM playoff_ties t JOIN fixtures f ON f.id=t.fixture_id
       JOIN league_entries u ON u.club_id=t.upper_club_id JOIN league_entries l ON l.club_id=t.lower_club_id`);
  assert.strictEqual(ties.length, 4);
  for (const t of ties) {
    // points were set so that 12th has 88 and 3rd has 97
    assert.deepStrictEqual([t.matchday, t.upper_points, t.lower_points], [27, 88, 97]);
    assert.deepStrictEqual([t.home_club_id, t.away_club_id], [t.lower_club_id, t.upper_club_id]);
    assert.strictEqual(t.kickoff_utc.toISOString(), '2040-01-27T11:00:00.000Z');
  }
  assert.deepStrictEqual((await runDue(pool, at('2040-01-27T12:00:00'))).failed, []);
  assert.strictEqual(await count("matches WHERE winner_club_id IS NOT NULL"), 4);
  assert.strictEqual((await rollover(pool, at('2040-01-27T12:05:00'))).length, 1);

  const results = new Map((await q('SELECT * FROM season_results WHERE season_id=$1', [season])).map((r) => [r.club_id, r]));
  for (const t of await q('SELECT t.*, m.winner_club_id FROM playoff_ties t JOIN matches m ON m.fixture_id=t.fixture_id')) {
    const up = results.get(t.upper_club_id), low = results.get(t.lower_club_id);
    const swapped = t.winner_club_id === t.lower_club_id;
    assert.strictEqual(low.division_to, swapped ? up.division_from : low.division_from);
    assert.strictEqual(up.division_to, swapped ? low.division_from : up.division_from);
  }
  assert.strictEqual(results.get(late.clubId).prize_cr, '0', 'joined after the last match: no rank prize');
  assert.strictEqual(results.get(late.clubId).matches_managed, 0);
});

test('rank prizes need 5 matches in charge', async () => {
  const four = await human('ASIA'), five = await human('ASIA');
  const season = await createSeason(pool, 2040, 2);
  await scheduleLeagues(pool, season, 'ASIA');
  await q("UPDATE fixtures SET status='VOID'");
  for (const [who, n] of [[four, 4], [five, 5]]) {
    await q('UPDATE clubs SET managed_since_utc=$2 WHERE id=$1', [who.clubId, '2040-01-29T00:00:00Z']);
    await q(`UPDATE fixtures SET status='FINISHED' WHERE id IN (SELECT id FROM fixtures WHERE status='VOID'
       AND (home_club_id=$1 OR away_club_id=$1) AND home_club_id<>$2 AND away_club_id<>$2 ORDER BY id LIMIT ${n})`,
    [who.clubId, who === four ? five.clubId : four.clubId]);
  }
  await rollover(pool, at('2040-02-25T00:00:00'));
  const rows = await q('SELECT club_id, rank, prize_cr, matches_managed FROM season_results WHERE club_id IN ($1,$2)', [four.clubId, five.clubId]);
  const of = (c) => rows.find((r) => r.club_id === c.clubId);
  assert.deepStrictEqual([of(four).matches_managed, Number(of(four).prize_cr)], [4, 0]);
  assert.deepStrictEqual([of(five).matches_managed, Number(of(five).prize_cr)], [5, rankPrize('DIV_TERRA', of(five).rank)]);
});

test('day 28 streak leaderboard: live streaks only, bought freeze loses CR only, paid once', async () => {
  const season = await createSeason(pool, 2040, 1); // day 27 = 27 Jan, day 28 = 28 Jan
  const top = await human('ASIA'), bought = await human('ASIA'), covered = await human('ASIA'), broken = await human('ASIA');
  const claim = (who, date, streak, usedBought, freezes) => q(
    `INSERT INTO daily_claims(user_id, claim_date, claim_type, streak_after, used_bought, freezes_after)
     VALUES ($1,$2,'LOGIN',$3,$4,$5)`, [who.userId, date, streak, usedBought, freezes]);
  await claim(top, '2040-01-27', 89, false, 0);
  await claim(top, '2040-01-28', 90, false, 0);
  await claim(top, '2040-01-29', 91, false, 0); // next season: must not count
  await claim(bought, '2040-01-28', 80, true, 0);
  await claim(covered, '2040-01-27', 70, false, 1);
  await claim(broken, '2040-01-27', 500, false, 0);
  await q('UPDATE users SET freezes_earned=5 WHERE id=$1', [bought.userId]);

  assert.strictEqual(await payStreakLeaderboard(pool, season, at('2040-01-28T23:59:00')), false);
  const runs = await Promise.all([1, 2].map(() => payStreakLeaderboard(pool, season, at('2040-01-29T00:01:00'))));
  assert.deepStrictEqual(runs.sort(), [false, true]);
  const paid = await q('SELECT user_id, rank, streak, cr FROM streak_payouts ORDER BY rank');
  assert.deepStrictEqual(paid.map((p) => [p.user_id, p.streak, Number(p.cr)]),
    [[top.userId, 90, 2500000], [bought.userId, 80, 0], [covered.userId, 70, 1000000]]);
  assert.strictEqual(await count("user_cosmetics WHERE user_id=$1 AND cosmetic='VIOLET_BADGE'", [bought.userId]), 1);
  assert.strictEqual((await q('SELECT freezes_earned AS f FROM users WHERE id=$1', [top.userId]))[0].f, 2);
  assert.strictEqual(await count("cr_ledger WHERE club_id=$1", [bought.clubId]), 0, 'no CR through overflow either');
});

test('a daily claim records the streak state the leaderboard reads', async () => {
  const u = await human('ASIA');
  await claimDaily(pool, u.userId, 'k1', 'cr', at('2040-03-03T10:00:00'));
  const [row] = await q("SELECT streak_after, used_bought, freezes_after FROM daily_claims WHERE claim_type='LOGIN'");
  assert.deepStrictEqual([row.streak_after, row.used_bought, row.freezes_after], [1, false, 0]);
});

// A settled season whose Apex tables hold `perContinent` human clubs each
async function apexHistory(perContinent) {
  const previous = await createSeason(pool, 2041, 1);
  const clubs = [];
  for (const [continent, n] of Object.entries(perContinent)) {
    const [{ id: league }] = await q(
      "INSERT INTO leagues(season_id, continent, division, group_no) VALUES ($1,$2,'DIV_APEX',1) RETURNING id", [previous, continent]);
    for (let rank = 1; rank <= n; rank++) {
      const c = await human(continent, 'DIV_APEX', { squad: true });
      await q('INSERT INTO league_entries(league_id, season_id, continent, club_id, slot, points) VALUES ($1,$2,$3,$4,$5,$6)',
        [league, previous, continent, c.clubId, rank, 60 - rank]);
      await q("INSERT INTO season_results(season_id, club_id, rank, division_from, division_to, prize_cr) VALUES ($1,$2,$3,'DIV_APEX','DIV_APEX',0)",
        [previous, c.clubId, rank]);
      clubs.push({ ...c, continent, rank });
    }
  }
  await q('UPDATE seasons SET settled_at_utc=$2 WHERE id=$1', [previous, '2041-01-27T00:00:00Z']);
  return { season: await createSeason(pool, 2041, 2), clubs };
}
const ALL = Object.fromEntries(config.continents.map((c) => [c.id, 5]));

test('ULC: top 4 per continent, groups then knockout to one champion, every prize paid once', async () => {
  const { season, clubs } = await apexHistory(ALL);
  assert.deepStrictEqual((await Promise.all([drawUlc(pool, season), drawUlc(pool, season)])).sort(), [0, 24]);
  const entries = await q('SELECT club_id, group_no FROM ulc_entries');
  assert.strictEqual(entries.length, 24);
  for (const e of entries) assert.ok(clubs.find((c) => c.clubId === e.club_id).rank <= 4);
  for (let g = 1; g <= 6; g++) {
    const inGroup = entries.filter((e) => e.group_no === g).map((e) => clubs.find((c) => c.clubId === e.club_id).continent);
    assert.strictEqual(new Set(inGroup).size, 4);
  }
  assert.strictEqual(await count('fixtures'), 36);

  const run = await runDue(pool, at('2041-02-25T18:00:00')); // day 28 of the season
  assert.deepStrictEqual(run.failed, []);
  assert.strictEqual(run.played.length, 36 + 4 + 2 + 1);
  const days = await q('SELECT u.stage, f.matchday FROM ulc_fixtures u JOIN fixtures f ON f.id=u.fixture_id GROUP BY 1,2 ORDER BY 2');
  assert.deepStrictEqual(days.map((d) => `${d.stage}${d.matchday}`), ['GROUP15', 'GROUP17', 'GROUP19', 'QF22', 'SF25', 'FINAL28']);
  const prizes = await q("SELECT amount::int AS a, count(*)::int AS n FROM cr_ledger WHERE reason='ULC_PRIZE' GROUP BY 1 ORDER BY 1 DESC");
  assert.deepStrictEqual(prizes.map((p) => [p.a, p.n]),
    [[10000000, 1], [5000000, 1], [2500000, 2], [1200000, 4], [400000, 16]]);
  const wins = await count("matches m JOIN fixtures f ON f.id=m.fixture_id WHERE m.winner_club_id IS NOT NULL AND f.competition='ULC'");
  assert.strictEqual(await count('match_rewards WHERE xp=450'), wins);
});

test('ULC short field: 10 entrants play a knockout of 8; 7 entrants play nothing', async () => {
  const ten = await apexHistory({ ASIA: 4, EUROPE: 4, AFRICA: 2 });
  assert.strictEqual(await drawUlc(pool, ten.season), 8);
  assert.strictEqual((await runDue(pool, at('2041-02-25T18:00:00'))).played.length, 7);
  assert.strictEqual(await count("cr_ledger WHERE reason='ULC_PRIZE'"), 8);
  await wipe();
  const seven = await apexHistory({ ASIA: 4, EUROPE: 3 });
  assert.strictEqual(await drawUlc(pool, seven.season), 0);
});
