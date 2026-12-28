'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../server/api/app');
const { formation, definitions, gridFormationId, presetCells } = require('../shared/tactics');
const { quoteRenewal } = require('../shared/contracts');
const { createFreeAgent } = require('../server/src/recruitment');
const { createTestPool } = require('./support/pool');

const clock = new Date('2027-01-05T12:00:00Z');
let pool, server, base, me;
const q = async (sql, p) => (await pool.query(sql, p)).rows;
async function call(method, path, body) {
  const res = await fetch(base + path, { method, headers: { ...(me && { authorization: `Bearer ${me.token}` }) }, body: body && JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
}

test.before(async () => {
  pool = createTestPool();
  server = createApp({ pool, now: () => clock });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  me = (await call('POST', '/auth/register', { username: 'contract_boss', password: 'correct horse', clubName: 'Paper FC', continent: 'EUROPE' })).body;
});
test.after(async () => {
  server.close();
  await pool.query('TRUNCATE users, clubs CASCADE');
  await pool.end();
});

test('every preset formation fits the pitch cells and keeps its positions', () => {
  for (const preset of definitions.formations) {
    const cells = [...presetCells(preset.id).values()];
    assert.strictEqual(new Set(cells).size, 10, preset.id);
    const count = (f) => f.slots.map(([, position]) => position).sort().join();
    assert.strictEqual(count(formation(gridFormationId(cells))), count(formation(preset.id)), preset.id);
  }
  assert.strictEqual(formation(gridFormationId(['DCL', 'DCR', 'DMC', 'MCL', 'MC', 'MCR', 'AML', 'AMC', 'AMR', 'STC'])).name, '2-1-3-3-1');
  for (const bad of ['GRID:DL', 'GRID:DL,DCL,DCR,DR,DMC,MCL,MCR,AML,AMR,XX', 'GRID:DCL,DL,DCR,DR,DMC,MCL,MCR,AML,AMR,STC',
    gridFormationId(['DC', 'DMC', 'ML', 'MCL', 'MC', 'MCR', 'MR', 'AML', 'AMR', 'STC'])]) assert.throws(() => formation(bad), RangeError);
});

test('a custom shape is saved, decides positions, and survives releasing a starter', async () => {
  const before = (await call('GET', '/tactics')).body;
  const cells = [...presetCells(before.inPossession.formationId).values()];
  const id = gridFormationId(cells.map((cell) => (cell === 'AML' ? 'ML' : cell)));
  const map = new Map([...presetCells(before.inPossession.formationId), ['GK', 'GK']]);
  const at = new Map(formation(id).slots.map(([slotId, , x, y]) => [slotId, { x, y }]));
  const slots = before.inPossession.starters.map((p) => {
    const slotId = map.get(p.slot) === 'AML' ? 'ML' : map.get(p.slot);
    return { slotId, playerId: p.id, ...at.get(slotId) };
  });
  const phase = { formationId: id, slots };
  const saved = await call('PUT', '/tactics', { slotIndex: 1, primary: true, styleId: before.styleId, instructions: before.instructions, inPossession: phase, outOfPossession: phase });
  assert.strictEqual(saved.status, 200, JSON.stringify(saved.body));
  const view = (await call('GET', '/tactics')).body;
  assert.strictEqual(view.inPossession.formationId, id);
  assert.deepStrictEqual(view.inPossession.starters.map((p) => [p.slot, p.id]).sort(), slots.map((x) => [x.slotId, x.playerId]).sort());

  // No wide places at all, with a saved role for every player in the squad: the squad list must still open
  const narrow = gridFormationId(['DCL', 'DC', 'DCR', 'DMC', 'MCL', 'MC', 'MCR', 'AMC', 'STCL', 'STCR']);
  const narrowSlots = formation(narrow).slots.map(([slotId, , x, y], i) => ({ slotId, x, y,
    playerId: (slotId === 'GK' ? slots.find((x2) => x2.slotId === 'GK') : slots.filter((x2) => x2.slotId !== 'GK')[i - 1]).playerId }));
  const narrowPhase = { formationId: narrow, slots: narrowSlots };
  const playing = new Set(narrowSlots.map((x) => x.playerId));
  const playerTactics = view.rosterPlayerTactics.filter((t) => !playing.has(t.playerId)).map(({ playerId, ipRoleId, oopRoleId }) => ({ playerId, ipRoleId, oopRoleId, instructions: [] }));
  assert.strictEqual((await call('PUT', '/tactics', { slotIndex: 1, styleId: before.styleId, instructions: before.instructions, inPossession: narrowPhase, outOfPossession: narrowPhase, playerTactics })).status, 200);
  assert.deepStrictEqual([(await call('GET', '/squad')).status, (await call('GET', '/tactics')).status], [200, 200]);
  await call('PUT', '/tactics', { slotIndex: 1, styleId: before.styleId, instructions: before.instructions, inPossession: phase, outOfPossession: phase });

  const striker = slots.find((x) => x.slotId === 'STC').playerId;
  assert.strictEqual((await call('POST', `/squad/players/${striker}/release`)).status, 200);
  const after = await call('GET', '/tactics');
  assert.strictEqual(after.status, 200);
  assert.deepStrictEqual([after.body.inPossession.formationId, after.body.inPossession.starters.length], [id, 11]);
  assert.strictEqual((await call('PUT', '/tactics', { slotIndex: 1, styleId: before.styleId, instructions: before.instructions,
    inPossession: { ...phase, formationId: 'GRID:DL' }, outOfPossession: phase })).body.error, 'BAD_TACTICS');
});

test('renewal: refuses a poor offer, charges the bonus once, and the talent makes it cheaper', async () => {
  const [p] = await q('SELECT p.id, p.wage_cr::int AS wage, p.contract_months AS months FROM players p JOIN clubs c ON c.id=p.club_id WHERE c.user_id=$1 LIMIT 1', [me.userId]);
  await q('UPDATE players SET ovr=70, potential=85 WHERE id=$1', [p.id]); // wants 8%
  const offer = { years: 3, raisePct: 8, bonus: 'NORMAL', currentWageCr: p.wage, currentMonths: p.months };
  const renew = async (terms) => { const r = await call('POST', `/squad/players/${p.id}/contract`, { ...offer, ...terms }); return r.body.error ?? r.body; };
  assert.strictEqual(await renew({ raisePct: 5 }), 'CONTRACT_REFUSED');
  assert.strictEqual(await renew({ bonus: 'LOW' }), 'CONTRACT_REFUSED');
  assert.strictEqual(await renew({ years: 9 }), 'BAD_CONTRACT_TERMS');
  await q('UPDATE clubs SET club_balance_cash=100 WHERE user_id=$1', [me.userId]);
  assert.strictEqual(await renew({}), 'INSUFFICIENT_CR');
  await q('UPDATE clubs SET club_balance_cash=50000 WHERE user_id=$1', [me.userId]);
  await q('INSERT INTO talent_unlocks(user_id, node_id) SELECT $1, n FROM generate_series(56,65) n', [me.userId]);

  const quote = quoteRenewal({ ovr: 70, potential: 85, wageCr: p.wage }, offer, 10);
  assert.ok(quote.bonusCr < quote.fullBonusCr);
  const [first, second] = await Promise.all([renew({}), renew({})]);
  assert.ok([first, second].includes('CONTRACT_CHANGED'), 'a double tap pays once');
  const done = first === 'CONTRACT_CHANGED' ? second : first;
  assert.deepStrictEqual([done.wageCr, done.months, done.bonusCr], [quote.wageCr, 36, quote.bonusCr]);
  const [club] = await q('SELECT club_balance_cash::int AS cr FROM clubs WHERE user_id=$1', [me.userId]);
  assert.strictEqual(club.cr, 50000 - quote.bonusCr);
  assert.strictEqual((await q("SELECT count(*)::int AS n FROM cr_ledger WHERE reason='CONTRACT_BONUS'"))[0].n, 1);
  assert.strictEqual(await renew({ years: 1, currentWageCr: quote.wageCr, currentMonths: 36 }), 'CONTRACT_TOO_SHORT');
});

test('signing: the agreed number of years reaches the player', async () => {
  const id = await createFreeAgent(pool, { name: 'Paper Signing', position: 'ST', ovr: 50 });
  await q('UPDATE players SET price_factor=1 WHERE id=$1', [id]); // so 500 CR is exactly the demand
  assert.strictEqual((await call('POST', '/recruitment/agreements', { playerId: id, wageCr: 500, years: 7 })).status, 400);
  const agreed = await call('POST', '/recruitment/agreements', { playerId: id, wageCr: 500, years: 2 });
  assert.strictEqual(agreed.status, 201);
  assert.strictEqual((await call('POST', `/recruitment/agreements/${agreed.body.id}/complete`, {})).status, 200);
  assert.strictEqual((await q('SELECT contract_months AS m FROM players WHERE id=$1', [id]))[0].m, 24);
});
