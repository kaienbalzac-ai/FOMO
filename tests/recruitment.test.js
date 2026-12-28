'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../server/api/app');
const { createTestPool } = require('./support/pool');
const { createFreeAgent } = require('../server/src/recruitment');
const { createSeason, scheduleLeagues } = require('../server/src/schedule');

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

  const playerData = (await pool.query('SELECT ovr, price_factor, wage_cr FROM players WHERE id=$1', [freeAgent.id])).rows[0];
  const signingWageCr = Math.max(100, Math.round(Number(playerData.ovr) * 10 * Number(playerData.price_factor)),
    Number(playerData.wage_cr));
  await pool.query('UPDATE clubs SET squad_slots_max=35 WHERE user_id=$1', [user.userId]);
  const agreement = await call('/recruitment/agreements', {
    token: user.token, body: { playerId: freeAgent.id, wageCr: signingWageCr },
  });
  assert.strictEqual(agreement.status, 201);
  const signed = await call(`/recruitment/agreements/${agreement.body.id}/complete`, { token: user.token });
  assert.strictEqual(signed.status, 200);
  const player = await pool.query('SELECT club_id FROM players WHERE id=$1', [freeAgent.id]);
  assert.strictEqual(player.rows[0].club_id, (await pool.query('SELECT id FROM clubs WHERE user_id=$1', [user.userId])).rows[0].id);

  const marketClub = (await pool.query('SELECT id FROM clubs WHERE user_id=$1', [ (await newUser()).userId ])).rows[0];
  const marketPlayer = (await pool.query(
    `INSERT INTO players(club_id,name,position,is_goalkeeper,ovr,attributes,price_factor)
     VALUES ($1,'Market Striker','ST',FALSE,60,'{}',1) RETURNING id`, [marketClub.id])).rows[0];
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
    token: user.token, body: { playerId: marketPlayer.id, feeCr: 5000, wageCr: 600, type: 'TRANSFER' },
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

test('private stable price factors drive wage demands and unscouted lists sort by name', async () => {
  const user = await newUser();
  const inputs = [
    { name: 'Zulu Price Agent', position: 'ST', ovr: 70 },
    { name: 'Alpha Price Agent', position: 'ST', ovr: 56 },
    { name: 'Mike Price Agent', position: 'ST', ovr: 63 },
  ];
  const ids = [];
  for (const input of inputs) ids.push(await createFreeAgent(pool, input));

  const stored = await pool.query(
    `SELECT id, ovr, wage_cr, price_factor FROM players WHERE id=ANY($1::uuid[])`, [ids]);
  assert.equal(stored.rows.length, inputs.length);
  assert.ok(stored.rows.every((player) => Number(player.price_factor) >= 0.85 && Number(player.price_factor) <= 1.15));
  assert.ok(new Set(stored.rows.map((player) => Number(player.price_factor))).size > 1);

  const listed = (await call('/recruitment/players?type=FREE_AGENT', {
    token: user.token, method: 'GET',
  })).body.players;
  const agents = listed.filter((player) => ids.includes(player.id));
  assert.deepEqual(agents.map((player) => player.name),
    ['Alpha Price Agent', 'Mike Price Agent', 'Zulu Price Agent']);
  for (const player of agents) {
    const source = stored.rows.find((row) => row.id === player.id);
    const expectedWage = Math.max(100, Math.round(Number(source.ovr) * 10 * Number(source.price_factor)),
      Number(source.wage_cr));
    assert.equal(player.minimumWageCr, expectedWage);
    assert.equal(player.wageCr, expectedWage);
    assert.equal(Object.hasOwn(player, 'price_factor'), false);
    assert.equal(Object.hasOwn(player, 'priceFactor'), false);
  }

  const selected = agents[0];
  const belowDemand = await call('/recruitment/agreements', {
    token: user.token, body: { playerId: selected.id, wageCr: selected.minimumWageCr - 1 },
  });
  assert.equal(belowDemand.body.error, 'WAGE_BELOW_MINIMUM');
  const atDemand = await call('/recruitment/agreements', {
    token: user.token, body: { playerId: selected.id, wageCr: selected.minimumWageCr },
  });
  assert.equal(atDemand.status, 201);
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

test('season scheduling lists bot players and a qualifying bid transfers one with a replacement and ledger', async () => {
  const user = await newUser();
  const season = await createSeason(pool, 2090, 1);
  await scheduleLeagues(pool, season, 'ASIA');
  const listed = (await pool.query(
    `SELECT p.id, p.club_id, p.position, p.ovr, p.wage_cr, p.price_factor, m.asking_fee_cr, c.club_balance_cash
       FROM recruitment_market m JOIN players p ON p.id=m.player_id JOIN clubs c ON c.id=p.club_id
       JOIN league_entries e ON e.club_id=c.id AND e.season_id=$1 AND e.continent='ASIA'
      WHERE c.user_id IS NULL AND m.listing_type='TRANSFER_LIST'
      ORDER BY p.id LIMIT 1`, [season])).rows[0];
  assert.ok(listed, 'season scheduling should list at least one bot player');
  assert.equal(Number(listed.asking_fee_cr),
    Math.max(1000, Math.round(Number(listed.ovr) * Number(listed.price_factor) * 1000)));

  const buyerClub = (await pool.query('SELECT id FROM clubs WHERE user_id=$1', [user.userId])).rows[0].id;
  const availablePlayer = (await call('/squad', { token: user.token, method: 'GET' })).body.players
    .find((player) => player.position !== 'GK');
  assert.equal((await call(`/squad/players/${availablePlayer.id}/release`, { token: user.token })).status, 200);
  await pool.query(
    'UPDATE clubs SET club_balance_cash=1000000, wage_budget_cr=1000000 WHERE id=$1', [buyerClub]);

  const sellerPlayerIds = (await pool.query(
    'SELECT id FROM players WHERE club_id=$1 ORDER BY id', [listed.club_id])).rows.map((row) => row.id);
  const sellerCount = sellerPlayerIds.length;
  const sellerBalanceBefore = Number(listed.club_balance_cash);
  const buyerBalanceBefore = Number((await pool.query(
    'SELECT club_balance_cash FROM clubs WHERE id=$1', [buyerClub])).rows[0].club_balance_cash);
  const wageCr = Math.max(100, Math.round(Number(listed.ovr) * 10 * Number(listed.price_factor)),
    Number(listed.wage_cr));
  const offer = await call('/recruitment/offers', {
    token: user.token,
    body: { playerId: listed.id, feeCr: Number(listed.asking_fee_cr), wageCr, type: 'TRANSFER' },
  });
  assert.deepEqual([offer.status, offer.body.status], [201, 'ACCEPTED']);

  const transferred = (await pool.query('SELECT club_id, wage_cr FROM players WHERE id=$1', [listed.id])).rows[0];
  assert.equal(transferred.club_id, buyerClub);
  assert.equal(Number(transferred.wage_cr), wageCr);
  assert.equal(Number((await pool.query('SELECT count(*)::int AS count FROM players WHERE club_id=$1', [listed.club_id])).rows[0].count), sellerCount);
  assert.equal(Number((await pool.query('SELECT count(*)::int AS count FROM players WHERE club_id=$1', [buyerClub])).rows[0].count), 25);
  const replacement = (await pool.query(
    `SELECT id, position, attributes FROM players WHERE club_id=$1 AND id <> ALL($2::uuid[])`,
    [listed.club_id, sellerPlayerIds])).rows[0];
  assert.ok(replacement);
  assert.equal(replacement.position, listed.position);
  assert.ok(Object.keys(replacement.attributes).length >= 10);
  assert.equal((await pool.query('SELECT 1 FROM player_hidden WHERE player_id=$1', [replacement.id])).rows.length, 1);
  assert.equal((await pool.query('SELECT 1 FROM recruitment_market WHERE player_id=$1', [listed.id])).rows.length, 0);
  assert.equal(Number((await pool.query('SELECT club_balance_cash FROM clubs WHERE id=$1', [buyerClub])).rows[0].club_balance_cash),
    buyerBalanceBefore - Number(listed.asking_fee_cr));
  assert.equal(Number((await pool.query('SELECT club_balance_cash FROM clubs WHERE id=$1', [listed.club_id])).rows[0].club_balance_cash),
    sellerBalanceBefore + Number(listed.asking_fee_cr));
  const ledger = await pool.query(
    `SELECT club_id, amount, balance_after FROM cr_ledger
      WHERE reason IN ('BOT_TRANSFER_OUT','BOT_TRANSFER_IN') AND club_id=ANY($1::uuid[]) ORDER BY club_id`,
    [[buyerClub, listed.club_id]]);
  assert.equal(ledger.rows.length, 2);
  assert.ok((await pool.query(
    `SELECT 1 FROM recruitment_history WHERE user_id=$1 AND player_id=$2 AND event_type='TRANSFER'`,
    [user.userId, listed.id])).rows.length);
});

test('pending offers can be withdrawn, loans are unavailable, and wages cannot undercut player demand', async () => {
  const buyer = await newUser();
  const seller = await newUser();
  const sellerClub = (await pool.query('SELECT id FROM clubs WHERE user_id=$1', [seller.userId])).rows[0].id;
  const marketPlayer = (await pool.query(
    `INSERT INTO players(club_id,name,position,is_goalkeeper,ovr,attributes,price_factor)
     VALUES ($1,'Listed Human Striker','ST',FALSE,60,'{}',1) RETURNING id`,
    [sellerClub])).rows[0].id;
  await pool.query(
    `INSERT INTO recruitment_market(player_id,listing_type,asking_fee_cr)
     VALUES ($1,'TRANSFER_LIST',5000)`, [marketPlayer]);
  await pool.query(
    'UPDATE clubs SET club_balance_cash=1000000, wage_budget_cr=1000000 WHERE user_id=$1', [buyer.userId]);

  const loan = await call('/recruitment/offers', {
    token: buyer.token, body: { playerId: marketPlayer, feeCr: 0, wageCr: 600, type: 'LOAN' },
  });
  assert.deepEqual([loan.status, loan.body.error], [409, 'LOANS_UNAVAILABLE']);
  const lowWage = await call('/recruitment/offers', {
    token: buyer.token, body: { playerId: marketPlayer, feeCr: 5000, wageCr: 599, type: 'TRANSFER' },
  });
  assert.deepEqual([lowWage.status, lowWage.body.error], [409, 'WAGE_BELOW_MINIMUM']);
  const pending = await call('/recruitment/offers', {
    token: buyer.token, body: { playerId: marketPlayer, feeCr: 5000, wageCr: 600, type: 'TRANSFER' },
  });
  assert.equal(pending.status, 201);
  const withdrawn = await call(`/recruitment/offers/${pending.body.id}/withdraw`, { token: buyer.token });
  assert.deepEqual([withdrawn.status, withdrawn.body.status], [200, 'WITHDRAWN']);
  assert.equal((await call('/recruitment', { token: buyer.token, method: 'GET' })).body.negotiations.length, 0);
  assert.equal((await pool.query('SELECT status FROM recruitment_offers WHERE id=$1', [pending.body.id])).rows[0].status, 'WITHDRAWN');

  const freeAgent = await createFreeAgent(pool, { name: 'Wage Demand Agent', position: 'ST', ovr: 56, wageCr: 100 });
  await pool.query('UPDATE players SET price_factor=1 WHERE id=$1', [freeAgent]);
  const belowDemand = await call('/recruitment/agreements', {
    token: buyer.token, body: { playerId: freeAgent, wageCr: 559 },
  });
  assert.deepEqual([belowDemand.status, belowDemand.body.error], [409, 'WAGE_BELOW_MINIMUM']);
  const atDemand = await call('/recruitment/agreements', {
    token: buyer.token, body: { playerId: freeAgent, wageCr: 560 },
  });
  assert.equal(atDemand.status, 201);
  const listedAgent = (await call('/recruitment/players?type=FREE_AGENT', {
    token: buyer.token, method: 'GET',
  })).body.players.find((player) => player.id === freeAgent);
  assert.equal(listedAgent.wageCr, 560);
  assert.equal(listedAgent.minimumWageCr, 560);
});

test('signing a free agent cancels competing agreements and pending agreements can be cancelled', async () => {
  const firstClub = await newUser();
  const secondClub = await newUser();
  const firstSquad = (await call('/squad', { token: firstClub.token, method: 'GET' })).body.players;
  const outfield = firstSquad.find((candidate) => candidate.position !== 'GK');
  assert.equal((await call(`/squad/players/${outfield.id}/release`, { token: firstClub.token })).status, 200);
  const playerId = await createFreeAgent(pool, { name: 'Agreed Free Agent', position: 'ST', ovr: 56 });
  const player = (await pool.query(
    'SELECT ovr, wage_cr, price_factor FROM players WHERE id=$1', [playerId])).rows[0];
  const wageCr = Math.max(100, Math.round(Number(player.ovr) * 10 * Number(player.price_factor)),
    Number(player.wage_cr));

  const first = await call('/recruitment/agreements', {
    token: firstClub.token, body: { playerId, wageCr },
  });
  const competing = await call('/recruitment/agreements', {
    token: secondClub.token, body: { playerId, wageCr },
  });
  assert.equal(first.status, 201);
  assert.equal(competing.status, 201);
  assert.equal((await call(`/recruitment/agreements/${first.body.id}/complete`, { token: firstClub.token })).status, 200);
  assert.equal((await pool.query(
    'SELECT status FROM provisional_agreements WHERE id=$1', [competing.body.id])).rows[0].status, 'CANCELLED');
  assert.equal((await call('/recruitment', { token: secondClub.token, method: 'GET' }))
    .body.provisionalAgreements.length, 0);

  const otherPlayer = await createFreeAgent(pool, { name: 'Cancel Free Agent', position: 'ST', ovr: 56 });
  const otherData = (await pool.query(
    'SELECT ovr, wage_cr, price_factor FROM players WHERE id=$1', [otherPlayer])).rows[0];
  const otherWage = Math.max(100, Math.round(Number(otherData.ovr) * 10 * Number(otherData.price_factor)),
    Number(otherData.wage_cr));
  const agreement = await call('/recruitment/agreements', {
    token: secondClub.token, body: { playerId: otherPlayer, wageCr: otherWage },
  });
  const cancelled = await call(`/recruitment/agreements/${agreement.body.id}/cancel`, {
    token: secondClub.token,
  });
  assert.deepEqual([cancelled.status, cancelled.body.status], [200, 'CANCELLED']);
});
