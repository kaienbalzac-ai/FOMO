'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../server/api/app');
const { empower, CR, DIAMONDS, MATCHES } = require('../server/src/power');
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
