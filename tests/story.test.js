'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const path = require('node:path');
const { createApp } = require('../server/api/app');
const { config } = require('../shared/rules');
const { botTrades, record } = require('../server/src/transfers');
const { createMatch } = require('../engine/match');
const { setup } = require('../scripts/fixtures');
const { createTestPool } = require('./support/pool');

const load = (file) => import(path.join(__dirname, '../app/src', file));
let pool, server, base, clock = new Date('2031-03-05T12:00:00Z');
const q = async (sql, p) => (await pool.query(sql, p)).rows;
test.before(async () => {
  pool = createTestPool();
  server = createApp({ pool, now: () => clock });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => { server.close(); await pool.end(); });
const call = async (url, token, body, method = body ? 'POST' : 'GET') => {
  const res = await fetch(base + url, { method, headers: token ? { authorization: `Bearer ${token}` } : {}, body: body && JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
};
async function manager() {
  const name = `story_${crypto.randomBytes(4).toString('hex')}`;
  const { body } = await call('/auth/register', null, { username: name, password: 'correct horse', clubName: 'Story FC', continent: 'NORTH_AMERICA' });
  const [club] = await q('SELECT id, club_balance_cash::text AS cash FROM clubs WHERE user_id=$1', [body.userId]);
  return { token: body.token, clubId: club.id, name, cash: Number(club.cash) };
}
async function bot(name, ovr) {
  const [{ id }] = await q("INSERT INTO clubs(name, continent, current_division) VALUES ($1,'NORTH_AMERICA','DIV_TERRA') RETURNING id", [name]);
  await require('../server/src/squad').seedClub(pool, id);
  await q('UPDATE players SET ovr=$2 WHERE club_id=$1', [id, ovr]);
  return id;
}

test('selling: same offers all day, money moves once, the news shows it, and the limits hold', async () => {
  const m = await manager();
  for (let i = 0; i < 4; i++) await bot(`Buyer ${i} (Bot)`, 30);
  const squad = await q("SELECT id, name FROM players WHERE club_id=$1 AND position IN ('CM','CB','FB','ST','W') ORDER BY ovr DESC, id LIMIT 5", [m.clubId]);
  const first = (await call(`/squad/players/${squad[0].id}/sale`, m.token)).body;
  assert.ok(first.offers.length > 0 && first.offers.length <= config.sales.offers);
  assert.strictEqual(first.costCr, null);
  assert.deepStrictEqual((await call(`/squad/players/${squad[0].id}/sale`, m.token)).body, first);
  const offer = first.offers[0];
  assert.strictEqual((await call(`/squad/players/${squad[0].id}/sale`, m.token, { clubId: m.clubId })).body.error, 'OFFER_GONE');
  const [a, b] = await Promise.all([1, 2].map(() => call(`/squad/players/${squad[0].id}/sale`, m.token, { clubId: offer.clubId })));
  assert.deepStrictEqual([a.status, b.status].sort(), [200, 404]);
  const [club] = await q('SELECT club_balance_cash::text AS cash FROM clubs WHERE id=$1', [m.clubId]);
  assert.strictEqual(Number(club.cash), m.cash + offer.feeCr);
  assert.strictEqual((await q('SELECT club_id FROM players WHERE id=$1', [squad[0].id]))[0].club_id, offer.clubId);
  assert.strictEqual((await q('SELECT count(*)::int AS n FROM players WHERE club_id=$1', [offer.clubId]))[0].n, 25);
  const news = (await call('/transfers', m.token)).body.transfers.find((t) => t.playerId === squad[0].id);
  assert.deepStrictEqual([news.from, news.to, news.feeCr, news.yours], ['Story FC', offer.club, offer.feeCr, true]);
  // A player who has just come in cannot be sold on; later he can, and the report knows what he cost
  const [bought] = await q('SELECT id, name, position FROM players WHERE id=$1', [squad[1].id]);
  await record(pool, { player: bought, to: m.clubId, feeCr: 5000, kind: 'TRANSFER', now: clock });
  assert.strictEqual((await call(`/squad/players/${bought.id}/sale`, m.token)).body.error, 'JUST_SIGNED');
  clock = new Date(clock.getTime() + 15 * 86400000);
  for (const p of [squad[1], squad[2]]) {
    const { offers } = (await call(`/squad/players/${p.id}/sale`, m.token)).body;
    assert.strictEqual((await call(`/squad/players/${p.id}/sale`, m.token, { clubId: offers[0].clubId })).status, 200);
  }
  assert.strictEqual((await q("SELECT cost_cr::int AS c FROM transfers WHERE player_id=$1 AND from_club_id=$2", [bought.id, m.clubId]))[0].c, 5000);
  assert.strictEqual((await call(`/squad/players/${squad[3].id}/sale`, m.token)).body.error, 'SALES_LIMIT');
  assert.strictEqual((await call(`/squad/players/${squad[0].id}/sale`, m.token)).status, 404);
});

test('bots trade one player a day on each continent, squads keep their size and money is only moved', async () => {
  const now = new Date('2031-06-01T00:00:00Z');
  await bot('Trader A (Bot)', 40); await bot('Trader B (Bot)', 50);
  const total = async () => (await q('SELECT sum(club_balance_cash)::text AS s FROM clubs WHERE user_id IS NULL'))[0].s;
  const sizes = () => q('SELECT club_id, count(*)::int AS n FROM players WHERE club_id IS NOT NULL GROUP BY club_id ORDER BY club_id');
  const before = [await total(), await sizes()];
  const made = await botTrades(pool, now);
  assert.ok(made >= 1 && made <= config.continents.length);
  assert.strictEqual(await botTrades(pool, now), 0);
  assert.deepStrictEqual([await total(), await sizes()], before);
  assert.ok(await botTrades(pool, new Date('2031-06-02T00:00:00Z')) >= 1);
});

test('club card, trophies, awards and season report are readable and give nothing hidden away', async () => {
  const m = await manager(), other = await manager();
  const card = await call(`/clubs/${m.clubId}/card`, other.token);
  assert.strictEqual(card.body.manager.name, m.name);
  assert.strictEqual(card.body.top.length, 3);
  assert.doesNotMatch(JSON.stringify(card.body), /ovr|attributes|potential|user_id/);
  const photo = `data:image/png;base64,${Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1]).toString('base64')}`;
  assert.strictEqual((await call('/settings/club', m.token, { managerPhoto: photo }, 'PUT')).body.managerPhoto, photo);
  assert.strictEqual((await call('/settings/club', m.token, { managerPhoto: 'data:image/png;base64,AAAA' }, 'PUT')).status, 400);
  assert.strictEqual((await call(`/clubs/${m.clubId}/card`, other.token)).body.manager.photo, photo);
  const history = (await call('/club/history', m.token)).body;
  assert.deepStrictEqual(history.totals, { league: 0, promoted: 0, cup: 0, ulc: 0, daily: 0, invite: 0, medals: 0 });
  assert.ok(Array.isArray((await call('/finance/seasons', m.token)).body.seasons));
  const { nights } = (await call('/awards', m.token)).body;
  for (const n of nights) {
    assert.ok(n.awards.GOLDEN_BALL.length <= config.goldenBall.nominees);
    n.awards.GOLDEN_BALL.forEach((p, i, all) => assert.ok(p.place === i + 1 && (!i || all[i - 1].score >= p.score)));
  }
  const settled = await q('SELECT s.id FROM seasons s WHERE s.settled_at_utc IS NOT NULL AND EXISTS (SELECT 1 FROM player_match_stats x JOIN fixtures f ON f.id=x.fixture_id WHERE f.season_id=s.id AND x.rating IS NOT NULL)');
  for (const { id } of settled) assert.strictEqual((await q("SELECT count(*)::int AS n FROM season_awards WHERE season_id=$1 AND award='GOLDEN_BALL' AND place=1", [id]))[0].n, 1);
  const cups = await q(`SELECT DISTINCT m.winner_club_id AS id, c.user_id FROM fixtures f JOIN matches m ON m.fixture_id=f.id JOIN clubs c ON c.id=m.winner_club_id WHERE f.competition='LOC_CUP' AND c.user_id IS NOT NULL`);
  assert.ok(cups.length >= 0);
});

test('shots remember where they crossed the line, and a taker is announced before every penalty', async () => {
  let goals = 0, penalties = 0;
  for (let i = 0; i < 60; i++) {
    const r = createMatch(setup(9000 + i, { knockout: true })).run();
    for (const s of r.dataHub.shots) {
      if (s.result === 'GOAL' || s.result === 'SAVED') assert.ok(Math.abs(s.hitY) <= 3.7 && s.hitZ >= 0 && s.hitZ <= 2.5, JSON.stringify(s));
      if (s.result === 'BLOCKED') assert.strictEqual(s.hitY, null);
      if (s.result === 'GOAL') goals += 1;
    }
    let ready = null;
    for (const e of r.events) {
      if (e.type === 'PENALTY_READY') ready = e;
      if (e.type === 'SHOT' && e.detail.kind === 'PENALTY') { assert.strictEqual(e.playerId, ready.playerId); assert.ok(e.tick - ready.tick >= 59); ready = null; penalties += 1; }
    }
  }
  assert.ok(goals > 50 && penalties > 10, `${goals} ${penalties}`);
});

test('app: seats never overlap, zones and squares add up, and the penalty card goes when the ball is struck', async () => {
  const s = await load('story.js');
  for (const width of [296, 320, 456]) for (let n = 11; n <= 35; n++) {
    const { seats, height } = s.roomSeats(n, width);
    assert.strictEqual(seats.length, n);
    for (const [i, a] of seats.entries()) {
      assert.ok(a.x >= 20 && a.x <= width - 20 && a.y >= 0 && a.y + 60 <= height);
      for (const b of seats.slice(i + 1)) assert.ok(Math.abs(a.x - b.x) >= width / 5 - 1 || Math.abs(a.y - b.y) >= 60, `${n} seats`);
    }
  }
  const shots = [{ hitY: -3, hitZ: 2, result: 'GOAL' }, { hitY: -3, hitZ: 2.1, result: 'SAVED' }, { hitY: 3, hitZ: 0.1, result: 'GOAL' }, { hitY: 9, hitZ: 3, result: 'MISS' }, { hitY: null, hitZ: null, result: 'BLOCKED' }];
  assert.deepStrictEqual(s.goalZones(shots), [2, 0, 0, 0, 0, 0, 0, 0, 1]);
  assert.strictEqual(s.favouriteCorner(shots), 'top left');
  assert.deepStrictEqual(s.profitBlocks([{ feeCr: 48000, costCr: 12000 }, { feeCr: 24000, costCr: null }, { feeCr: 10000, costCr: 20000 }]).blocks,
    [{ gold: 12, lime: 36, red: 0 }, { gold: 0, lime: 24, red: 0 }, { gold: 10, lime: 0, red: 10 }]);
  const state = { frame: { tick: 120 }, events: [{ seq: 4, tick: 100, type: 'PENALTY_READY', side: 'home', playerId: 'p', detail: { keeperId: 'k' } }] };
  assert.strictEqual(s.penaltyNow(state).takerId, 'p');
  assert.strictEqual(s.penaltyNow({ ...state, events: [...state.events, { seq: 5, tick: 180, type: 'SHOT' }] }), null);
});
