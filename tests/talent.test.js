'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../server/api/app');
const { createTestPool } = require('./support/pool');

let pool, server, base, clock = new Date('2027-01-02T12:00:00Z');
let users = 0;

test.before(async () => {
  pool = createTestPool();
  server = createApp({ pool, now: () => clock });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  server.close();
  await pool.query('TRUNCATE users, clubs CASCADE');
  await pool.end();
});

async function call(path, { token, method = 'POST', body = {} } = {}) {
  const response = await fetch(base + path, {
    method,
    headers: { ...(token && { authorization: `Bearer ${token}` }), 'content-type': 'application/json' },
    body: method === 'GET' ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

async function newUser() {
  users += 1;
  const response = await call('/auth/register', {
    body: { username: `talent_${users}`, password: 'correct horse', clubName: `Talent ${users}`, continent: 'ASIA' },
  });
  assert.strictEqual(response.status, 201);
  return response.body;
}

test('Talent routes expose the configured tree and enforce unlock and daily reset rules', async () => {
  const user = await newUser();
  const get = () => call('/talents', { token: user.token, method: 'GET' });
  let response = await get();
  assert.strictEqual(response.status, 200);
  assert.strictEqual(response.body.tree.count, 200);
  assert.deepStrictEqual(response.body.tree.roots, [1, 41, 81, 121, 161]);
  assert.deepStrictEqual(response.body.unlockedNodeIds, []);
  assert.strictEqual(response.body.talentPoints, 1);
  assert.deepStrictEqual(
    [response.body.resetInfo.remaining, response.body.resetInfo.perDay, response.body.resetInfo.refundRatio],
    [3, 3, 1],
  );

  response = await call('/talents/unlock', { token: user.token, body: { nodeId: 2 } });
  assert.deepStrictEqual([response.status, response.body.error], [409, 'TALENT_PREREQUISITE_REQUIRED']);
  response = await call('/talents/unlock', { token: user.token, body: { nodeId: 1 } });
  assert.deepStrictEqual([response.status, response.body.talentPoints, response.body.unlockedNodeIds], [200, 0, [1]]);
  response = await call('/talents/unlock', { token: user.token, body: { nodeId: 1 } });
  assert.deepStrictEqual([response.status, response.body.error], [409, 'TALENT_ALREADY_UNLOCKED']);
  response = await call('/talents/unlock', { token: user.token, body: { nodeId: 41 } });
  assert.deepStrictEqual([response.status, response.body.error], [409, 'NO_TALENT_POINTS']);

  await pool.query('UPDATE users SET level=3 WHERE id=$1', [user.userId]);
  response = await call('/talents/unlock', { token: user.token, body: { nodeId: 2 } });
  assert.deepStrictEqual([response.status, response.body.talentPoints, response.body.unlockedNodeIds], [200, 1, [1, 2]]);
  response = await call('/talents/unlock', { token: user.token, body: { nodeId: 41 } });
  assert.deepStrictEqual([response.status, response.body.talentPoints, response.body.unlockedNodeIds], [200, 0, [1, 2, 41]]);

  for (const remaining of [2, 1]) {
    response = await call('/talents/reset', { token: user.token });
    assert.deepStrictEqual([response.status, response.body.unlockedNodeIds, response.body.talentPoints,
      response.body.resetInfo.remaining], [200, [], 3, remaining]);
    response = await call('/talents/unlock', { token: user.token, body: { nodeId: 1 } });
    assert.strictEqual(response.status, 200);
  }
  response = await call('/talents/reset', { token: user.token });
  assert.deepStrictEqual([response.status, response.body.unlockedNodeIds, response.body.resetInfo.remaining], [200, [], 0]);

  response = await call('/talents/unlock', { token: user.token, body: { nodeId: 1 } });
  assert.strictEqual(response.status, 200);
  response = await call('/talents/reset', { token: user.token });
  assert.deepStrictEqual([response.status, response.body.error], [409, 'NO_TALENT_RESETS']);
  assert.deepStrictEqual((await get()).body.unlockedNodeIds, [1]);

  clock = new Date('2027-01-03T00:00:00Z');
  response = await get();
  assert.strictEqual(response.body.resetInfo.remaining, 3);
  assert.match(response.body.resetInfo.nextResetUtc, /^2027-01-04T00:00:00/);
});

test('Concurrent unlocks cannot spend the same talent point twice', async () => {
  const user = await newUser();
  const responses = await Promise.all([
    call('/talents/unlock', { token: user.token, body: { nodeId: 1 } }),
    call('/talents/unlock', { token: user.token, body: { nodeId: 41 } }),
  ]);
  assert.deepStrictEqual(responses.map((response) => response.status).sort(), [200, 409]);
  const result = await call('/talents', { token: user.token, method: 'GET' });
  assert.strictEqual(result.body.unlockedNodeIds.length, 1);
  assert.strictEqual(result.body.talentPoints, 0);
});
