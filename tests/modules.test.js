'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../server/api/app');
const { createTestPool } = require('./support/pool');
const { generateFreeAgent } = require('../shared/starter');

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

test('free agent generation includes positional attributes, hidden data and bounded potential', () => {
  let seed = 0;
  const rng = (n) => (seed++ % n);
  for (const position of ['GK', 'CB', 'FB', 'DM', 'CM', 'AM', 'W', 'ST']) {
    const player = generateFreeAgent(position, rng);
    assert.strictEqual(player.position, position);
    assert.strictEqual(Object.keys(player.attributes).length, position === 'GK' ? 10 : 17);
    assert.ok(player.potential >= player.ovr && player.potential <= Math.min(99, player.ovr + 20));
    assert.deepStrictEqual(Object.keys(player.hidden).sort(),
      ['consistency', 'dirtiness', 'important_matches', 'injury_proneness', 'versatility']);
  }
});

test('seeded players have backfilled potential and hidden rows', async () => {
  const user = await createUser();
  const result = await pool.query(
    `SELECT p.ovr, p.potential, count(h.player_id)::int AS hidden_rows
       FROM players p JOIN clubs c ON c.id=p.club_id
       LEFT JOIN player_hidden h ON h.player_id=p.id
      WHERE c.user_id=$1 GROUP BY p.id`, [user.userId]);
  assert.strictEqual(result.rows.length, 25);
  for (const player of result.rows) {
    assert.ok(player.potential >= player.ovr && player.potential <= Math.min(99, player.ovr + 20));
    assert.strictEqual(player.hidden_rows, 1);
  }
});

test('squad capacity includes unlocked slot talents and player release enforces both minimums', async () => {
  const user = await createUser();
  let squad = (await call('/squad', { token: user.token })).body;
  assert.deepStrictEqual(squad.squadLimit, { used: 25, max: 25 });
  await pool.query('INSERT INTO talent_unlocks(user_id, node_id) VALUES ($1,1)', [user.userId]);
  squad = (await call('/squad', { token: user.token })).body;
  assert.deepStrictEqual(squad.squadLimit, { used: 25, max: 26 });

  const keepers = squad.players.filter((player) => player.position === 'GK');
  assert.strictEqual((await call(`/players/${keepers[0].id}`, {
    token: user.token, method: 'DELETE',
  })).status, 200);
  assert.deepStrictEqual((await call(`/players/${keepers[1].id}`, {
    token: user.token, method: 'DELETE',
  })).body.error, 'MIN_GOALKEEPERS');

  const outfield = squad.players.filter((player) => player.position !== 'GK');
  for (const player of outfield.slice(0, 6)) {
    assert.strictEqual((await call(`/players/${player.id}`, {
      token: user.token, method: 'DELETE',
    })).status, 200);
  }
  const blocked = await call(`/players/${outfield[6].id}`, { token: user.token, method: 'DELETE' });
  assert.deepStrictEqual([blocked.status, blocked.body.error], [409, 'MIN_SQUAD_SIZE']);
  squad = (await call('/squad', { token: user.token })).body;
  assert.deepStrictEqual(squad.squadLimit, { used: 18, max: 26 });
});
