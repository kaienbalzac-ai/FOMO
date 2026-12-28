'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../server/api/app');
const { createTestPool } = require('./support/pool');
const { generateFreeAgent } = require('../shared/starter');
const { createSeason, scheduleLeagues } = require('../server/src/schedule');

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
    body: body && (typeof body === 'string' ? body : JSON.stringify(body)),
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

test('season market listings support bot transfers, ledger settlement and offer withdrawal', async () => {
  const buyer = await createUser();
  const season = await createSeason(pool, 2042, 1);
  await scheduleLeagues(pool, season, 'ASIA');
  const market = await call('/market', { token: buyer.token });
  assert.strictEqual(market.status, 200);
  assert.ok(market.body.players.length > 0);
  assert.strictEqual(market.body.loans, 'COMING_SOON');

  const freeAgent = market.body.players.find((player) => !player.sellerIsBot && !player.sellerClubId);
  assert.ok(freeAgent);
  const freeAgentProfile = await call(`/players/${freeAgent.id}`, { token: buyer.token });
  assert.deepStrictEqual([freeAgentProfile.status, freeAgentProfile.body.ovr,
    freeAgentProfile.body.potential, freeAgentProfile.body.attributes], [200, null, null, null]);
  const storedFreeAgent = await pool.query(
    `SELECT p.position, p.attributes, count(h.player_id)::int AS hidden_rows
       FROM players p LEFT JOIN player_hidden h ON h.player_id=p.id
      WHERE p.id=$1 GROUP BY p.id`, [freeAgent.id]);
  assert.strictEqual(storedFreeAgent.rows[0].hidden_rows, 1);
  assert.strictEqual(Object.keys(storedFreeAgent.rows[0].attributes).length,
    storedFreeAgent.rows[0].position === 'GK' ? 10 : 17);

  const botListing = market.body.players.find((player) => player.sellerIsBot);
  assert.ok(botListing);
  assert.deepStrictEqual([botListing.ovr, botListing.potential, botListing.attributes], [null, null, null]);
  const sellerClubId = (await pool.query('SELECT club_id FROM players WHERE id=$1', [botListing.id])).rows[0].club_id;
  const hiddenOverall = (await pool.query('SELECT ovr FROM players WHERE id=$1', [botListing.id])).rows[0].ovr;
  assert.strictEqual(botListing.wageDemandCr, Math.floor(hiddenOverall / 5) * 5000);
  const atAsk = { amountCr: botListing.askingFeeCr };

  const fullAttempt = await call(`/market/players/${botListing.id}/offers`, {
    token: buyer.token, method: 'POST', body: atAsk,
  });
  assert.deepStrictEqual([fullAttempt.status, fullAttempt.body.error], [409, 'SQUAD_FULL']);

  const squad = (await call('/squad', { token: buyer.token })).body.players;
  const released = await call(`/players/${squad.find((player) => player.position !== 'GK').id}`, {
    token: buyer.token, method: 'DELETE',
  });
  assert.strictEqual(released.status, 200);
  const seller = await createUser();
  const pendingPlayer = (await call('/squad', { token: seller.token })).body.players[0];
  await pool.query('INSERT INTO market_listings(player_id, asking_fee_cr) VALUES ($1,200000)', [pendingPlayer.id]);
  const pending = await call(`/market/players/${pendingPlayer.id}/offers`, {
    token: buyer.token, method: 'POST', body: { amountCr: 199999 },
  });
  assert.deepStrictEqual([pending.status, pending.body.status], [202, 'PENDING']);
  const withdrawn = await call(`/market/offers/${pending.body.id}`, { token: buyer.token, method: 'DELETE' });
  assert.deepStrictEqual([withdrawn.status, withdrawn.body.status], [200, 'WITHDRAWN']);

  const transferred = await call(`/market/players/${botListing.id}/offers`, {
    token: buyer.token, method: 'POST', body: atAsk,
  });
  assert.deepStrictEqual([transferred.status, transferred.body.status], [200, 'ACCEPTED']);
  const moved = await pool.query('SELECT club_id FROM players WHERE id=$1', [botListing.id]);
  assert.strictEqual(moved.rows[0].club_id,
    (await pool.query('SELECT id FROM clubs WHERE user_id=$1', [buyer.userId])).rows[0].id);
  const replacement = await pool.query(
    `SELECT count(*)::int AS players FROM players WHERE club_id=$1`,
    [sellerClubId]);
  assert.strictEqual(replacement.rows[0].players, 25);
  assert.ok((await pool.query(
    `SELECT 1 FROM cr_ledger WHERE club_id=$1 AND amount=-$2::bigint`,
    [(await pool.query('SELECT id FROM clubs WHERE user_id=$1', [buyer.userId])).rows[0].id, botListing.askingFeeCr])).rows.length);
});

test('only PUT /settings/club accepts bodies above 10,000 bytes, up to 800,000', async () => {
  const rawBody = (size) => `{"x":"${'a'.repeat(size - 8)}"}`;
  assert.strictEqual(Buffer.byteLength(rawBody(10001)), 10001);
  assert.strictEqual(Buffer.byteLength(rawBody(800000)), 800000);

  assert.strictEqual((await call('/settings/club', {
    method: 'PUT', body: rawBody(10001),
  })).status, 401);
  assert.strictEqual((await call('/settings/club', {
    method: 'PUT', body: rawBody(800000),
  })).status, 401);
  assert.strictEqual((await call('/settings/club', {
    method: 'PUT', body: rawBody(800001),
  })).status, 413);
  assert.strictEqual((await call('/settings/club', {
    method: 'POST', body: rawBody(10001),
  })).status, 413);
  assert.strictEqual((await call('/unknown', {
    method: 'PUT', body: rawBody(10001),
  })).status, 413);
});
