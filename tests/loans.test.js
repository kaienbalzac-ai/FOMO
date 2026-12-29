'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../server/api/app');
const { createTestPool } = require('./support/pool');
const { createSeason, scheduleLeagues } = require('../server/src/schedule');
const { runDue } = require('../server/src/runner');
const { rollover } = require('../server/src/season');
const U = require('../shared/understanding');
const { config } = require('../shared/rules');

let pool, server, base, user, other;
let clock = new Date('2033-01-01T00:00:00Z');
const q = async (sql, p) => (await pool.query(sql, p)).rows;
const call = async (who, method, url, body) => {
  const r = await fetch(base + url, { method, headers: { authorization: `Bearer ${who.token}` }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json() };
};
test.before(async () => {
  pool = createTestPool();
  await q('TRUNCATE users, clubs, seasons CASCADE');
  server = createApp({ pool, now: () => new Date(clock) });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  const season = await createSeason(pool, 2033, 1);
  await scheduleLeagues(pool, season, 'ASIA');
  const join = async (username) => {
    const u = await (await fetch(`${base}/auth/register`, { method: 'POST', body: JSON.stringify({ username, password: 'correct horse', clubName: `Club ${username}`, continent: 'ASIA' }) })).json();
    return { ...u, clubId: (await q('SELECT id FROM clubs WHERE user_id=$1', [u.userId]))[0].id };
  };
  [user, other] = [await join('loan_a'), await join('loan_b')];
});
test.after(async () => {
  server.close();
  await q('TRUNCATE users, clubs, seasons, fixtures CASCADE');
  await pool.end();
});

test('understanding: used choices grow, new ones start low, unused ones fade to a floor', () => {
  const { choicesOf, levelsOf, afterMatch, average, matchModifier, AREAS } = U;
  const { defaultInstructions, gridFormationId, presetCells } = require('../shared/tactics');
  const a = choicesOf({ instructions: defaultInstructions() });
  assert.deepStrictEqual(Object.keys(a), AREAS);
  assert.strictEqual(choicesOf({ formationIpId: gridFormationId([...presetCells('4-3-3').values()].filter((c) => c !== 'GK')), instructions: defaultInstructions() }).SHAPE_IP, a.SHAPE_IP, 'one shape, one choice');
  assert.strictEqual(average(levelsOf([], a)), 50);
  let rows = afterMatch([], a);
  for (let i = 0; i < 20; i++) rows = afterMatch(rows, a);
  assert.ok(average(levelsOf(rows, a)) > 85);
  const b = { ...a, PASSING: 'LONG' };
  assert.strictEqual(levelsOf(rows, b).find((x) => x.area === 'PASSING').level, config.understanding.newChoice);
  for (let i = 0; i < 60; i++) { const next = afterMatch(rows, b); rows = [...rows.filter((r) => !next.some((n) => n.area === r.area && n.choice === r.choice)), ...next]; }
  assert.strictEqual(rows.find((r) => r.choice === a.PASSING && r.area === 'PASSING').level, config.understanding.fadeFloor);
  assert.deepStrictEqual([matchModifier(50), matchModifier(100) <= 0.015 + 1e-9, matchModifier(35) < 0], [0, true, true]);
});

test('drill: one a day, and it teaches the chosen part', async () => {
  const before = (await call(user, 'GET', '/tactics')).body.understanding;
  assert.deepStrictEqual([before.areas.length, before.mean, before.canDrill], [8, 50, true]);
  assert.strictEqual((await call(user, 'POST', '/tactics/drill', { area: 'SINGING' })).body.error, 'BAD_DRILL');
  const both = await Promise.all([call(user, 'POST', '/tactics/drill', { area: 'PASSING' }), call(user, 'POST', '/tactics/drill', { area: 'LINE' })]);
  assert.deepStrictEqual(both.map((r) => r.status).sort(), [200, 409]);
  const after = (await call(user, 'GET', '/tactics')).body.understanding;
  assert.strictEqual(after.areas.filter((x) => x.level > 50).length, 1);
  assert.strictEqual(after.canDrill, false);
  clock = new Date('2033-01-02T00:00:00Z');
  assert.strictEqual((await call(user, 'GET', '/tactics')).body.understanding.canDrill, true);
});

let borrowed, lent;
test('loans in: fee, wage, limits, and nobody can take the same player twice', async () => {
  assert.strictEqual((await call(user, 'POST', '/loans/in', { playerId: 'x' })).body.error, 'BAD_LOAN');
  const list = (await call(user, 'GET', '/loans')).body;
  assert.ok(list.open && list.offers.length > 10 && list.offers.every((p) => p.ovr === undefined && p.feeCr >= 1000));
  assert.strictEqual((await call(user, 'POST', '/loans/in', { playerId: list.offers[0].id })).body.error, 'SQUAD_FULL');
  await q('UPDATE clubs SET squad_slots_max=30');
  const target = list.offers[0];
  const [cash] = await q('SELECT club_balance_cash::int AS cr FROM clubs WHERE id=$1', [user.clubId]);
  const race = await Promise.all([call(user, 'POST', '/loans/in', { playerId: target.id }), call(other, 'POST', '/loans/in', { playerId: target.id })]);
  assert.deepStrictEqual(race.map((r) => r.status).sort(), [201, 409]);
  const winner = race[0].status === 201 ? user : other;
  borrowed = { id: target.id, winner, owner: (await q('SELECT owner_club_id AS id FROM player_loans WHERE player_id=$1', [target.id]))[0].id };
  if (winner === user) assert.strictEqual((await q('SELECT club_balance_cash::int AS cr FROM clubs WHERE id=$1', [user.clubId]))[0].cr, cash.cr - target.feeCr);
  assert.strictEqual((await call(winner, 'POST', `/squad/players/${target.id}/release`)).body.error, 'PLAYER_ON_LOAN');
  assert.strictEqual((await call(winner, 'POST', '/loans/out', { playerId: target.id })).body.error, 'PLAYER_ON_LOAN');
  const profile = (await call(winner, 'GET', `/squad/players/${target.id}/profile`)).body;
  assert.strictEqual(profile.contract.loanFrom, target.club);
  assert.ok(!(await call(other, 'GET', '/loans')).body.offers.some((p) => p.club === target.club), 'a club lends one player at a time');
});

test('loans out: he starts for a bot, plays there, and comes home better', async () => {
  const squad = await q("SELECT id, name, position, ovr FROM players WHERE club_id=$1 AND position IN ('CB','CM') ORDER BY ovr DESC", [user.clubId]);
  lent = squad.filter((p) => p.id !== borrowed.id).at(-1); // the weakest: he would not start on ability alone
  await q('UPDATE players SET ovr=52 WHERE id=$1', [lent.id]);
  lent.ovr = 52;
  await q('UPDATE players SET potential=95 WHERE id=$1', [lent.id]);
  const weak = await q("SELECT id FROM players WHERE club_id=$1 AND position='AM' AND id<>$2 LIMIT 1", [user.clubId, borrowed.id]); // the borrowed man is refused for another reason
  assert.strictEqual((await call(user, 'POST', '/loans/out', { playerId: weak[0].id })).body.error, 'NO_LOAN_CLUB', 'bots have no place for this position');
  const { lendable } = (await call(user, 'GET', '/loans')).body;
  assert.ok(lendable.includes(lent.id) && !lendable.includes(weak[0].id));
  const sent = await call(user, 'POST', '/loans/out', { playerId: lent.id });
  assert.strictEqual(sent.status, 201, JSON.stringify(sent.body));
  assert.strictEqual((await call(user, 'GET', `/squad/players/${lent.id}/profile`)).status, 404);
  clock = new Date('2033-01-14T00:00:00Z');
  assert.deepStrictEqual((await runDue(pool, clock)).failed, []);
  const [mine] = (await call(user, 'GET', '/loans')).body.lent;
  assert.ok(mine.apps >= config.loans.appsPerPoint, `played ${mine.apps}`);
  const rows = await q('SELECT count(*)::int AS n FROM club_understanding');
  assert.ok(rows[0].n >= 14 * 8, 'every club learns from its matches');

  await q("UPDATE fixtures SET status='VOID' WHERE status='SCHEDULED'");
  assert.strictEqual((await call(user, 'GET', '/loans')).body.open, false);
  assert.strictEqual((await call(user, 'POST', '/loans/out', { playerId: weak[0].id })).body.error, 'LOANS_CLOSED');
  clock = new Date('2033-01-27T00:00:00Z');
  await rollover(pool, clock);
  await rollover(pool, clock);
  const [home] = await q('SELECT club_id, ovr FROM players WHERE id=$1', [lent.id]);
  assert.deepStrictEqual([home.club_id, home.ovr], [user.clubId, lent.ovr + Math.min(config.loans.maxGrowth, Math.floor(mine.apps / config.loans.appsPerPoint))]);
  assert.strictEqual((await q('SELECT club_id FROM players WHERE id=$1', [borrowed.id]))[0].club_id, borrowed.owner);
  assert.strictEqual((await q('SELECT 1 FROM player_loans WHERE ended_at_utc IS NULL')).length, 0);
  const news = (await call(user, 'GET', '/inbox')).body.messages.filter((m) => m.kind === 'LOAN_BACK');
  assert.strictEqual(news.length, 1);
  const { describe } = await import(require('node:path').join(__dirname, '../app/src/inbox.js'));
  assert.ok(!/undefined/.test(describe(news[0]).title + describe(news[0]).body));
});
