'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../server/api/app');
const { createTestPool } = require('./support/pool');

let pool, server, base, sequence = 0;
let clock = new Date('2027-01-02T12:00:00Z');

test.before(async () => {
  pool = createTestPool();
  server = createApp({ pool, now: () => new Date(clock) });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  server.close();
  await pool.query('TRUNCATE users, clubs, seasons CASCADE');
  await pool.end();
});

async function call(path, { token, body, method = body ? 'POST' : 'GET' } = {}) {
  const response = await fetch(base + path, {
    method,
    headers: {
      ...(token && { authorization: `Bearer ${token}` }),
      ...(body && { 'content-type': 'application/json' }),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: response.status, body: await response.json() };
}

async function newUser() {
  sequence += 1;
  const response = await call('/auth/register', {
    body: { username: `club_finance_${sequence}`, password: 'correct horse', clubName: `Finance ${sequence}`, continent: 'EUROPE' },
  });
  assert.equal(response.status, 201);
  return response.body;
}

test('finance reports ledger activity and current daily player wage commitments', async () => {
  const user = await newUser();
  const result = await call('/finance', { token: user.token });
  assert.equal(result.status, 200);
  assert.ok(result.body.balanceCr > 0);
  assert.ok(result.body.dailyWageCr > 0);
  assert.equal(result.body.days.length, 7);
  assert.ok(result.body.wageCommitments.length > 0);
  assert.ok(result.body.history.some((entry) => entry.reason === 'STARTER_KIT'));
  assert.strictEqual(result.body.wagesOwedCr, 0);
  assert.strictEqual(new Date(result.body.nextPaydayUtc).getUTCDay(), 1);
});

test('sponsorship activation pays once and completed training missions are claimable once', async () => {
  const user = await newUser();
  const before = (await call('/finance', { token: user.token })).body.balanceCr;
  const activated = await call('/sponsorship/contracts/activate', {
    token: user.token, body: { slot: 1, sponsorId: 'northstar' },
  });
  assert.equal(activated.status, 200);
  assert.equal(activated.body.bonusCr, 50000);
  assert.equal((await call('/finance', { token: user.token })).body.balanceCr, before + 50000);

  const duplicate = await call('/sponsorship/contracts/activate', {
    token: user.token, body: { slot: 2, sponsorId: 'northstar' },
  });
  assert.deepEqual([duplicate.status, duplicate.body.error], [409, 'SPONSOR_SLOT_OCCUPIED']);

  const player = (await pool.query(
    'SELECT id FROM players WHERE club_id=(SELECT id FROM clubs WHERE user_id=$1) LIMIT 1', [user.userId])).rows[0];
  const task = await call('/squad/tasks', {
    token: user.token, body: { taskType: 'TRAINING', durationHours: 3, playerIds: [player.id] },
  });
  assert.equal(task.status, 202);

  const missions = await call('/sponsorship', { token: user.token });
  const trainingMission = missions.body.missions.find((mission) => mission.id === 'training_daily');
  assert.equal(trainingMission.progress, 2);

  clock = new Date(task.body.finishesAt);
  const completedMissions = await call('/sponsorship', { token: user.token });
  const completedTrainingMission = completedMissions.body.missions.find((mission) => mission.id === 'training_daily');
  assert.equal(completedTrainingMission.progress, 2);
  const claim = await call('/sponsorship/missions/training_daily/claim', { token: user.token, body: {} });
  assert.equal(claim.status, 200);
  const duplicateClaim = await call('/sponsorship/missions/training_daily/claim', { token: user.token, body: {} });
  assert.deepEqual([duplicateClaim.status, duplicateClaim.body.error], [409, 'SPONSOR_MISSION_ALREADY_CLAIMED']);
  assert.equal((await call('/sponsorship', { token: user.token })).body.missions
    .find((mission) => mission.id === 'training_daily').claimed, true);
});

test('sponsorship training mission counts hours as soon as training is assigned', async () => {
  clock = new Date('2027-01-03T12:00:00Z');
  const user = await newUser();
  const player = (await call('/squad', { token: user.token })).body.players[0];
  const task = await call('/squad/tasks', {
    token: user.token, body: { taskType: 'TRAINING', durationHours: 1, playerIds: [player.id] },
  });
  assert.equal(task.status, 202);

  const mission = (await call('/sponsorship', { token: user.token })).body.missions
    .find((item) => item.id === 'training_daily');
  assert.equal(mission.progress, 1);
  const activeTask = (await pool.query(
    'SELECT completed_at_utc FROM squad_tasks WHERE id=$1', [task.body.taskId])).rows[0];
  assert.equal(activeTask.completed_at_utc, null);
});

test('club settings persist country and validate uploaded logo image data', async () => {
  const user = await newUser();
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j8ioAAAAASUVORK5CYII=';
  const saved = await call('/settings/club', {
    token: user.token, method: 'PUT', body: { clubName: 'United Club', countryCode: 'JP', logoData: png },
  });
  assert.equal(saved.status, 200);
  assert.deepEqual([saved.body.clubName, saved.body.countryCode, saved.body.logoData], ['United Club', 'JP', png]);

  const settings = await call('/settings/club', { token: user.token });
  assert.deepEqual([settings.body.clubName, settings.body.countryCode, settings.body.logoData], ['United Club', 'JP', png]);
  const countries = await call('/settings/countries', { token: user.token });
  assert.equal(countries.body[0].name, 'Afghanistan');
  assert.equal(countries.body.at(-1).name, 'Zimbabwe');

  const invalid = await call('/settings/club', {
    token: user.token, method: 'PUT', body: { logoData: 'data:image/png;base64,ZmFrZQ==' },
  });
  assert.deepEqual([invalid.status, invalid.body.error], [400, 'BAD_CLUB_LOGO']);
});

test('only PUT /settings/club accepts bodies above 10000 bytes, with an 800000-byte ceiling', async () => {
  const user = await newUser();
  const pngBytes = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.alloc(9000)]);
  const logoData = `data:image/png;base64,${pngBytes.toString('base64')}`;
  const settings = await call('/settings/club', {
    token: user.token,
    method: 'PUT',
    body: { logoData, padding: 'x'.repeat(12000) },
  });
  assert.equal(settings.status, 200);

  const oversizedElsewhere = await call('/settings/club-name', {
    token: user.token,
    method: 'PUT',
    body: { clubName: 'Large Body', padding: 'x'.repeat(12000) },
  });
  assert.deepEqual([oversizedElsewhere.status, oversizedElsewhere.body.error], [413, 'TOO_LARGE']);

  const oversizedClubSettings = await call('/settings/club', {
    token: user.token,
    method: 'PUT',
    body: { logoData, padding: 'x'.repeat(800000) },
  });
  assert.deepEqual([oversizedClubSettings.status, oversizedClubSettings.body.error], [413, 'TOO_LARGE']);
});
