'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { register } = require('../server/src/auth');
const { payWages, nextPayday } = require('../server/src/wages');
const { getFinance } = require('../server/src/finance');
const { config } = require('../shared/rules');
const { createTestPool } = require('./support/pool');

let pool, club, userId;
const q = async (sql, p) => (await pool.query(sql, p)).rows;
const state = async () => (await q('SELECT club_balance_cash::int AS cash, wages_owed_cr::int AS owed FROM clubs WHERE id=$1', [club]))[0];
const paid = async () => (await q("SELECT amount::int AS a FROM cr_ledger WHERE club_id=$1 AND reason='PLAYER_WAGES' ORDER BY id", [club])).map((r) => r.a);
const at = (text) => new Date(`${text}T00:05:00Z`);

test.before(async () => {
  pool = createTestPool();
  ({ userId } = await register(pool, { username: `w_${crypto.randomBytes(5).toString('hex')}`, password: 'correct horse', clubName: 'Payday FC', continent: 'EUROPE' }, at('2032-06-02'))); // a Wednesday
  club = (await q('SELECT id FROM clubs WHERE user_id=$1', [userId]))[0].id;
  await q('UPDATE players SET wage_cr=100 WHERE club_id=$1', [club]);
});
test.after(async () => { await pool.end(); });

test('wages build up daily, are paid once on Monday, and only from the day the manager arrived', async () => {
  const { cash } = await state();
  await payWages(pool, at('2032-06-02'));
  assert.deepStrictEqual(await state(), { cash, owed: 0 });
  await payWages(pool, at('2032-06-05'));
  assert.deepStrictEqual(await state(), { cash, owed: 3 * 2500 });
  assert.strictEqual((await getFinance(pool, userId, at('2032-06-05'))).nextPaydayUtc, '2032-06-07T00:00:00.000Z');
  await Promise.all([1, 2, 3].map(() => payWages(pool, at('2032-06-07'))));
  assert.deepStrictEqual(await state(), { cash: cash - 5 * 2500, owed: 0 });
  assert.deepStrictEqual(await paid(), [-12500]);
  // The server was off for two weeks: one payment catches up
  await payWages(pool, at('2032-06-21'));
  assert.deepStrictEqual(await paid(), [-12500, -14 * 2500]);
});

test('a club without enough money pays what it has, keeps the debt and loses morale, but is never overdrawn', async () => {
  await q('UPDATE clubs SET club_balance_cash=1000 WHERE id=$1', [club]);
  await q('UPDATE players SET morale=50 WHERE club_id=$1', [club]);
  await payWages(pool, at('2032-06-28'));
  assert.deepStrictEqual(await state(), { cash: 0, owed: 7 * 2500 - 1000 });
  assert.ok((await q('SELECT morale::float AS m FROM players WHERE club_id=$1', [club])).every((p) => Number(p.m) === 50 - config.wages.unpaidMoraleLoss));
  assert.strictEqual((await q("SELECT count(*)::int AS n FROM inbox_messages WHERE user_id=$1 AND kind='WAGES_LATE'", [userId]))[0].n, 1);
  await q('UPDATE clubs SET club_balance_cash=100000 WHERE id=$1', [club]);
  await payWages(pool, at('2032-07-05'));
  assert.deepStrictEqual(await state(), { cash: 100000 - (2 * 7 * 2500 - 1000), owed: 0 });
});

test('bots pay no wages, and payday is always the next Monday', async () => {
  assert.strictEqual((await q("SELECT count(*)::int AS n FROM cr_ledger k JOIN clubs c ON c.id=k.club_id WHERE k.reason='PLAYER_WAGES' AND c.user_id IS NULL"))[0].n, 0);
  assert.strictEqual(nextPayday(at('2032-06-07')).toISOString(), '2032-06-14T00:00:00.000Z');
  assert.strictEqual(nextPayday(at('2032-06-06')).toISOString(), '2032-06-07T00:00:00.000Z');
});
