'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../server/api/app');
const { createTestPool } = require('./support/pool');
const { createSeason, scheduleLeagues } = require('../server/src/schedule');
const { runDue } = require('../server/src/runner');
const { config } = require('../shared/rules');
const { opponentHints, readiness, chemistryScore } = require('../shared/preparation');
const { deal, fairValue, bestByPosition, squadRole } = require('../shared/market');
const { quoteRenewal, recommendRenewal, RULES: CONTRACT } = require('../shared/contracts');
const { definitions, defaultInstructions } = require('../shared/tactics');

let pool, server, base, a, b, clubA;
let clock = new Date('2027-01-02T09:00:00Z');
const plus = (minutes) => new Date(clock.getTime() + minutes * 60000);

test.before(async () => {
  pool = createTestPool();
  server = createApp({ pool, now: () => new Date(clock) });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  const join = async (name) => (await call(null, 'POST', '/auth/register', { username: name, password: 'correct horse', clubName: `Club ${name}`, continent: 'ASIA' })).body.token;
  [a, b] = [await join('prep_a'), await join('prep_b')];
  clubA = (await pool.query("SELECT id, user_id FROM clubs WHERE name='Club prep_a'")).rows[0];
});
test.after(async () => {
  server.close();
  await pool.query('TRUNCATE users, clubs, seasons, fixtures CASCADE');
  await pool.end();
});

async function call(token, method, path, body) {
  const response = await fetch(base + path, {
    method, headers: { ...(token && { authorization: `Bearer ${token}` }) }, body: body ? JSON.stringify(body) : undefined,
  });
  return { status: response.status, body: await response.json() };
}
const unlock = (...nodes) => pool.query('INSERT INTO talent_unlocks(user_id, node_id) SELECT $1, n FROM unnest($2::int[]) n', [clubA.user_id, nodes]);
async function friendly(minutes) {
  const club = (await call(a, 'GET', '/friendlies/opponents?search=prep_b')).body.opponents[0];
  const sent = await call(a, 'POST', '/friendlies/challenges', { opponentClubId: club.clubId, kickoffUtc: plus(minutes).toISOString() });
  assert.strictEqual((await call(b, 'POST', `/friendlies/${sent.body.id}/accept`)).status, 200);
  return (await call(a, 'GET', '/preparation')).body;
}

test('preparation: scouting takes time, opens hints and gives the bonus in the match itself', async () => {
  assert.deepStrictEqual((await call(a, 'GET', '/preparation')).body, { fixture: null });
  const before = await friendly(60);
  assert.deepStrictEqual([before.report.status, before.readiness.bonusPct, before.fixture.opponent, before.report.hints], ['NONE', 0, 'Club prep_b', []]);
  const fixtureId = before.fixture.id;
  const started = await call(a, 'POST', '/preparation/scout', { fixtureId });
  assert.deepStrictEqual([started.status, started.body.report.status, started.body.report.summary], [202, 'WORKING', null]);
  clock = plus(1);
  const again = await call(a, 'POST', '/preparation/scout', { fixtureId });
  assert.strictEqual(again.body.report.finishesAtUtc, started.body.report.finishesAtUtc, 'a second tap does not restart it');
  clock = plus(config.preparation.scoutMinutes);
  const ready = (await call(a, 'GET', `/preparation?fixture=${fixtureId}`)).body;
  assert.strictEqual(ready.report.status, 'READY');
  assert.deepStrictEqual([ready.report.hints.length, ready.report.lockedHints], [2, 3]); // a tier 1 scout
  assert.ok(ready.readiness.bonusPct > 0);
  await unlock(1, 2);
  assert.strictEqual((await call(a, 'GET', `/preparation?fixture=${fixtureId}`)).body.report.hints.length, 3, 'a hint talent opens one more');
  assert.strictEqual((await call(b, 'GET', `/preparation?fixture=${fixtureId}`)).body.report.status, 'NONE', 'only your own report');

  clock = plus(60);
  const { failed } = await runDue(pool, clock);
  assert.deepStrictEqual(failed, []);
  const setup = (await pool.query('SELECT setup FROM matches WHERE fixture_id=$1', [fixtureId])).rows[0].setup;
  assert.strictEqual(setup.home.tactics.nextMatchInfo.readiness.report, ready.readiness.report);
  assert.ok(Math.abs(setup.home.tactics.nextMatchInfo.preparationModifier - setup.away.tactics.nextMatchInfo.preparationModifier - ready.readiness.bonusPct / 100) < 1e-9);
  assert.strictEqual((await call(a, 'POST', '/preparation/scout', { fixtureId })).body.error, 'MATCH_NOT_SCHEDULED');
});

test('preparation: bad requests, strangers and late scouting are refused', async () => {
  const { fixture } = await friendly(30);
  assert.strictEqual((await call(a, 'POST', '/preparation/scout', {})).body.error, 'BAD_FIXTURE');
  assert.strictEqual((await call(a, 'GET', '/preparation?fixture=abc')).body.error, 'BAD_FIXTURE');
  assert.strictEqual((await call(null, 'GET', '/preparation')).status, 401);
  const stranger = (await call(null, 'POST', '/auth/register', { username: 'prep_c', password: 'correct horse', clubName: 'Club prep_c', continent: 'ASIA' })).body.token;
  assert.strictEqual((await call(stranger, 'POST', '/preparation/scout', { fixtureId: fixture.id })).body.error, 'MATCH_NOT_SCHEDULED');
  clock = plus(28);
  assert.strictEqual((await call(a, 'POST', '/preparation/scout', { fixtureId: fixture.id })).body.error, 'TOO_LATE_TO_SCOUT');
});

test('preparation: readiness and hints follow the numbers', () => {
  assert.deepStrictEqual([readiness({ report: 0, chemistry: 0 }).bonusPct, readiness({ report: 100, chemistry: 100 }).bonusPct], [0, 2.5]);
  assert.strictEqual(chemistryScore(Array(20).fill({ strength: 60 })), 60);
  assert.strictEqual(chemistryScore([{ strength: 100 }], 15), 12);
  const p = (name, slotPosition, ovr, y) => ({ name, slotPosition, position: slotPosition, ovr, y });
  const starters = [p('A Left', 'FB', 40, 10), p('B Mid', 'CB', 60, 34), p('C Right', 'FB', 60, 58), p('D Star', 'ST', 80, 34)];
  const instructions = defaultInstructions();
  const read = () => Object.fromEntries(opponentHints({ formationId: '4-3-3', styleId: definitions.defaultStyle, instructions, starters }).hints.map((h) => [h.id, h]));
  assert.match(read().WEAK_DEFENDER.advice, /Right$/); // their left back faces our right side
  assert.match(read().DANGER_MAN.text, /^Star \(80, ST\)/);
  instructions.outOfPossession.defensiveLine = 'HIGH';
  assert.match(read().LINE.advice, /Through balls/);
});

test('market: talents and agents lower prices, roles compare with your squad, and the server enforces it', async () => {
  assert.deepStrictEqual(deal({ wageCr: 600, feeCr: 60000 }, { TRANSFER_FEE: 10, WAGE_BILL: 12 }, true),
    { fullWageCr: 600, minimumWageCr: 528, fullFeeCr: 60000, askingFeeCr: 48000 });
  assert.deepStrictEqual(['GOOD', 'FAIR', 'HIGH'], [50000, 60000, 68000].map((feeCr) => fairValue({ ovr: 60, wageCr: 600, feeCr }, true).stamp));
  const best = bestByPosition([{ position: 'ST', ovr: 60 }, { position: 'GK', ovr: 70 }]);
  assert.deepStrictEqual([66, 60, 50].map((ovr) => squadRole({ position: 'ST', ovr }, best)), ['STAR', 'IMPORTANT', 'SQUAD']);

  const season = await createSeason(pool, 2027, 1);
  await scheduleLeagues(pool, season, 'ASIA');
  await pool.query('UPDATE clubs SET club_balance_cash=100000000, wage_budget_cr=100000000, squad_slots_max=26 WHERE id=$1', [clubA.id]);
  const list = async (query = 'type=ALL') => (await call(a, 'GET', `/recruitment/players?${query}`)).body;
  const plain = await list();
  assert.strictEqual(plain.players.filter((p) => p.agentDeal).length, config.market.agentDeals);
  assert.ok(plain.players.every((p) => p.value === null && p.ovr === null && ['STAR', 'IMPORTANT', 'SQUAD'].includes(p.squadRole)));
  assert.ok((await list('type=ALL&position=ST')).players.every((p) => p.position === 'ST'));
  assert.strictEqual((await call(a, 'GET', '/recruitment/players?type=ALL&position=XX')).status, 400);

  await unlock(41, ...Array.from({ length: 22 }, (_, i) => 81 + i)); // fair prices, all of Transfer Fees and Wage Control
  const cheaper = await list();
  assert.strictEqual(cheaper.seesFairValue, true);
  const target = cheaper.players.find((p) => p.agentDeal);
  assert.ok(target.askingFeeCr <= Math.round(target.fullFeeCr * 0.8) + 1 && target.minimumWageCr < target.fullWageCr);
  const offer = (feeCr, wageCr) => call(a, 'POST', '/recruitment/offers', { playerId: target.id, type: 'TRANSFER', feeCr, wageCr, years: 1 });
  assert.strictEqual((await offer(target.askingFeeCr - 1, target.minimumWageCr)).body.error, 'OFFER_BELOW_ASKING_PRICE');
  assert.strictEqual((await offer(target.askingFeeCr, target.minimumWageCr - 1)).body.error, 'WAGE_BELOW_MINIMUM');
  const signed = await offer(target.askingFeeCr, target.minimumWageCr);
  assert.strictEqual(signed.body.status, 'ACCEPTED', JSON.stringify(signed.body));
  assert.ok(!(await list()).players.some((p) => p.id === target.id));
});

test('contracts: the recommended renewal is accepted and nothing accepted is cheaper', () => {
  for (const ovr of [50, 66, 82]) for (const potential of [ovr, 95]) for (const years of CONTRACT.years) for (const discount of [0, 15]) {
    const player = { ovr, potential, wageCr: 700 };
    const best = recommendRenewal(player, years, discount);
    assert.ok(quoteRenewal(player, { years, raisePct: best.raisePct, bonus: best.bonus }, discount).accepted);
    for (const raisePct of CONTRACT.raisePct) for (const bonus of Object.keys(CONTRACT.bonusDays)) {
      const q = quoteRenewal(player, { years, raisePct, bonus }, discount);
      if (q.accepted) assert.ok(q.wageCr * years * 365 + q.bonusCr >= best.totalCr);
    }
  }
});
