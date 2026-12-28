'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../server/api/app');
const { createTestPool } = require('./support/pool');
const { createFreeAgent } = require('../server/src/recruitment');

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
    body: { username: `recruit_${id}`, password: 'correct horse', clubName: `Recruit ${id}`, continent: 'ASIA' },
  });
  assert.strictEqual(response.status, 201);
  return response.body;
}

async function seedFreeAgents(count = 1) {
  const ids = [];
  for (let index = 0; index < count; index += 1) {
    const player = (await pool.query(
      `INSERT INTO players(name,position,is_goalkeeper,ovr,attributes)
       VALUES ($1,'ST',FALSE,56,'{"shooting":58,"movement":57}') RETURNING id`,
      [`Test Free Agent ${++n}`])).rows[0];
    await pool.query(
      `INSERT INTO recruitment_market(player_id,listing_type,asking_fee_cr) VALUES ($1,'FREE_AGENT',0)`,
      [player.id]);
    ids.push(player.id);
  }
  return ids;
}

test('recruitment scouting produces estimated ranges and reports can be shortlisted or rejected', async () => {
  const user = await newUser();
  await seedFreeAgents(2);
  const overview = await call('/recruitment', { token: user.token, method: 'GET' });
  assert.strictEqual(overview.status, 200);
  assert.ok(overview.body.budget.overallBalanceCr >= 0);
  assert.ok(overview.body.budget.wageBudgetCr > 0);
  const players = await call('/recruitment/players?type=FREE_AGENT', { token: user.token, method: 'GET' });
  assert.strictEqual(players.status, 200);
  assert.ok(players.body.players.length >= 2);

  const scout = (await pool.query(
    `SELECT id FROM staff WHERE club_id=(SELECT id FROM clubs WHERE user_id=$1) AND role='SCOUT'`, [user.userId])).rows[0];
  assert.ok(scout);
  const first = players.body.players[0];
  const started = await call('/recruitment/scouting', {
    token: user.token,
    body: { playerId: first.id, staffId: scout.id, durationHours: 1 },
  });
  assert.deepStrictEqual([started.status, started.body.scoutedPercent], [202, 25]);
  assert.equal((await call('/recruitment/reports', { token: user.token, method: 'GET' })).body.reports.length, 0);
  clock = new Date(started.body.finishesAt);
  let reports = await call('/recruitment/reports', { token: user.token, method: 'GET' });
  assert.strictEqual(reports.body.reports[0].scoutedPercent, 25);
  assert.ok(reports.body.reports[0].ability.min < reports.body.reports[0].ability.max);

  const shortlisted = await call(`/recruitment/reports/${first.id}/shortlist`, { token: user.token });
  assert.strictEqual(shortlisted.body.status, 'SHORTLISTED');
  reports = await call('/recruitment/reports', { token: user.token, method: 'GET' });
  assert.strictEqual(reports.body.reports[0].status, 'SHORTLISTED');
  await call(`/recruitment/reports/${first.id}/reject`, { token: user.token });
  const remaining = await call('/recruitment/players?type=FREE_AGENT', { token: user.token, method: 'GET' });
  assert.ok(!remaining.body.players.some((player) => player.id === first.id));
});

test('free-agent signings and transfer offers enforce the club wage and cash budgets', async () => {
  const user = await newUser();
  await seedFreeAgents();
  const freeAgents = await call('/recruitment/players?type=FREE_AGENT', { token: user.token, method: 'GET' });
  const freeAgent = freeAgents.body.players[0];
  const tooExpensive = await call('/recruitment/agreements', {
    token: user.token, body: { playerId: freeAgent.id, wageCr: 100000 },
  });
  assert.deepStrictEqual([tooExpensive.status, tooExpensive.body.error], [409, 'INSUFFICIENT_WAGE_BUDGET']);

  await pool.query('UPDATE clubs SET squad_slots_max=35 WHERE user_id=$1', [user.userId]);
  const agreement = await call('/recruitment/agreements', {
    token: user.token, body: { playerId: freeAgent.id, wageCr: 100 },
  });
  assert.strictEqual(agreement.status, 201);
  const signed = await call(`/recruitment/agreements/${agreement.body.id}/complete`, { token: user.token });
  assert.strictEqual(signed.status, 200);
  const player = await pool.query('SELECT club_id FROM players WHERE id=$1', [freeAgent.id]);
  assert.strictEqual(player.rows[0].club_id, (await pool.query('SELECT id FROM clubs WHERE user_id=$1', [user.userId])).rows[0].id);

  const marketClub = (await pool.query(
    `INSERT INTO clubs(name, continent) VALUES ('Market Club','ASIA') RETURNING id`)).rows[0];
  const marketPlayer = (await pool.query(
    `INSERT INTO players(club_id,name,position,is_goalkeeper,ovr,attributes)
     VALUES ($1,'Market Striker','ST',FALSE,60,'{}') RETURNING id`, [marketClub.id])).rows[0];
  await pool.query(
    `INSERT INTO recruitment_market(player_id,listing_type,asking_fee_cr) VALUES ($1,'TRANSFER_LIST',5000)`,
    [marketPlayer.id]);

  await pool.query('UPDATE clubs SET club_balance_cash=4999 WHERE user_id=$1', [user.userId]);
  const unaffordable = await call('/recruitment/offers', {
    token: user.token, body: { playerId: marketPlayer.id, feeCr: 5000, wageCr: 100, type: 'TRANSFER' },
  });
  assert.deepStrictEqual([unaffordable.status, unaffordable.body.error], [409, 'INSUFFICIENT_BUDGET']);

  await pool.query('UPDATE clubs SET club_balance_cash=100000 WHERE user_id=$1', [user.userId]);
  const wageBlocked = await call('/recruitment/offers', {
    token: user.token, body: { playerId: marketPlayer.id, feeCr: 5000, wageCr: 100000, type: 'TRANSFER' },
  });
  assert.deepStrictEqual([wageBlocked.status, wageBlocked.body.error], [409, 'INSUFFICIENT_WAGE_BUDGET']);
  const offer = await call('/recruitment/offers', {
    token: user.token, body: { playerId: marketPlayer.id, feeCr: 5000, wageCr: 100, type: 'TRANSFER' },
  });
  assert.strictEqual(offer.status, 201);
  const summary = await call('/recruitment', { token: user.token, method: 'GET' });
  assert.strictEqual(summary.body.offers.transfer.sent, 1);
});

test('club name setting updates the name surfaced to the homepage', async () => {
  const user = await newUser();
  const saved = await call('/settings/club-name', { token: user.token, method: 'PUT', body: { clubName: 'United FC' } });
  assert.deepStrictEqual([saved.status, saved.body.clubName], [200, 'United FC']);
  const me = await call('/me', { token: user.token, method: 'GET' });
  assert.strictEqual(me.body.clubName, 'United FC');
});

test('scouting reports unlock after their timer and a scout cannot take another job', async () => {
  const user = await newUser();
  await seedFreeAgents(2);
  const players = (await call('/recruitment/players?type=FREE_AGENT', { token: user.token, method: 'GET' })).body.players;
  const scout = (await pool.query(
    `SELECT id FROM staff WHERE club_id=(SELECT id FROM clubs WHERE user_id=$1) AND role='SCOUT'`, [user.userId])).rows[0];

  const started = await call('/recruitment/scouting', {
    token: user.token, body: { playerId: players[0].id, staffId: scout.id, durationHours: 2 },
  });
  assert.equal(started.status, 202);
  assert.equal(Date.parse(started.body.finishesAt) - Date.parse(started.body.startedAt), 2 * 60 * 60 * 1000);
  assert.equal((await call('/recruitment/reports', { token: user.token, method: 'GET' })).body.reports.length, 0);
  assert.deepEqual((await call('/recruitment/scouting', {
    token: user.token, body: { playerId: players[1].id, staffId: scout.id, durationHours: 1 },
  })).status, 409);

  clock = new Date(Date.parse(started.body.finishesAt) - 1);
  assert.equal((await call('/recruitment/reports', { token: user.token, method: 'GET' })).body.reports.length, 0);
  clock = new Date(started.body.finishesAt);
  const reports = await call('/recruitment/reports', { token: user.token, method: 'GET' });
  assert.equal(reports.body.reports.length, 1);
  assert.equal(reports.body.reports[0].scoutedPercent, 50);
  const mission = (await call('/sponsorship', { token: user.token, method: 'GET' })).body.missions
    .find((item) => item.id === 'scout_weekly');
  assert.equal(mission.progress, 1);
});

test('unscouted market players expose no exact abilities or potential', async () => {
  const user = await newUser();
  const [playerId] = await seedFreeAgents();
  const stored = (await pool.query(
    'SELECT ovr, potential, attributes FROM players WHERE id=$1', [playerId])).rows[0];
  const listed = (await call('/recruitment/players?type=FREE_AGENT', {
    token: user.token, method: 'GET',
  })).body.players.find((player) => player.id === playerId);
  assert.deepEqual([listed.ovr, listed.potential, listed.attributes], [null, null, null]);

  const scout = (await pool.query(
    `SELECT id FROM staff WHERE club_id=(SELECT id FROM clubs WHERE user_id=$1) AND role='SCOUT'`, [user.userId])).rows[0];
  const scouting = await call('/recruitment/scouting', {
    token: user.token, body: { playerId, staffId: scout.id, durationHours: 2 },
  });
  clock = new Date(scouting.body.finishesAt);
  const report = (await call('/recruitment/reports', { token: user.token, method: 'GET' })).body.reports[0];
  assert.equal(report.ovr, null);
  assert.ok(report.potential.min < report.potential.max);
  assert.ok(Object.values(report.attributes).every((range) => range.min < range.max));
  assert.deepEqual(stored.attributes, (await pool.query(
    'SELECT attributes FROM players WHERE id=$1', [playerId])).rows[0].attributes);

  const fullScout = await call('/recruitment/scouting', {
    token: user.token, body: { playerId, staffId: scout.id, durationHours: 4 },
  });
  clock = new Date(fullScout.body.finishesAt);
  const fullyScouted = (await call('/recruitment/players?type=FREE_AGENT', {
    token: user.token, method: 'GET',
  })).body.players.find((player) => player.id === playerId);
  assert.deepEqual([fullyScouted.ovr, fullyScouted.potential, fullyScouted.attributes],
    [Number(stored.ovr), Number(stored.potential), stored.attributes]);
});

test('generated free agents include the full positional attribute set and hidden data', async () => {
  const positionalAttributes = {
    GK: ['agility','handling','kicking','reflexes','throwing','decisions','leadership','positioning','teamwork','strength'],
    CB: ['aerial','crossing','dribbling','passing','shooting','tackling','technique','aggression','creativity','decisions','leadership','movement','positioning','teamwork','pace','stamina','strength'],
    FB: ['aerial','crossing','dribbling','passing','shooting','tackling','technique','aggression','creativity','decisions','leadership','movement','positioning','teamwork','pace','stamina','strength'],
    DM: ['aerial','crossing','dribbling','passing','shooting','tackling','technique','aggression','creativity','decisions','leadership','movement','positioning','teamwork','pace','stamina','strength'],
    CM: ['aerial','crossing','dribbling','passing','shooting','tackling','technique','aggression','creativity','decisions','leadership','movement','positioning','teamwork','pace','stamina','strength'],
    AM: ['aerial','crossing','dribbling','passing','shooting','tackling','technique','aggression','creativity','decisions','leadership','movement','positioning','teamwork','pace','stamina','strength'],
    W: ['aerial','crossing','dribbling','passing','shooting','tackling','technique','aggression','creativity','decisions','leadership','movement','positioning','teamwork','pace','stamina','strength'],
    ST: ['aerial','crossing','dribbling','passing','shooting','tackling','technique','aggression','creativity','decisions','leadership','movement','positioning','teamwork','pace','stamina','strength'],
  };
  const ids = [];
  for (const [index, position] of Object.keys(positionalAttributes).entries()) {
    ids.push(await createFreeAgent(pool, { name: `Position Agent ${index}`, position, ovr: 70 }));
  }
  const { rows } = await pool.query(
    `SELECT p.position, p.ovr, p.potential, p.attributes, h.consistency, h.important_matches,
            h.injury_proneness, h.dirtiness, h.versatility
       FROM players p JOIN player_hidden h ON h.player_id=p.id
      WHERE p.id=ANY($1::uuid[])`, [ids]);
  assert.equal(rows.length, Object.keys(positionalAttributes).length);
  for (const player of rows) {
    assert.deepEqual(Object.keys(player.attributes).sort(), positionalAttributes[player.position].sort());
    assert.ok(player.potential >= player.ovr && player.potential <= Math.min(99, player.ovr + 20));
    for (const key of ['consistency','important_matches','injury_proneness','dirtiness','versatility']) {
      assert.ok(player[key] >= 1 && player[key] <= 100);
    }
  }
});

test('new generated free agents persist complete positional and hidden data', async () => {
  let draw = 0;
  const rng = (max) => (draw += 1) % max;
  const ids = [];
  for (let index = 0; index < 12; index += 1) {
    ids.push(await createFreeAgent(pool, {
      name: `Generated Agent ${index}`, position: index === 0 ? 'GK' : 'ST', ovr: 70,
    }, rng));
  }
  const { rows } = await pool.query(
    `SELECT p.position, p.ovr, p.potential, p.attributes, h.consistency, h.important_matches,
            h.injury_proneness, h.dirtiness, h.versatility
       FROM players p JOIN player_hidden h ON h.player_id=p.id
      WHERE p.id=ANY($1::uuid[])`, [ids]);
  assert.equal(rows.length, ids.length);
  for (const player of rows) {
    const expected = player.position === 'GK'
      ? ['agility','handling','kicking','reflexes','throwing','decisions','leadership','positioning','teamwork','strength']
      : ['aerial','crossing','dribbling','passing','shooting','tackling','technique','aggression','creativity','decisions',
        'leadership','movement','positioning','teamwork','pace','stamina','strength'];
    assert.deepEqual(Object.keys(player.attributes).sort(), expected.sort());
    assert.ok(player.potential >= player.ovr && player.potential <= Math.min(99, player.ovr + 20));
    for (const key of ['consistency','important_matches','injury_proneness','dirtiness','versatility']) {
      assert.ok(player[key] >= 1 && player[key] <= 100);
    }
  }
  assert.ok(new Set(rows.filter((player) => player.position === 'ST').map((player) => player.potential)).size > 1);
});
