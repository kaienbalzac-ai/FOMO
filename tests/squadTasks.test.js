'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../server/api/app');
const { createTestPool } = require('./support/pool');

let pool, server, base, n = 0;
let clock = new Date('2027-01-02T12:00:00Z');

test.before(async () => {
  pool = createTestPool();
  server = createApp({ pool, now: () => new Date(clock) });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.beforeEach(() => { clock = new Date('2027-01-02T12:00:00Z'); });
test.after(async () => {
  server.close();
  await pool.query('TRUNCATE users, clubs, seasons CASCADE');
  await pool.end();
});

async function call(path, { token, body, method = 'POST' } = {}) {
  const response = await fetch(base + path, {
    method,
    headers: { ...(token && { authorization: `Bearer ${token}` }) },
    body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
  });
  return { status: response.status, body: await response.json() };
}

async function newUser() {
  const id = ++n;
  const response = await call('/auth/register', {
    body: { username: `squad_${id}`, password: 'correct horse', clubName: `Squad ${id}`, continent: 'ASIA' },
  });
  assert.strictEqual(response.status, 201);
  return response.body;
}

test('squad player list exposes football status and compact profile detail data', async () => {
  const user = await newUser();
  const squad = await call('/squad', { token: user.token, method: 'GET' });
  assert.strictEqual(squad.status, 200);
  assert.strictEqual(squad.body.players.length, 25);
  assert.ok(squad.body.players.every((player) => ['FIRST_ELEVEN', 'RESERVE', 'IDLE'].includes(player.squadStatus)));
  assert.ok(squad.body.players.every((player) => player.age >= 15 && player.countryCode && player.energy === 100));
  assert.strictEqual(squad.body.players.filter((player) => player.squadStatus === 'FIRST_ELEVEN').length, 11);

  const player = squad.body.players[0];
  const profile = await call(`/squad/players/${player.id}/profile`, { token: user.token, method: 'GET' });
  assert.strictEqual(profile.status, 200);
  assert.deepStrictEqual(
    [profile.body.age, profile.body.position, profile.body.preferredFootRating, profile.body.contract.type, profile.body.contract.status],
    [player.age, player.position, player.preferredFootRating, 'Full-Time', 'Not For Sale'],
  );
  assert.ok(profile.body.potential >= profile.body.ovr);
  assert.ok(Array.isArray(profile.body.chemistry));
  assert.ok(Array.isArray(profile.body.awards));
  assert.ok(Array.isArray(profile.body.recentForm));

  const other = await newUser();
  const forbidden = await call(`/squad/players/${player.id}/profile`, { token: other.token, method: 'GET' });
  assert.deepStrictEqual([forbidden.status, forbidden.body.error], [404, 'SQUAD_PLAYER_NOT_FOUND']);
});

test('training and rest tasks apply validated impacts to selected squad members', async () => {
  const user = await newUser();
  const squad = await call('/squad', { token: user.token, method: 'GET' });
  const [first, second] = squad.body.players;
  await pool.query(
    'UPDATE players SET ovr=50, potential=70 WHERE id=ANY($1::uuid[])', [[first.id, second.id]]);
  const before = (await pool.query(
    'SELECT id, ovr, experience, morale, energy, attributes FROM players WHERE id=ANY($1::uuid[]) ORDER BY id',
    [[first.id, second.id]])).rows;

  const invalid = await call('/squad/tasks', {
    token: user.token, body: { taskType: 'TRAINING', durationHours: 2, playerIds: [first.id] },
  });
  assert.deepStrictEqual([invalid.status, invalid.body.error], [400, 'BAD_SQUAD_TASK']);
  const duplicate = await call('/squad/tasks', {
    token: user.token, body: { taskType: 'REST', durationHours: 1, playerIds: [first.id, first.id] },
  });
  assert.deepStrictEqual([duplicate.status, duplicate.body.error], [400, 'BAD_SQUAD_TASK']);

  const training = await call('/squad/tasks', {
    token: user.token, body: { taskType: 'TRAINING', durationHours: 1, playerIds: [first.id, second.id] },
  });
  assert.strictEqual(training.status, 202);
  assert.deepStrictEqual(training.body.players.map((player) => player.experienceGained), [10, 10]);
  clock = new Date(Date.parse(training.body.finishesAt));
  await call('/squad', { token: user.token, method: 'GET' });
  const afterTraining = (await pool.query(
    'SELECT id, ovr, experience, morale, energy, attributes FROM players WHERE id=ANY($1::uuid[]) ORDER BY id',
    [[first.id, second.id]])).rows;
  assert.ok(afterTraining.every((player) => Number(player.experience) === 10 && Number(player.ovr) === 51));
  assert.ok(afterTraining.every((player) => Number(player.energy) === 95));
  for (const beforePlayer of before) {
    const afterPlayer = afterTraining.find((player) => player.id === beforePlayer.id);
    assert.deepStrictEqual(
      Object.keys(beforePlayer.attributes).map((key) => afterPlayer.attributes[key] - beforePlayer.attributes[key]),
      Object.keys(beforePlayer.attributes).map(() => 1),
    );
  }

  const rest = await call('/squad/tasks', {
    token: user.token, body: { taskType: 'REST', durationHours: 3, playerIds: [first.id] },
  });
  assert.strictEqual(rest.status, 202);
  clock = new Date(Date.parse(rest.body.finishesAt));
  await call('/squad', { token: user.token, method: 'GET' });
  const afterRest = (await pool.query(
    'SELECT morale, energy, experience FROM players WHERE id=$1', [first.id])).rows[0];
  assert.deepStrictEqual([Number(afterRest.morale), Number(afterRest.energy), Number(afterRest.experience)], [56, 100, 10]);
  const history = await pool.query(
    'SELECT task_type, duration_hours FROM squad_tasks ORDER BY completed_at_utc, id');
  assert.deepStrictEqual(history.rows.map((task) => [task.task_type, task.duration_hours]), [['TRAINING', 1], ['REST', 3]]);
});

test('squad tasks reject players outside the current club', async () => {
  const owner = await newUser();
  const other = await newUser();
  const squad = await call('/squad', { token: other.token, method: 'GET' });
  const response = await call('/squad/tasks', {
    token: owner.token,
    body: { taskType: 'REST', durationHours: 1, playerIds: [squad.body.players[0].id] },
  });
  assert.deepStrictEqual([response.status, response.body.error], [404, 'SQUAD_PLAYER_NOT_FOUND']);
});

test('tasks wait for the server-clock finish time and expose busy players', async () => {
  const user = await newUser();
  const player = (await call('/squad', { token: user.token, method: 'GET' })).body.players[0];
  await pool.query('UPDATE players SET ovr=50, potential=70, energy=4 WHERE id=$1', [player.id]);
  const tooTired = await call('/squad/tasks', {
    token: user.token, body: { taskType: 'TRAINING', durationHours: 1, playerIds: [player.id] },
  });
  assert.deepEqual([tooTired.status, tooTired.body.error], [409, 'INSUFFICIENT_ENERGY']);
  await pool.query('UPDATE players SET energy=100 WHERE id=$1', [player.id]);

  const started = await call('/squad/tasks', {
    token: user.token, body: { taskType: 'TRAINING', durationHours: 1, playerIds: [player.id] },
  });
  assert.equal(started.status, 202);
  assert.equal(Date.parse(started.body.finishesAt) - Date.parse(started.body.startedAt), 60 * 60 * 1000);

  const playerWhileBusy = (await call('/squad', { token: user.token, method: 'GET' })).body.players
    .find((candidate) => candidate.id === player.id);
  assert.equal(playerWhileBusy.taskFinishesAt, started.body.finishesAt);
  assert.equal((await call('/squad/tasks', {
    token: user.token, body: { taskType: 'REST', durationHours: 1, playerIds: [player.id] },
  })).status, 409);

  const before = (await pool.query('SELECT ovr, experience, energy FROM players WHERE id=$1', [player.id])).rows[0];
  assert.deepEqual([Number(before.ovr), Number(before.experience), Number(before.energy)], [50, 0, 100]);
  clock = new Date(Date.parse(started.body.finishesAt) - 1);
  await call('/squad', { token: user.token, method: 'GET' });
  const stillRunning = (await pool.query('SELECT completed_at_utc FROM squad_tasks WHERE id=$1', [started.body.taskId])).rows[0];
  assert.equal(stillRunning.completed_at_utc, null);

  clock = new Date(started.body.finishesAt);
  await call('/squad', { token: user.token, method: 'GET' });
  const after = (await pool.query('SELECT ovr, experience, energy FROM players WHERE id=$1', [player.id])).rows[0];
  assert.deepEqual([Number(after.ovr), Number(after.experience), Number(after.energy)], [51, 10, 95]);
});
