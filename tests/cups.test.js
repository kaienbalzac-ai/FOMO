'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../server/api/app');
const { runDue } = require('../server/src/runner');
const { seedClub } = require('../server/src/squad');
const cups = require('../server/src/cups');
const { drawWorldCup, edition } = require('../server/src/worldCup');
const { announce, announcement } = require('../server/src/discord');
const { config } = require('../shared/rules');
const { createTestPool } = require('./support/pool');

let before; // the clubs of the other tests
let clock = new Date('2022-03-07T00:30:00Z'), pool, server, base, a, b; // a Monday
const q = async (sql, p) => (await pool.query(sql, p)).rows;
const call = async (user, method, url, body) => {
  const res = await fetch(base + url, { method, headers: { authorization: `Bearer ${user?.token}` }, body: body && JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
};
const register = async (name, countryCode) => {
  const { body } = await call(null, 'POST', '/auth/register', { username: name, password: 'correct horse', clubName: `${name} FC`, continent: 'ASIA', countryCode });
  return { ...body, clubId: (await q('SELECT id FROM clubs WHERE user_id=$1', [body.userId]))[0].id };
};
// Lets the clock run until nothing of the day is left
const playOn = async (hours) => { for (let i = 0; i < hours * 2; i++) { clock = new Date(clock.getTime() + 1800000); await cups.runCups(pool, clock); assert.deepEqual((await runDue(pool, clock)).failed, []); } };

test.before(async () => {
  pool = createTestPool();
  server = createApp({ pool, now: () => clock });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  a = await register('cup_a', 'MY'); b = await register('cup_b', 'JP');
  before = (await q('SELECT id FROM clubs')).map((c) => c.id);
  for (let i = 0; i < 4; i++) { // a young world: the cups must bring in the rest themselves
    const [{ id }] = await q("INSERT INTO clubs(name, continent) VALUES ($1,'ASIA') RETURNING id", [`Cup Bot ${i}`]);
    await seedClub(pool, id);
  }
});
test.after(async () => {
  const old = "SELECT id FROM fixtures WHERE competition IN ('QUICK','WORLD_CUP')";
  for (const t of ['match_highlights', 'match_events', 'match_inputs', 'match_lineups', 'match_rewards', 'match_replays', 'matches']) await q(`DELETE FROM ${t} WHERE fixture_id IN (${old})`);
  await q("DELETE FROM fixtures WHERE competition IN ('QUICK','WORLD_CUP')");
  await q('DELETE FROM cups'); await q('DELETE FROM cup_invitations');
  await q("DELETE FROM player_awards WHERE award_name LIKE 'World Cup%'");
  await q("DELETE FROM clubs WHERE nation IS NOT NULL");
  await q("DELETE FROM player_hidden WHERE player_id IN (SELECT id FROM players WHERE NOT club_id = ANY($1::uuid[]))", [before]);
  await q("DELETE FROM players WHERE NOT club_id = ANY($1::uuid[])", [before]);
  await q("DELETE FROM staff WHERE NOT club_id = ANY($1::uuid[])", [before]);
  await q("DELETE FROM clubs WHERE NOT id = ANY($1::uuid[])", [before]);
  server.close();
  await pool.end();
});

test('the calendar: World Cups in April, August and December, whatever the year', () => {
  const at = (s) => edition(new Date(s));
  assert.equal(at('2027-02-10T00:00:00Z'), '2027-04-06');
  assert.equal(at('2027-04-26T13:00:00Z'), '2027-04-06');
  assert.equal(at('2027-04-28T00:00:00Z'), '2027-08-06');
  assert.equal(at('2027-12-30T00:00:00Z'), '2028-04-06');
  const w = config.cups.kickoffsUtc.map((t) => Date.parse(`2027-01-01T${t}:00Z`) / 3600000);
  assert.ok(w.at(-1) - w[0] >= 6 && w.at(-1) - w[0] <= 12, 'over within the day');
});

test('daily Open: join, bots fill the field, one champion the same day, prizes and invitations', async () => {
  const view = (await call(a, 'GET', '/cups')).body;
  assert.deepEqual([view.next.day, view.next.joined, view.next.theme, view.next.tier], ['2022-03-07', false, 'KNOCKOUT', 'ROOKIE']);
  assert.equal((await call(a, 'POST', '/cups/join')).body.next.joined, true);
  assert.equal((await call(a, 'POST', '/cups/leave')).body.next.joined, false);
  await call(a, 'POST', '/cups/join'); await call(b, 'POST', '/cups/join');
  assert.equal((await call(a, 'POST', '/cups/join')).body.next.managers, 2, 'joining twice counts once');
  const energy = await q('SELECT sum(energy)::int AS n FROM players WHERE club_id=$1', [a.clubId]);
  clock = cups.closesAt('2022-03-07');
  await cups.runCups(pool, clock);
  assert.equal((await call(a, 'GET', '/cups')).body.next.day, '2022-03-08');
  await playOn(12);
  const [cup] = (await call(a, 'GET', '/cups')).body.today;
  assert.equal(cup.status, 'DONE');
  assert.deepEqual(['R16', 'QF', 'SF', 'FINAL'].map((s) => cup.ties.filter((t) => t.stage === s).length), [8, 4, 2, 1]);
  assert.ok(new Date(cup.ties.at(-1).kickoffUtc) < new Date('2022-03-08T00:00:00Z'));
  const places = await q('SELECT place, count(*)::int AS n FROM cup_entries WHERE cup_id=$1 GROUP BY place ORDER BY place', [cup.id]);
  assert.deepEqual(places.map((p) => [p.place, p.n]), [[1, 1], [2, 1], [3, 2], [5, 4], [9, 8]]);
  for (const user of [a, b]) {
    const [mine] = await q('SELECT place, prize_cr::int AS cr FROM cup_entries WHERE cup_id=$1 AND club_id=$2', [cup.id, user.clubId]);
    const [cr, diamonds] = config.cups.prizes.ROOKIE[mine.place] ?? [0, 0];
    assert.equal(mine.cr, cr);
    assert.equal((await q('SELECT diamonds FROM users WHERE id=$1', [user.userId]))[0].diamonds, 60 + diamonds, 'on top of the gift');
    assert.equal((await q('SELECT 1 FROM cup_invitations WHERE club_id=$1', [user.clubId])).length, mine.place <= 3 ? 1 : 0);
    assert.ok((await call(user, 'GET', '/inbox')).body.messages.some((m) => m.kind === 'CUP_RESULT' && m.data.place === mine.place));
  }
  assert.deepEqual(await q('SELECT sum(energy)::int AS n FROM players WHERE club_id=$1', [a.clubId]), energy, 'a cup costs no energy');
  const [final] = await q("SELECT fixture_id FROM cup_ties WHERE cup_id=$1 AND stage='FINAL'", [cup.id]);
  assert.equal((await call(b, 'GET', `/matches/${final.fixture_id}/replay`)).status, 200);
});

test('Discord: the top three with badges, once, and names cannot ping anyone', async () => {
  const sent = [], send = async (url, { body }) => { sent.push([url, body]); return { ok: true }; };
  assert.equal(await announce(pool, { url: '', send, now: clock }), 0);
  assert.equal(await announce(pool, { url: 'https://discord.test/hook', send: async () => ({ ok: false, status: 500 }), now: clock, log: () => {} }), 0);
  assert.equal(await announce(pool, { url: 'https://discord.test/hook', send, now: clock }), 1);
  assert.equal(await announce(pool, { url: 'https://discord.test/hook', send, now: clock }), 0);
  assert.equal(JSON.parse(sent[0][1].get('payload_json')).embeds.length, 4);
  const { payload, files } = announcement({ kind: 'OPEN', tier: 'PRO', theme: 'YOUTH', day: '2027-01-05' }, [{ place: 1, name: '@everyone [x](http://bad)', cr: 5, logo: `data:image/png;base64,${Buffer.from('x').toString('base64')}` }]);
  assert.ok(!/[@[\]]/.test(payload.embeds[0].title) && payload.allowed_mentions.parse.length === 0);
  assert.equal(payload.embeds[0].thumbnail.url, `attachment://${files[0].name}`);
});

test('themes: penalties only, one shape for all, and the young ones shine', async () => {
  const first = async (day) => { // the opening round of that day
    clock = new Date(`${day}T00:30:00Z`);
    assert.equal((await call(a, 'POST', '/cups/join')).status, 200);
    clock = cups.closesAt(day); await cups.runCups(pool, clock);
    clock = new Date(clock.getTime() + 11 * 60000);
    assert.deepEqual((await runDue(pool, clock)).failed, []);
    return q('SELECT m.setup, m.home_goals, m.away_goals, m.home_pens FROM cup_ties t JOIN cups c ON c.id=t.cup_id JOIN matches m ON m.fixture_id=t.fixture_id WHERE c.day=$1', [day]);
  };
  const penalties = await first('2022-03-10');
  assert.ok(penalties.length === 8 && penalties.every((m) => m.home_goals + m.away_goals === 0 && m.home_pens !== null));
  const shape = cups.formationOf('2022-03-09');
  const shaped = await first('2022-03-16');
  assert.ok(shaped.every((m) => m.setup.home.formationId === m.setup.away.formationId && m.setup.home.formationId === cups.formationOf('2022-03-16')));
  assert.notEqual(shape, cups.formationOf('2022-03-16'));
  await q('UPDATE players SET age=19 WHERE id=(SELECT id FROM players WHERE club_id=$1 AND position=$2 ORDER BY ovr, id LIMIT 1)', [a.clubId, 'ST']);
  const youth = await first('2022-03-18');
  const mine = youth.flatMap((m) => [m.setup.home, m.setup.away]).find((t) => t.starters.some((p) => p.ovr > 0 && p.age === undefined) && t.starters.length === 11);
  assert.ok(mine);
});

test('World Cup: 32 nations with players from their country, groups, knockout and a champion', async () => {
  clock = new Date('2022-04-02T00:00:00Z');
  assert.equal(await drawWorldCup(pool, clock), false, 'not drawn too early');
  assert.equal((await call(a, 'GET', '/world-cup')).body.status, 'WAITING');
  clock = new Date('2022-04-04T00:00:00Z');
  assert.equal(await drawWorldCup(pool, clock), true);
  assert.equal(await drawWorldCup(pool, clock), false);
  const v = (await call(a, 'GET', '/world-cup')).body;
  assert.deepEqual([v.groups.length, v.groups.every((g) => g.table.length === 4), v.ties.length, v.yours], [8, true, 48, 'Malaysia']);
  const [best] = await q("SELECT coach_user_id AS id FROM clubs WHERE nation='MY'");
  assert.ok(best.id, 'a Malaysian manager coaches Malaysia');
  assert.equal(v.youCoach, best.id === a.userId);
  assert.ok(v.squad.length >= 14);
  const taken = await q('SELECT count(*)::int AS n, count(DISTINCT player_id)::int AS d FROM nation_squads');
  assert.equal(taken[0].n, taken[0].d);
  while (clock < new Date('2022-04-27T00:00:00Z')) { clock = new Date(clock.getTime() + 12 * 3600000 + 1); await cups.runCups(pool, clock); assert.deepEqual((await runDue(pool, clock)).failed, []); }
  await cups.runCups(pool, clock);
  const [cup] = await q("SELECT id, status, winner_club_id FROM cups WHERE kind='WORLD'");
  assert.equal(cup.status, 'DONE');
  assert.deepEqual((await q('SELECT place, count(*)::int AS n FROM cup_entries WHERE cup_id=$1 GROUP BY place ORDER BY place', [cup.id])).map((p) => [p.place, p.n]), [[1, 1], [2, 1], [3, 2], [5, 4], [9, 8], [17, 16]]);
  const winners = await q('SELECT count(*)::int AS n FROM nation_squads WHERE club_id=$1', [cup.winner_club_id]);
  assert.equal((await q("SELECT count(*)::int AS n FROM player_awards WHERE award_name LIKE 'World Cup Winner%'"))[0].n, winners[0].n);
  assert.equal((await q("SELECT count(*)::int AS n FROM league_entries e JOIN clubs c ON c.id=e.club_id WHERE c.nation IS NOT NULL"))[0].n, 0);
});

test('every message and every label of the cups has words', async () => {
  const { describe, KINDS } = await import('../app/src/inbox.js');
  const messages = await q("SELECT kind, payload AS data FROM inbox_messages WHERE kind IN ('CUP_DRAW','CUP_RESULT','NATION_COACH','CALLED_UP')");
  assert.deepEqual([...new Set(messages.map((m) => m.kind))].sort(), ['CALLED_UP', 'CUP_DRAW', 'CUP_RESULT', 'NATION_COACH']);
  for (const m of messages) { assert.ok(KINDS.includes(m.kind)); const d = describe(m); assert.ok(!/undefined|null|NaN|Invalid/.test(d.title + d.body), d.title + d.body); }
});
