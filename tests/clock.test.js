'use strict';
// The clock of a live match: quiet play may run fast, and against a bot the match waits while a panel is open
const test = require('node:test');
const assert = require('node:assert');
const { createTestPool } = require('./support/pool');
const { createApp } = require('../server/api/app');
const { createLive } = require('../server/realtime/live');
const { createSeason } = require('../server/src/schedule');
const { seedClub } = require('../server/src/squad');

let seasonId, clock = new Date('2014-03-02T12:00:00Z'), pool, server, base, me, bot;
const call = async (method, url, body) => (await fetch(base + url, { method, headers: { authorization: `Bearer ${me?.token}` }, body: body && JSON.stringify(body) })).json();

test.before(async () => {
  pool = createTestPool();
  server = createApp({ pool, now: () => clock });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  me = await call('POST', '/auth/register', { username: 'watcher', password: 'correct horse', clubName: 'Watcher FC', continent: 'AFRICA' });
  bot = (await pool.query("INSERT INTO clubs(name, continent) VALUES ('Clock Bot','AFRICA') RETURNING id")).rows[0].id;
  await seedClub(pool, bot);
  seasonId = await createSeason(pool, 2014, 1); // its own year, removed at the end
});
test.after(async () => {
  await pool.query('DELETE FROM friendly_challenges');
  const old = "SELECT id FROM fixtures WHERE competition='FRIENDLY' OR season_id=$1";
  for (const t of ['match_events', 'match_inputs', 'match_lineups', 'match_rewards', 'matches']) await pool.query(`DELETE FROM ${t} WHERE fixture_id IN (${old})`, [seasonId]);
  await pool.query(`DELETE FROM fixtures WHERE id IN (${old})`, [seasonId]);
  await pool.query('DELETE FROM seasons WHERE id=$1', [seasonId]);
  server.close();
  await pool.end();
});

async function kickOff() {
  const sent = await call('POST', '/friendlies/challenges', { opponentClubId: bot });
  const live = createLive({ pool, lobbySeconds: 0, introSeconds: 0, now: () => clock, log: () => {} });
  clock = new Date(sent.kickoffUtc);
  assert.strictEqual(await live.startDue(), 1);
  const m = live.matches.get(String(sent.fixtureId)), got = [], conn = { send: (x) => got.push(x) };
  m.viewers.set(conn, 'home');
  const wait = async (seconds) => { for (let i = 0; i < seconds * 20 && live.matches.size; i++) { clock = new Date(clock.getTime() + 50); await live.pump(); } };
  return { live, m, conn, got, wait, tick: () => m.engine.snapshot().tick };
}

test('a manager who wants the highlights gets a shorter match, with every goal in it', async () => {
  const g = await kickOff(), from = clock.getTime();
  g.m.pace.home = 'KEY';
  await g.wait(600);
  assert.strictEqual(g.live.matches.size, 0, 'finished');
  const frames = g.got.filter((x) => x.type === 'FRAME'), end = g.got.findIndex((x) => x.type === 'FULL_TIME');
  assert.ok(end > 0);
  const spent = frames.length, fast = frames.filter((x) => x.fast);
  assert.ok(fast.length > 50, String(fast.length));
  const ticks = frames.at(-1).tick / 20, started = g.m.startedAt.getTime();
  assert.ok((from - started) / 1000 > ticks * 0.3, `the quiet part was skipped: ${(from - started) / 1000} of ${ticks}`);
  for (const goal of g.got.filter((x) => x.type === 'EVENT' && x.event.type === 'GOAL')) { // shown at real speed
    const at = g.got.indexOf(goal), before = g.got.slice(0, at).findLast((x) => x.type === 'FRAME');
    assert.ok(!before.fast, 'the pitch was back before the goal');
  }
  assert.ok(spent > 100);
  g.live.stop();
});

test('against a bot an open panel stops the clock, for a while', async () => {
  const g = await kickOff();
  await g.wait(40);
  const at = g.tick();
  g.m.holds.set(g.conn, 'home');
  await g.wait(5);
  assert.ok(g.tick() - at <= 2, String(g.tick() - at));
  g.m.holds.delete(g.conn);
  await g.wait(2);
  assert.ok(g.tick() - at >= 38 && g.tick() - at <= 44, 'and it goes on where it was');
  // Against another person it goes on, at its real speed
  g.m.bots = { home: false, away: false };
  g.m.pace.home = 'KEY';
  g.m.holds.set(g.conn, 'home');
  const then = g.tick();
  await g.wait(3);
  assert.ok(Math.abs(g.tick() - then - 60) <= 2, String(g.tick() - then));
  // Two managers: only when both want it
  g.m.holds.clear();
  g.m.viewers.set({ send() {} }, 'away');
  const now = g.tick();
  await g.wait(10);
  assert.ok(Math.abs(g.tick() - now - 200) <= 2, String(g.tick() - now));
  g.live.stop();
});
