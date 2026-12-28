'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../server/api/app');
const { createTestPool } = require('./support/pool');

let pool, server, base, clock = new Date('2042-01-02T12:00:00Z'), serial = 0;

test.before(async () => {
  pool = createTestPool();
  await pool.query('TRUNCATE users, clubs, seasons CASCADE');
  server = createApp({ pool, now: () => clock });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  server.close();
  await pool.query('TRUNCATE users, clubs, seasons CASCADE');
  await pool.end();
});

async function call(path, { token, method = 'GET', body } = {}) {
  const response = await fetch(base + path, {
    method,
    headers: { ...(token && { authorization: `Bearer ${token}` }), ...(body && { 'content-type': 'application/json' }) },
    body: body && JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

async function createUser() {
  const id = ++serial;
  const response = await call('/auth/register', {
    method: 'POST',
    body: { username: `module_${id}`, password: 'correct horse', clubName: `Module ${id}`, continent: 'ASIA' },
  });
  assert.strictEqual(response.status, 201);
  return response.body;
}

test('task timers defer training effects until completion and count only completed tasks', async () => {
  const user = await createUser();
  const { players } = (await call('/squad', { token: user.token })).body;
  const player = players.find((candidate) => candidate.position !== 'GK');
  const initialAttribute = player.attributes.shooting;

  const started = await call(`/players/${player.id}/tasks`, {
    token: user.token, method: 'POST', body: { task: 'TRAIN', attribute: 'shooting' },
  });
  assert.strictEqual(started.status, 202);
  assert.ok(Date.parse(started.body.finishes_at) > clock.getTime());
  assert.strictEqual((await call(`/players/${player.id}/tasks`, {
    token: user.token, method: 'POST', body: { task: 'REST' },
  })).status, 409);

  clock = new Date(Date.parse(started.body.finishes_at) - 1);
  assert.strictEqual((await call('/missions', { token: user.token })).body.training.completed, 0);
  assert.strictEqual((await call('/squad', { token: user.token })).body.players
    .find((candidate) => candidate.id === player.id).attributes.shooting, initialAttribute);

  clock = new Date(started.body.finishes_at);
  const completed = await call('/tasks', { token: user.token });
  assert.strictEqual(completed.body.tasks.find((task) => task.player_id === player.id).status, 'COMPLETED');
  assert.strictEqual((await call('/missions', { token: user.token })).body.training.completed, 1);
  await call('/tasks', { token: user.token });
  assert.strictEqual((await call('/missions', { token: user.token })).body.training.completed, 1);
  clock = new Date('2042-01-02T12:00:00Z');
});

test('training rejects players without enough energy', async () => {
  const user = await createUser();
  const { players } = (await call('/squad', { token: user.token })).body;
  const player = players.find((candidate) => candidate.position !== 'GK');
  await pool.query('UPDATE players SET energy=0 WHERE id=$1', [player.id]);
  const result = await call(`/players/${player.id}/tasks`, {
    token: user.token, method: 'POST', body: { task: 'TRAIN', attribute: 'shooting' },
  });
  assert.deepStrictEqual([result.status, result.body.error], [422, 'ENERGY_TOO_LOW']);
});

test('scouting reports unlock after a real timer and count completed reports only', async () => {
  const scout = await createUser();
  const target = await createUser();
  const targetPlayer = (await call('/squad', { token: target.token })).body.players[0];
  const started = await call('/scouting', {
    token: scout.token, method: 'POST', body: { playerId: targetPlayer.id },
  });
  assert.strictEqual(started.status, 202);
  const duration = Date.parse(started.body.finishes_at) - Date.parse(started.body.started_at);
  assert.ok(duration >= 60 * 60 * 1000 && duration <= 4 * 60 * 60 * 1000);

  const anotherPlayer = (await call('/squad', { token: target.token })).body.players[1];
  assert.strictEqual((await call('/scouting', {
    token: scout.token, method: 'POST', body: { playerId: anotherPlayer.id },
  })).status, 409);

  clock = new Date(Date.parse(started.body.finishes_at) - 1);
  const locked = await call(`/scouting/reports/${started.body.id}`, { token: scout.token });
  assert.deepStrictEqual([locked.status, locked.body.status], [200, 'IN_PROGRESS']);
  assert.strictEqual(Object.hasOwn(locked.body, 'player'), false);
  assert.strictEqual((await call('/missions', { token: scout.token })).body.scouting.completed, 0);

  clock = new Date(started.body.finishes_at);
  const unlocked = await call(`/scouting/reports/${started.body.id}`, { token: scout.token });
  assert.deepStrictEqual([unlocked.body.status, unlocked.body.player.id], ['COMPLETED', targetPlayer.id]);
  assert.strictEqual((await call('/missions', { token: scout.token })).body.scouting.completed, 1);
  clock = new Date('2042-01-02T12:00:00Z');
});

test('unscouted player lists and profiles redact exact overall, potential and attributes', async () => {
  const viewer = await createUser();
  const owner = await createUser();
  const target = (await call('/squad', { token: owner.token })).body.players[0];
  const listing = await call('/players', { token: viewer.token });
  assert.strictEqual(listing.status, 200);
  const listed = listing.body.players.find((player) => player.id === target.id);
  assert.ok(listed);
  assert.deepStrictEqual([listed.ovr, listed.potential, listed.attributes], [null, null, null]);

  const profile = await call(`/players/${target.id}`, { token: viewer.token });
  assert.deepStrictEqual([profile.status, profile.body.ovr, profile.body.potential, profile.body.attributes],
    [200, null, null, null]);
});
