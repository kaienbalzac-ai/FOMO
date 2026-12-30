'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../server/api/app');
const { devAccount, WAGES, empower, CR, DIAMONDS, MATCHES } = require('../server/src/power');
const { createTestPool } = require('./support/pool');

test('test powers: one account gets everything, a second run only refills, others get nothing', async () => {
  const pool = createTestPool(), now = new Date('2021-06-01T08:00:00Z');
  const server = createApp({ pool, now: () => now });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const call = async (method, path, token, body) => { const r = await fetch(`http://127.0.0.1:${server.address().port}${path}`, { method, headers: { authorization: `Bearer ${token}` }, body: body && JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };
  const reg = async (username) => (await call('POST', '/auth/register', '', { username, password: 'correct horse', clubName: `${username} FC`, continent: 'ASIA', countryCode: 'MY' })).body;
  try {
    const boss = await reg('Power_Boss'), other = await reg('power_other');
    assert.equal(await empower(pool, 'nobody_here', now), null);
    assert.equal((await call('GET', '/admin/access', boss.token)).status, 403);
    const first = await empower(pool, 'power_boss', now);
    assert.ok(first.cr >= CR && first.diamonds === DIAMONDS && first.matches === MATCHES && first.level === 200);
    assert.equal((await call('GET', '/admin/access', boss.token)).status, 200, 'no new login needed');
    const shop = (await call('GET', '/shop/looks', boss.token)).body;
    assert.ok(shop.skins.every((s) => s.owned) && shop.passes.every((p) => p.yours));
    assert.equal((await call('POST', '/assistant/matches', boss.token)).status, 200);
    const again = await empower(pool, 'Power_Boss', now);
    assert.deepEqual([again.cr, again.diamonds, again.level], [first.cr, DIAMONDS, first.level]);
    assert.equal((await call('GET', '/admin/access', other.token)).status, 403);
    const [u] = (await pool.query('SELECT role, diamonds FROM users WHERE id=$1', [other.userId])).rows;
    assert.deepEqual([u.role, u.diamonds], ['PLAYER', 60]);
    await pool.query("UPDATE users SET role='PLAYER' WHERE id=$1", [boss.userId]);
  } finally { server.close(); await pool.end(); }
});

test('dev club: ready to log in, buys players and builds the whole stadium at once', async () => {
  const pool = createTestPool(), now = new Date('2021-06-02T08:00:00Z');
  const server = createApp({ pool, now: () => now });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const call = async (method, path, token, body, key) => { const r = await fetch(`http://127.0.0.1:${server.address().port}${path}`, { method, headers: { authorization: `Bearer ${token}`, ...(key && { 'x-idempotency-key': key }) }, body: body && JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };
  try {
    const first = await devAccount(pool, 'first password', now);
    assert.ok(first.cr >= CR);
    const again = await devAccount(pool, 'second password', now);
    assert.equal(again.username, 'fomo_dev');
    assert.equal((await call('POST', '/auth/login', '', { username: 'fomo_dev', password: 'first password' })).status, 401);
    const { token, userId } = (await call('POST', '/auth/login', '', { username: 'fomo_dev', password: 'second password' })).body;
    for (let i = 0; i < 4; i++) for (const side of ['NORTH', 'SOUTH', 'EAST', 'WEST']) { const r = await call('POST', '/stadium/upgrade', token, { side }, `dev-${side}-${i}`); assert.equal(r.status, 200, JSON.stringify(r.body)); }
    const stadium = (await call('GET', '/stadium', token)).body;
    assert.deepEqual([stadium.capacity, stadium.stands.map((x) => x.level)], [110000, [5, 5, 5, 5]]);
    const budget = (await call('GET', '/recruitment', token)).body.budget;
    assert.ok(budget.availableWageCr > WAGES / 2);
    const { createFreeAgent } = require('../server/src/recruitment');
    for (let i = 0; i < 3; i++) {
      const playerId = await createFreeAgent(pool, { name: `Dev Buy ${i}`, position: 'ST', ovr: 60 });
      const deal = await call('POST', '/recruitment/agreements', token, { playerId, wageCr: 5000 });
      assert.ok(deal.status < 300, JSON.stringify(deal.body));
      const [{ id }] = (await pool.query("SELECT id FROM provisional_agreements WHERE user_id=$1 AND player_id=$2", [userId, playerId])).rows;
      const r = await call('POST', `/recruitment/agreements/${id}/complete`, token, {});
      assert.ok(r.status < 300, JSON.stringify(r.body));
    }
    const [{ n }] = (await pool.query("SELECT count(*)::int AS n FROM players p JOIN clubs c ON c.id=p.club_id WHERE c.user_id=$1 AND p.name LIKE 'Dev Buy%'", [userId])).rows;
    assert.equal(n, 3, 'above 25 players');
    // A player who costs money, from a bot club
    const [target] = (await pool.query("SELECT p.id FROM players p JOIN clubs c ON c.id=p.club_id WHERE c.user_id IS NULL AND c.nation IS NULL ORDER BY p.ovr DESC, p.id LIMIT 1")).rows;
    if (target) {
      await pool.query("INSERT INTO recruitment_market(player_id, listing_type, asking_fee_cr) VALUES ($1,'TRANSFER_LIST',250000) ON CONFLICT (player_id) DO UPDATE SET asking_fee_cr=250000, listing_type='TRANSFER_LIST'", [target.id]);
      const r = await call('POST', '/recruitment/offers', token, { playerId: target.id, type: 'TRANSFER', feeCr: 250000, wageCr: 20000 });
      assert.deepEqual([r.status, r.body.status], [201, 'ACCEPTED']);
    }
    await pool.query("UPDATE users SET role='PLAYER' WHERE id=$1", [userId]);
  } finally { server.close(); await pool.end(); }
});
