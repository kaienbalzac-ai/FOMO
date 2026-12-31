'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../server/api/app');
const { payClauses } = require('../server/src/runner');
const auctions = require('../server/src/auctions');
const C = require('../shared/contracts');
const { createMatch } = require('../engine');
const { setup } = require('../scripts/fixtures');
const { config } = require('../shared/rules');
const { createTestPool } = require('./support/pool');

let clock = new Date('2032-05-04T08:05:00Z'), pool, server, base, a;
const q = async (sql, p) => (await pool.query(sql, p)).rows;
const call = async (method, url, body) => { const res = await fetch(base + url, { method, headers: { authorization: `Bearer ${a?.token}` }, body: body && JSON.stringify(body) }); return { status: res.status, body: await res.json() }; };
test.before(async () => {
  pool = createTestPool();
  server = createApp({ pool, now: () => clock });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  a = (await call('POST', '/auth/register', { username: 'bonus_a', password: 'correct horse', clubName: 'Bonus FC', continent: 'ASIA', countryCode: 'MY' })).body;
  a.clubId = (await q('SELECT id FROM clubs WHERE user_id=$1', [a.userId]))[0].id;
  await q('UPDATE clubs SET club_balance_cash=50000000, wage_budget_cr=900000, squad_slots_max=30 WHERE id=$1', [a.clubId]);
});
test.after(async () => { await q('DELETE FROM players WHERE id IN (SELECT player_id FROM auctions WHERE special IS NOT NULL)'); server.close(); await pool.end(); });

test('a clause lowers the wage and is paid for what he did', () => {
  assert.equal(C.wageWithClause(1000, null), 1000); assert.equal(C.wageWithClause(1000, 'GOAL'), 800); assert.equal(C.clauseCr(1000, null), 0);
  for (const type of Object.keys(C.CLAUSES)) assert.ok(C.wageWithClause(1000, type) < 1000 && C.clauseCr(1000, type) > 0);
  const did = { goals: 2, minutes: 90, conceded: 0, cupWin: true };
  assert.deepEqual(['GOAL', 'CLEAN_SHEET', 'APPEARANCE', 'CUP'].map((type) => C.clauseDue({ type, cr: 100 }, did)), [200, 100, 100, 100]);
  assert.deepEqual(['GOAL', 'CLEAN_SHEET', 'APPEARANCE', 'CUP'].map((type) => C.clauseDue({ type, cr: 100 }, { goals: 0, minutes: 30, conceded: 0, cupWin: false })), [0, 0, 100, 0]);
  assert.ok(C.clausesFor('GK').includes('CLEAN_SHEET') && C.clausesFor('ST').includes('GOAL'));
});

test('signing with a bonus: the wage may be lower, the bonus is kept, paid after a match, and gone when he leaves', async () => {
  const market = (await call('GET', '/recruitment/players?type=FREE_AGENT')).body.players, player = market.find((p) => C.clausesFor(p.position).includes('GOAL')) ?? market[0];
  const type = C.clausesFor(player.position)[0], low = C.wageWithClause(player.minimumWageCr, type);
  assert.equal((await call('POST', '/recruitment/agreements', { playerId: player.id, wageCr: low, years: 1 })).body.error, 'WAGE_BELOW_MINIMUM');
  assert.equal((await call('POST', '/recruitment/agreements', { playerId: player.id, wageCr: low, years: 1, clause: 'MAGIC' })).status, 400);
  assert.equal((await call('POST', '/recruitment/agreements', { playerId: player.id, wageCr: low, years: 1, clause: type === 'GOAL' ? 'CLEAN_SHEET' : 'GOAL' })).status, 400);
  const agreed = await call('POST', '/recruitment/agreements', { playerId: player.id, wageCr: low, years: 1, clause: type });
  assert.equal(agreed.status, 201);
  assert.equal((await call('POST', `/recruitment/agreements/${agreed.body.id}/complete`, {})).status, 200);
  const { clause } = (await call('GET', `/squad/players/${player.id}/profile`)).body.contract;
  assert.deepEqual(clause, { type, cr: C.clauseCr(player.minimumWageCr, type) });
  const cash = async () => Number((await q('SELECT club_balance_cash AS n FROM clubs WHERE id=$1', [a.clubId]))[0].n), before = await cash();
  const result = { winner: 'home', score: { home: 2, away: 0 }, dataHub: { players: [{ playerId: player.id, side: 'home', minutesPlayed: 90, goals: 2 }] } };
  await payClauses(pool, { competition: 'LEAGUE' }, { home: a.clubId }, result);
  assert.equal(before - await cash(), C.clauseDue(clause, { goals: 2, minutes: 90, conceded: 0, cupWin: false }));
  assert.equal((await q("SELECT count(*)::int AS n FROM cr_ledger WHERE club_id=$1 AND reason='PLAYER_BONUS'", [a.clubId]))[0].n, 1);
  // No money: nothing is paid, and he is unhappy
  await q('UPDATE clubs SET club_balance_cash=0 WHERE id=$1', [a.clubId]); await q('UPDATE players SET morale=50 WHERE id=$1', [player.id]);
  await payClauses(pool, { competition: 'LEAGUE' }, { home: a.clubId }, result);
  assert.equal(await cash(), 0); assert.equal(Number((await q('SELECT morale FROM players WHERE id=$1', [player.id]))[0].morale), 50 - config.contracts.clauseUnpaidMorale);
  await q('UPDATE clubs SET club_balance_cash=50000000 WHERE id=$1', [a.clubId]);
  assert.equal((await call('DELETE', `/squad/players/${player.id}`)).status < 500, true);
});

test('special players come once every four hours, can be won, and leave when nobody wants them', async () => {
  const n = await auctions.specialAuctions(pool, clock), S = config.auctions.special;
  assert.ok(n >= S.players[0] && n <= S.players[1]);
  assert.equal(await auctions.specialAuctions(pool, new Date(clock.getTime() + 3600000)), 0, 'once a slot');
  const page = (await call('GET', '/auctions')).body, special = page.auctions.filter((x) => x.special);
  assert.equal(special.length, n); assert.equal(page.nextSpecialUtc, '2032-05-04T12:00:00.000Z');
  assert.ok(special.some((x) => x.special === 'WONDERKID' && x.player.potential >= S.WONDERKID.potential[0]) && special.some((x) => x.special === 'STAR' && x.player.ovr >= S.STAR.ovr[0]));
  assert.ok(special.every((x) => x.seller === null && !x.yours));
  const lot = special[0];
  assert.equal((await call('POST', `/auctions/${lot.id}/bids`, { amountCr: lot.nextCr })).status, 200);
  await auctions.botBids(pool, clock, () => 0.01); // bots may bid too
  clock = new Date(clock.getTime() + 3 * 3600000);
  await auctions.settleDue(pool, clock);
  assert.equal((await q("SELECT count(*)::int AS n FROM auctions WHERE special IS NOT NULL AND status='OPEN'"))[0].n, 0);
  const [won] = await q('SELECT club_id FROM players WHERE id=$1', [lot.player.id]);
  assert.ok(won.club_id);
  assert.equal((await q('SELECT count(*)::int AS n FROM players p JOIN auctions x ON x.player_id=p.id WHERE x.special IS NOT NULL AND p.club_id IS NULL'))[0].n, 0, 'nobody is left behind');
  clock = new Date(clock.getTime() + 3600000);
  assert.ok(await auctions.specialAuctions(pool, clock) > 0);
});

test('rain makes the pitch worse until the end', () => {
  const lost = (weather) => { let n = 0; for (let i = 0; i < 60; i++) n += createMatch({ ...setup(i), weather }).run().dataHub.players.reduce((t, p) => t + p.passesAttempted - p.passesCompleted, 0); return n; };
  assert.ok(lost('RAIN') > lost('CLEAR'));
});
