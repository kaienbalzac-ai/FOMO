'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../server/api/app');
const { createTestPool } = require('./support/pool');
const { createSeason, scheduleLeagues } = require('../server/src/schedule');
const { settleDue, botBids, botAuctions } = require('../server/src/auctions');
const { config } = require('../shared/rules');

const RULES = config.auctions;
let pool, server, base, seller, a, b;
let clock = new Date('2034-01-01T00:00:00Z');
const q = async (sql, p) => (await pool.query(sql, p)).rows;
const call = async (who, method, url, body) => {
  const r = await fetch(base + url, { method, headers: { authorization: `Bearer ${who.token}` }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json() };
};
const wait = (seconds) => { clock = new Date(clock.getTime() + seconds * 1000); };
const cash = async (who) => Number((await q('SELECT club_balance_cash AS c FROM clubs WHERE id=$1', [who.clubId]))[0].c);
const mine = async (who, position = 'CM') => (await q('SELECT id, name, ovr FROM players WHERE club_id=$1 AND position=$2 ORDER BY ovr DESC, id', [who.clubId, position]))[0];
const see = async (who, id) => (await call(who, 'GET', '/auctions')).body.auctions.find((x) => x.id === id);
const sell = async (player, startCr = 1000, minutes = 5) => (await call(seller, 'POST', `/squad/players/${player.id}/auction`, { startCr, minutes })).body.id;

test.before(async () => {
  pool = createTestPool();
  await q('TRUNCATE users, clubs, seasons CASCADE');
  server = createApp({ pool, now: () => new Date(clock) });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  const season = await createSeason(pool, 2034, 1);
  await scheduleLeagues(pool, season, 'ASIA');
  const join = async (username) => {
    const u = await (await fetch(`${base}/auth/register`, { method: 'POST', body: JSON.stringify({ username, password: 'correct horse', clubName: `Club ${username}`, continent: 'ASIA' }) })).json();
    const clubId = (await q('SELECT id FROM clubs WHERE user_id=$1', [u.userId]))[0].id;
    await q('UPDATE clubs SET club_balance_cash=1000000, wage_budget_cr=1000000, squad_slots_max=30 WHERE id=$1', [clubId]);
    return { ...u, clubId };
  };
  [seller, a, b] = [await join('auc_s'), await join('auc_a'), await join('auc_b')];
});
test.after(async () => {
  server.close();
  await q('TRUNCATE users, clubs, seasons, fixtures CASCADE');
  await pool.end();
});

test('auction: the seller names the price, and his player can go nowhere else meanwhile', async () => {
  const p = await mine(seller, 'ST');
  const terms = (await call(seller, 'GET', `/squad/players/${p.id}/auction`)).body;
  assert.ok(terms.fairCr > 0 && terms.maxCr === terms.fairCr * RULES.maxTimesFair);
  const list = (body, who = seller) => call(who, 'POST', `/squad/players/${p.id}/auction`, body);
  assert.strictEqual((await list({ startCr: 0, minutes: 5 })).body.error, 'BAD_AUCTION');
  assert.strictEqual((await list({ startCr: 1000, minutes: 7 })).body.error, 'BAD_AUCTION');
  assert.strictEqual((await list({ startCr: terms.maxCr + 1, minutes: 5 })).body.error, 'PRICE_TOO_HIGH');
  assert.strictEqual((await list({ startCr: 1000, minutes: 5 }, a)).body.error, 'SQUAD_PLAYER_NOT_FOUND');
  const both = await Promise.all([list({ startCr: 1234, minutes: 5 }), list({ startCr: 1234, minutes: 5 })]);
  assert.deepStrictEqual(both.map((r) => r.status).sort(), [201, 409]);
  const { id } = both.find((r) => r.status === 201).body;
  const seen = await see(seller, id);
  assert.deepStrictEqual([seen.yours, seen.nextCr, seen.topCr, seen.leftMs], [true, 1234, null, 300000]);
  assert.ok(seen.wageCr >= p.ovr * 5, 'the wage he will want, not the one he has');
  assert.strictEqual((await call(seller, 'GET', `/squad/players/${p.id}/sale`)).body.error, 'PLAYER_IN_AUCTION');
  assert.strictEqual((await call(seller, 'POST', `/auctions/${id}/bids`, { amountCr: 5000 })).body.error, 'YOUR_OWN_AUCTION');
  assert.strictEqual((await call(a, 'POST', `/auctions/${id}/cancel`)).body.error, 'AUCTION_NOT_FOUND');
  assert.strictEqual((await call(seller, 'POST', `/auctions/${id}/cancel`)).status, 200);
  assert.strictEqual(await see(seller, id), undefined);
});

test('auction: bids compete, the loser gets his money back, and a late bid puts the clock back to one minute', async () => {
  const p = await mine(seller), id = await sell(p), start = [await cash(seller), await cash(a), await cash(b)];
  const bid = (who, amountCr) => call(who, 'POST', `/auctions/${id}/bids`, { amountCr });
  assert.strictEqual((await bid(a, 999)).body.error, 'BID_TOO_LOW');
  assert.strictEqual((await bid(a, 1000)).body.leftMs, 300000, 'an early bid does not touch the clock');
  assert.strictEqual(await cash(a), start[1] - 1000);
  assert.strictEqual((await bid(a, 5000)).body.error, 'ALREADY_LEADING');
  assert.strictEqual((await bid(b, 1050)).body.error, 'BID_TOO_LOW');
  assert.strictEqual((await call(seller, 'POST', `/auctions/${id}/cancel`)).body.error, 'AUCTION_HAS_BIDS');
  wait(241); // 59 seconds left
  assert.strictEqual((await bid(b, 1100)).body.leftMs, 60000);
  assert.deepStrictEqual([await cash(a), await cash(b)], [start[1], start[2] - 1100]);
  wait(50); // 10 left
  assert.strictEqual((await see(a, id)).leftMs, 10000);
  assert.strictEqual((await bid(a, 1200)).body.leftMs, 60000);
  wait(1);
  assert.strictEqual((await bid(b, 1300)).body.leftMs, 60000, 'never more than a minute');
  const race = await Promise.all([bid(a, 1400), bid(a, 1400)]);
  assert.deepStrictEqual(race.map((r) => r.status).sort(), [200, 409]);
  wait(60);
  assert.strictEqual((await bid(b, 5000)).body.error, 'AUCTION_OVER');
  await Promise.all([settleDue(pool, clock), settleDue(pool, clock)]);
  assert.deepStrictEqual([await cash(seller), await cash(a), await cash(b)], [start[0] + 1400, start[1] - 1400, start[2]]);
  const [now] = await q('SELECT club_id, contract_months FROM players WHERE id=$1', [p.id]);
  assert.deepStrictEqual([now.club_id, now.contract_months], [a.clubId, 12]);
  assert.strictEqual((await see(a, id)).status, 'SOLD');
  const kinds = async (who) => (await call(who, 'GET', '/inbox')).body.messages.filter((m) => m.kind.startsWith('AUCTION')).map((m) => m.kind).sort();
  assert.deepStrictEqual([await kinds(seller), await kinds(a), await kinds(b)], [['AUCTION_SOLD'], ['AUCTION_OUTBID', 'AUCTION_WON'], ['AUCTION_OUTBID']]);
  assert.strictEqual((await call(a, 'GET', '/transfers')).body.transfers[0].feeCr, 1400);
  for (const who of [seller, a, b]) assert.strictEqual(Number((await q('SELECT balance_after AS n FROM cr_ledger WHERE club_id=$1 ORDER BY id DESC LIMIT 1', [who.clubId]))[0].n), await cash(who), 'the books agree');
});

test('auction: a bid needs money, wages and a place in the squad', async () => {
  const id = await sell(await mine(seller, 'CB'));
  const refused = async (set, back) => { await q(`UPDATE clubs SET ${set} WHERE id=$1`, [a.clubId]); const r = await call(a, 'POST', `/auctions/${id}/bids`, { amountCr: 1000 }); await q(`UPDATE clubs SET ${back} WHERE id=$1`, [a.clubId]); return r.body.error; };
  assert.strictEqual(await refused('club_balance_cash=999', 'club_balance_cash=1000000'), 'INSUFFICIENT_CR');
  assert.strictEqual(await refused('wage_budget_cr=1', 'wage_budget_cr=1000000'), 'INSUFFICIENT_WAGE_BUDGET');
  assert.strictEqual(await refused('squad_slots_max=25', 'squad_slots_max=30'), 'SQUAD_FULL');
  wait(301);
  await settleDue(pool, clock);
  assert.strictEqual((await see(seller, id)).status, 'UNSOLD');
});

test('bots: they bid against each other up to what he is worth, and they put players up themselves', async () => {
  await q('UPDATE clubs SET club_balance_cash=100000000 WHERE user_id IS NULL');
  await q("UPDATE players SET ovr=90, potential=90 WHERE id=(SELECT id FROM players WHERE club_id=$1 AND position='W' LIMIT 1)", [seller.clubId]);
  const p = await mine(seller, 'W'), id = await sell(p), before = await cash(seller);
  let bids = 0;
  for (let i = 0; i < 300 && (await q("SELECT 1 FROM auctions WHERE id=$1 AND status='OPEN'", [id])).length; i++) { bids += await botBids(pool, clock, () => 0); wait(20); await settleDue(pool, clock); }
  const [sold] = await q('SELECT status, top_cr, top_club_id FROM auctions WHERE id=$1', [id]);
  const fair = (await see(seller, id)).fairCr;
  assert.strictEqual(sold.status, 'SOLD');
  assert.ok(bids > 5 && Number(sold.top_cr) > fair * 0.7 && Number(sold.top_cr) <= fair * RULES.botShare[1], `${bids} bids, ${sold.top_cr} for ${fair}`);
  assert.strictEqual(await cash(seller), before + Number(sold.top_cr));
  assert.strictEqual((await q('SELECT club_id FROM players WHERE id=$1', [p.id]))[0].club_id, sold.top_club_id);

  for (let i = 0; i < 6; i++) await botAuctions(pool, clock);
  const open = (await call(a, 'GET', '/auctions')).body.auctions.filter((x) => x.status === 'OPEN');
  assert.strictEqual(open.length, RULES.botOpen);
  const size = async (clubId) => (await q('SELECT count(*)::int AS n FROM players WHERE club_id=$1', [clubId]))[0].n;
  const [lot] = open, [{ seller_club_id: bot }] = await q('SELECT seller_club_id FROM auctions WHERE id=$1', [lot.id]);
  const sizes = [await size(bot), await size(a.clubId)];
  assert.strictEqual((await call(a, 'POST', `/auctions/${lot.id}/bids`, { amountCr: lot.nextCr })).status, 200);
  wait(3601);
  await settleDue(pool, clock);
  assert.strictEqual((await q('SELECT club_id FROM players WHERE id=$1', [lot.player.id]))[0].club_id, a.clubId);
  assert.deepStrictEqual([await size(bot), await size(a.clubId)], [sizes[0], sizes[1] + 1]);
});
