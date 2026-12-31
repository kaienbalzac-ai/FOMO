'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { createApp } = require('../server/api/app');
const { runDue, prepareFixture } = require('../server/src/runner');
const { seedClub } = require('../server/src/squad');
const ranked = require('../server/src/ranked');
const L = require('../shared/ranked');
const { config } = require('../shared/rules');
const { createTestPool } = require('./support/pool');

const R = config.ranked, SECOND = 1000, DAY = 86400000;
let clock = new Date('2031-02-03T10:00:00Z'), pool, server, base, a, b, c;
const q = async (sql, p) => (await pool.query(sql, p)).rows;
const call = async (user, method, url) => { const res = await fetch(base + url, { method, headers: { authorization: `Bearer ${user?.token}` } }); return { status: res.status, body: await res.json() }; };
const register = async (name) => {
  const res = await fetch(`${base}/auth/register`, { method: 'POST', body: JSON.stringify({ username: name, password: 'correct horse', clubName: `${name} FC`, continent: 'ASIA', countryCode: 'MY' }) }), body = await res.json();
  return { ...body, clubId: (await q('SELECT id FROM clubs WHERE user_id=$1', [body.userId]))[0].id };
};
const wait = (seconds) => { clock = new Date(clock.getTime() + seconds * SECOND); };
const setRp = async (who, rp) => { const s = await ranked.seasonAt(pool, clock); await q('INSERT INTO ranked_profiles(season_id, club_id, rp, peak_rp, reached_at_utc) VALUES ($1,$2,$3,$3,$4) ON CONFLICT (season_id, club_id) DO UPDATE SET rp=$3', [s.id, who.clubId, rp, clock.toISOString()]); };
const playAll = async () => { const r = await runDue(pool, clock); assert.deepEqual(r.failed, []); wait(1800); };

test.before(async () => {
  pool = createTestPool();
  server = createApp({ pool, now: () => clock });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  a = await register('rank_a'); b = await register('rank_b'); c = await register('rank_c');
  await q("UPDATE fixtures SET kickoff_utc = kickoff_utc + interval '30 years' WHERE status='SCHEDULED' AND kickoff_utc < $1", ['2033-01-01']); // nothing else is on
  const [{ id }] = await q("INSERT INTO clubs(name, continent) VALUES ('Rank Bot','ASIA') RETURNING id");
  await seedClub(pool, id);
});
test.after(async () => {
  await q("DELETE FROM match_inputs WHERE fixture_id IN (SELECT id FROM fixtures WHERE competition='RANKED')");
  server.close(); await pool.end();
});

test('tiers, points and the new season are plain sums', async () => {
  assert.deepEqual([0, 166, 167, 499, 500, 999, 1000, 1599, 1600, 2299, 2300, 2650, 3000, 9999].map((x) => L.tierOf(x).label),
    ['Grassroots III', 'Grassroots III', 'Grassroots II', 'Grassroots I', 'Semi-Pro III', 'Semi-Pro I', 'Pro League III', 'Pro League I', 'Continental III', 'Continental I', 'World Class II', 'World Class I', 'Legend', 'Legend']);
  for (let rp = 0; rp < 3100; rp++) { const t = L.tierOf(rp); assert.ok(rp >= t.from && (t.to === null || rp < t.to), String(rp)); }
  assert.ok(L.pointsFor(1000, 1200, 1) > L.pointsFor(1000, 800, 1));
  for (const [x, y] of [[0, 3000], [3000, 0], [1500, 1500]]) { const w = L.pointsFor(x, y, 1); assert.ok(w >= 15 && w <= 40); }
  assert.deepEqual([L.pointsFor(5, 5, 0), L.pointsFor(0, 900, 0), L.pointsFor(2000, 1000, 0.5)], [-5, 0, 0]);
  assert.ok(L.pointsFor(1000, 1400, 0.5) >= 5 && L.pointsFor(1000, 1400, 0.5) <= 10);
  assert.deepEqual([L.pointsForBot(0, 1), L.pointsForBot(997, 1), L.pointsForBot(999, 1), L.pointsForBot(4, 0), L.pointsForBot(500, 0), L.pointsForBot(500, 0.5)], [5, 2, 0, -4, -10, 0]);
  assert.deepEqual([L.carried(2500), L.carried(1000), L.carried(400), L.carried(0)], [2050, 700, 280, 0]);
  assert.deepEqual([0, 14, 15, 30, 999].map(L.rangeAt), [150, 150, 300, 500, 500]);
  const { TIER, progress, searchText, seasonLeft } = await import(path.join(__dirname, '../app/src/ranked.js'));
  assert.deepEqual(Object.keys(TIER), L.TIERS.map((t) => t.id));
  assert.equal(progress(0, L.tierOf(0)), 0);
  assert.equal(progress(5000, L.tierOf(5000)), 100);
  assert.match(searchText({ seconds: 3, range: 150, botIn: 32 }), /150 RP.*32 s/);
  assert.match(seasonLeft(new Date(clock.getTime() + 3 * DAY), clock), /3 days/);
});

test('two managers who search meet at once; points move for both, and the club itself is untouched', async () => {
  const before = await q('SELECT id, energy, morale, injured_until_utc FROM players WHERE club_id=$1 ORDER BY id', [a.clubId]);
  await q("UPDATE players SET ovr=90, energy=20, injured_until_utc=$2 WHERE id=$1", [before[0].id, new Date(clock.getTime() + DAY).toISOString()]);
  const first = await call(a, 'POST', '/ranked/search');
  assert.equal(first.status, 200); assert.equal(first.body.searching.range, 150); assert.equal(first.body.fixtureId, null);
  const second = await call(b, 'POST', '/ranked/search');
  assert.ok(second.body.fixtureId); assert.equal(second.body.searching, null);
  assert.equal((await call(a, 'GET', '/ranked')).body.fixtureId, second.body.fixtureId);
  // Searching again does not make a second match
  assert.equal((await call(a, 'POST', '/ranked/search')).body.fixtureId, second.body.fixtureId);
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    const [f] = (await db.query('SELECT * FROM fixtures WHERE id=$1', [second.body.fixtureId])).rows, setup = await prepareFixture(db, f, clock);
    const all = [setup.home, setup.away].flatMap((t) => [...t.starters, ...t.bench]);
    assert.ok(all.every((p) => p.ovr <= R.abilityCap && p.energy === 100));
  } finally { await db.query('ROLLBACK'); db.release(); }
  await playAll();
  const [va, vb] = [(await call(a, 'GET', '/ranked')).body, (await call(b, 'GET', '/ranked')).body];
  assert.equal(va.won + va.drawn + va.lost, 1);
  assert.equal(va.rp, Math.max(0, va.recent[0].delta)); assert.equal(vb.rp, Math.max(0, vb.recent[0].delta));
  assert.ok(va.recent[0].cr > 0 && !va.recent[0].bot);
  assert.equal((await q('SELECT energy FROM players WHERE id=$1', [before[0].id]))[0].energy * 1, 20);
  assert.deepEqual((await q('SELECT id, morale FROM players WHERE club_id=$1 ORDER BY id', [a.clubId])).map((p) => Number(p.morale)), before.map((p) => Number(p.morale)));
  assert.equal(va.table.length, 2); assert.equal(va.table.filter((t) => t.you).length, 1);
  assert.ok((await call(a, 'GET', '/inbox')).body.messages.some((m) => m.kind === 'MATCH' && m.data.competition === 'RANKED'));
});

test('the search widens, a bot comes only for those below Pro League, and a closed app leaves the queue', async () => {
  await setRp(a, 1200); await setRp(b, 1600);
  await call(a, 'POST', '/ranked/search'); assert.equal((await call(b, 'POST', '/ranked/search')).body.fixtureId, null, '400 apart');
  for (let i = 0; i < 3; i++) { wait(9); await call(a, 'GET', '/ranked'); await call(b, 'GET', '/ranked'); await ranked.pairUp(pool, clock); }
  assert.equal((await call(a, 'GET', '/ranked')).body.fixtureId, null);
  wait(5); await call(a, 'GET', '/ranked'); await call(b, 'GET', '/ranked'); await ranked.pairUp(pool, clock);
  assert.ok((await call(a, 'GET', '/ranked')).body.fixtureId, 'after half a minute 500 is allowed');
  await playAll();
  await setRp(a, 1500); await setRp(c, 100);
  await call(a, 'POST', '/ranked/search'); await call(c, 'POST', '/ranked/search');
  for (let i = 0; i < 4; i++) { wait(10); await call(a, 'GET', '/ranked'); await call(c, 'GET', '/ranked'); await ranked.pairUp(pool, clock); }
  const [va, vc] = [(await call(a, 'GET', '/ranked')).body, (await call(c, 'GET', '/ranked')).body];
  assert.equal(va.fixtureId, null); assert.equal(va.searching.botIn, null); assert.ok(vc.fixtureId);
  await playAll();
  const done = (await call(c, 'GET', '/ranked')).body.recent[0];
  assert.ok(done.bot && [5, 0, -10].includes(done.delta));
  await ranked.pairUp(pool, clock); // half an hour without a word from the app
  assert.equal((await q('SELECT * FROM ranked_queue')).length, 0);
  await call(a, 'POST', '/ranked/search');
  assert.equal((await call(a, 'POST', '/ranked/cancel')).body.searching, null);
});

test('the same two meet three times a day at most', async () => {
  wait(86400);
  await setRp(a, 1100); await setRp(b, 1100);
  for (let i = 0; i < 4; i++) {
    await setRp(a, 1100); await setRp(b, 1100);
    await call(a, 'POST', '/ranked/search');
    const { fixtureId } = (await call(b, 'POST', '/ranked/search')).body;
    assert.equal(!!fixtureId, i < 3, String(i));
    if (fixtureId) await playAll();
  }
  await call(a, 'POST', '/ranked/cancel'); await call(b, 'POST', '/ranked/cancel');
});

test('the season pays once by tier and place, and the next one starts lower', async () => {
  const season = await ranked.seasonAt(pool, clock);
  await q('UPDATE ranked_profiles SET rp=2500, wins=20 WHERE season_id=$1 AND club_id=$2', [season.id, a.clubId]);
  await q('UPDATE ranked_profiles SET rp=1700, wins=1, draws=0, losses=0 WHERE season_id=$1 AND club_id=$2', [season.id, b.clubId]);
  clock = new Date(season.ends_utc.getTime() - 60 * SECOND);
  assert.equal((await call(a, 'POST', '/ranked/search')).body.error, 'RANKED_SEASON_ENDING');
  clock = new Date(season.ends_utc.getTime() + 60 * SECOND);
  const money = async (x) => Number((await q('SELECT club_balance_cash AS n FROM clubs WHERE id=$1', [x.clubId]))[0].n), had = [await money(a), await money(b)];
  while (await ranked.settleSeasons(pool, clock));
  const now = [await money(a), await money(b)];
  while (await ranked.settleSeasons(pool, clock));
  assert.deepEqual([await money(a), await money(b)], now, 'only once');
  assert.deepEqual([now[0] - had[0], now[1] - had[1]], [2500000 + 3000000, 0], 'too few matches, no prize');
  const v = (await call(a, 'GET', '/ranked')).body;
  assert.equal(v.rp, 2050); assert.equal(v.tier.label, 'Continental II'); assert.equal(v.past[0].place, 1); assert.equal(v.past[0].tier, 'World Class II');
  const news = (await call(b, 'GET', '/inbox')).body.messages.find((m) => m.kind === 'RANKED_SEASON');
  assert.equal(news.data.cr, 0);
});
