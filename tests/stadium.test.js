'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { config } = require('../shared/rules');
const { createApp } = require('../server/api/app');
const { createTestPool } = require('./support/pool');

let pool, server, base, clock = new Date('2027-01-02T12:00:00Z'), n = 0;

test.before(async () => {
  pool = createTestPool();
  server = createApp({ pool, now: () => clock });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => {
  server.close();
  await pool.query('TRUNCATE users, clubs, seasons CASCADE');
  await pool.end();
});

async function call(path, { token, key, body, method = 'POST' } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { ...(token && { authorization: `Bearer ${token}` }), ...(key && { 'x-idempotency-key': key }) },
    body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
  });
  return { status: res.status, body: await res.json() };
}
async function newUser() {
  const index = ++n;
  const res = await call('/auth/register', {
    body: { username: `stadium_${index}`, password: 'correct horse', clubName: `Stadium ${index}`, continent: 'ASIA' },
  });
  assert.strictEqual(res.status, 201);
  return res.body;
}

test('stadium overview requires auth and returns ticketing, capacity, and all stand upgrade rules', async () => {
  const unauthorized = await call('/stadium', { method: 'GET' });
  assert.strictEqual(unauthorized.status, 401);
  const user = await newUser();
  const response = await call('/stadium', { token: user.token, method: 'GET' });
  assert.strictEqual(response.status, 200);
  assert.deepStrictEqual(
    [response.body.fans, response.body.capacity, response.body.cr, response.body.division.ticketPriceCr],
    [0, 5000, 1000000, 15],
  );
  assert.strictEqual(response.body.stands.length, 4);
  assert.deepStrictEqual(response.body.stands.map((stand) => [stand.side, stand.capacity, stand.nextUpgrade.costCr]),
    ['NORTH', 'SOUTH', 'EAST', 'WEST'].map((side) => [side, 1250, 500000]));
  assert.strictEqual(response.body.ticketing.expectedAttendance, 3500);
  assert.strictEqual(response.body.ticketing.estimatedRevenueCr, 52500);
  assert.deepStrictEqual(response.body.stands.map((stand) => stand.perk[0].percent), [2, 5, 6, 6]);
});

test('stand upgrade debits CR once, records idempotency and completes with its new capacity', async () => {
  const user = await newUser();
  const buy = () => call('/stadium/upgrade', { token: user.token, key: 'north-level-2', body: { side: 'NORTH' } });
  const first = await buy();
  assert.strictEqual(first.status, 200);
  assert.deepStrictEqual(first.body.upgrade, {
    side: 'NORTH', targetLevel: 2, costCr: 500000, finishUtc: '2027-01-03T12:00:00.000Z',
  });
  assert.deepStrictEqual(await buy(), first);
  assert.deepStrictEqual([first.body.cr, first.body.capacity], [500000, 5000]);
  assert.ok(first.body.stands[0].construction);

  const club = (await pool.query('SELECT id FROM clubs WHERE user_id=$1', [user.userId])).rows[0];
  const ledger = await pool.query(
    "SELECT amount, balance_after, reason FROM cr_ledger WHERE club_id=$1 AND reason='STADIUM_UPGRADE'", [club.id]);
  assert.deepStrictEqual(ledger.rows.map((row) => [Number(row.amount), Number(row.balance_after), row.reason]),
    [[-500000, 500000, 'STADIUM_UPGRADE']]);

  clock = new Date('2027-01-03T12:00:00Z');
  const completed = await call('/stadium', { token: user.token, method: 'GET' });
  assert.deepStrictEqual(
    [completed.body.stands[0].level, completed.body.stands[0].capacity, completed.body.capacity],
    [2, 4500, 8250],
  );
  assert.strictEqual(completed.body.stands[0].construction, null);
  clock = new Date('2027-01-02T12:00:00Z');
});

test('stadium rejects conflicting, unaffordable, invalid, and reused upgrade requests', async () => {
  const user = await newUser();
  const post = (key, side) => call('/stadium/upgrade', { token: user.token, key, body: { side } });
  const missingKey = await call('/stadium/upgrade', { token: user.token, body: { side: 'NORTH' } });
  assert.deepStrictEqual(
    [(await post('bad-side', 'CENTER')).status, missingKey.status],
    [400, 400],
  );
  assert.strictEqual((await post('start', 'NORTH')).status, 200);
  assert.deepStrictEqual(
    [(await post('another', 'NORTH')).status, (await post('start', 'SOUTH')).status],
    [409, 422],
  );
  await pool.query('UPDATE clubs SET club_balance_cash=499999 WHERE user_id=$1', [user.userId]);
  const poor = await post('poor', 'SOUTH');
  assert.deepStrictEqual([poor.status, poor.body.error], [409, 'INSUFFICIENT_CR']);
});

test('stadium applies unlocked upgrade talents and enforces the level cap', async () => {
  const user = await newUser();
  await pool.query('UPDATE clubs SET club_balance_cash=100000000 WHERE user_id=$1', [user.userId]);
  const nodes = config.talents.effects.find((effect) => effect.effect === 'STADIUM_UPGRADE').nodes;
  for (const node of nodes) await pool.query('INSERT INTO talent_unlocks(user_id,node_id) VALUES ($1,$2)', [user.userId, node]);
  const overview = await call('/stadium', { token: user.token, method: 'GET' });
  assert.deepStrictEqual(
    [overview.body.stands[0].nextUpgrade.costCr, overview.body.stands[0].nextUpgrade.discountPercent],
    [462500, 7.5],
  );

  await pool.query(
    `UPDATE stadium_stands SET level=5, capacity=$2
      WHERE user_id=$1 AND side='NORTH'`, [user.userId, config.stadium.levels[4].capacity / 4]);
  const capped = await call('/stadium/upgrade', { token: user.token, key: 'max', body: { side: 'NORTH' } });
  assert.deepStrictEqual([capped.status, capped.body.error], [409, 'STADIUM_LEVEL_MAX']);
});
