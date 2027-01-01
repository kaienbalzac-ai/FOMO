'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readOrders, MAX_RULES } = require('../shared/orders');
const { runMatch } = require('../engine/assistant');
const { replay } = require('../engine/match');
const { createApp } = require('../server/api/app');
const { ordersFor } = require('../server/src/assistant');
const { config } = require('../shared/rules');
const { createTestPool } = require('./support/pool');
const crypto = require('node:crypto');
const { generateSquad } = require('../shared/starter');
const { pickDualLineup } = require('../engine/lineup');

const team = () => pickDualLineup(generateSquad().map((p) => ({ id: crypto.randomUUID(), morale: 50, energy: 100, ...p })), { formationId: '4-3-3', slots: null }, { formationId: '4-3-3', slots: null });
const makeSetup = (seed) => ({ matchId: seed, seed, home: team(), away: team() });

const said = (text) => readOrders(text).rules.map((r) => r.text);
test('reads orders in English and says back what it understood', () => {
  const table = {
    'If losing after minute 70, play 4-2-4 and attack with everyone': 'When losing from minute 70: play 4-2-4, attack with everyone',
    'if they play 4-3-3 use 4-4-2': 'When they play 4-3-3: play 4-4-2',
    'If they play 3-5-2, play 4-3-3 and press': 'When they play 3-5-2: play 4-3-3, press hard',
    'If losing by 2 then attack': 'When losing by 2 or more: attack',
    'attack if level in the last 10 minutes': 'When level from minute 80: attack',
    'After minute 60, replace tired players': 'From minute 60: replace the most tired player',
    'Play 4-4-2 and press': 'From kick-off: play 4-4-2, press hard',
    'If they get a red card, attack': 'When they have a man sent off: attack',
    'When winning after 80 minutes defend and slow down': 'When leading from minute 80: defend, slow the game down',
    'If leading by 2 goals, defend': 'When leading by 2 or more: defend',
    'If level after minute 60, strikers take risks': 'When level from minute 60: the strikers take risks',
  };
  for (const [text, words] of Object.entries(table)) assert.deepEqual(said(text), [words], text);
});
test('what it cannot read is given back, never guessed', () => {
  const why = (t) => { const r = readOrders(t); assert.equal(r.rules.length, 0, t); return r.unread[0].why; };
  assert.equal(why("If leading don't press"), 'NEGATIVE');
  assert.equal(why('If losing never attack'), 'NEGATIVE');
  assert.equal(why('if losing play 9-9-9'), 'UNKNOWN_SHAPE');
  assert.equal(why('win this please'), 'NO_ACTION');
  assert.equal(why('if it rains, attack'), 'NO_CONDITION');
  assert.equal(why('kalau kalah, press'), 'ENGLISH_ONLY');
  assert.equal(readOrders(Array(10).fill('attack').join('\n')).rules.length, MAX_RULES);
  assert.deepEqual(readOrders(null), { rules: [], unread: [] });
});

test('one line or one named player gets his own job', () => {
  const squad = [{ id: 'a', name: 'Amir Hakim' }, { id: 'b', name: 'Danish Hakim' }, { id: 'c', name: "Sean O'Neil" }];
  const read = (t) => readOrders(t, squad);
  assert.deepEqual(read('if level, strikers take risks and attack').rules[0].then, [{ type: 'PLAYER_ORDER', value: 'TAKE_RISKS', places: ['ST'] }, { type: 'STRATEGY', value: 'ATTACKING' }]);
  assert.equal(read('Amir press').rules[0].text, 'From kick-off: Amir Hakim presses hard');
  assert.deepEqual(read('after minute 60, take off O’Neil').rules[0].then, [{ type: 'SUB_PLAYER', out: 'c' }]);
  assert.deepEqual(read('after minute 60, bring on Danish for Amir').rules[0].then, [{ type: 'SUB_PLAYER', out: 'a', in: 'b' }]);
  assert.deepEqual(read('after minute 60, replace Amir with Danish').rules[0].then, [{ type: 'SUB_PLAYER', out: 'a', in: 'b' }]);
  assert.equal(read('Hakim press').rules[0].then[0].type, 'TWEAK', 'two men share this name, so it is for the team');
  const part = read('if losing, attack and tell Zidane to fly');
  assert.deepEqual([part.rules.length, part.unread[0].text], [1, 'tell zidane to fly']);
  assert.deepEqual(read('swap wingers').rules[0].then, [{ type: 'TWEAK', value: 'SWAP_WINGS' }]);
});

test('in a match: orders are followed, legal, and the match replays exactly', () => {
  let followed = 0;
  for (let i = 0; i < 30; i++) {
    const setup = makeSetup(`assistant-${i}`);
    const orders = readOrders('If losing, attack with everyone\nIf leading, defend\nAfter minute 60, replace tired players\nafter minute 30, play 4-4-2\nmidfield press\nafter minute 50, take off Bravo and defend', [{ id: setup.home.starters[9].id, name: 'Bravo Tester' }]).rules;
    assert.equal(orders.length, 6);
    setup.home.orders = orders;
    const r = runMatch(setup);
    assert.equal(r.events.filter((e) => e.type === 'INPUT_REJECTED').length, 0);
    const mine = r.inputs.filter((x) => x.command.by === 'AI');
    assert.ok(mine.every((x) => x.side === 'home'));
    assert.ok(mine.filter((x) => x.command.type === 'SUB').length <= config.match.maxSubs);
    assert.ok(mine.some((x) => x.command.type === 'PLAYER_ORDER') && (mine.some((x) => x.command.type === 'SUB' && x.command.out === setup.home.starters[9].id)
      || r.events.some((e) => (['RED_CARD', 'OFF_HURT'].includes(e.type) && e.playerId === setup.home.starters[9].id) || (e.type === 'SUBSTITUTION' && e.detail.out === setup.home.starters[9].id))), 'he comes off, unless he was already sent off or hurt');
    followed += mine.length;
    assert.ok(r.events.some((e) => e.type === 'ASSISTANT' && e.side === 'home'));
    const again = replay(JSON.parse(JSON.stringify(setup)), JSON.parse(JSON.stringify(r.inputs)));
    assert.deepEqual(again.score, r.score);
    assert.deepEqual(again.events, r.events);
  }
  assert.ok(followed >= 12);
});

let pool, server, base, me;
const NOW = new Date('2021-05-04T08:00:00Z');
const call = async (method, url, body, token = me?.token) => { const res = await fetch(base + url, { method, headers: { authorization: `Bearer ${token}` }, body: body && JSON.stringify(body) }); return { status: res.status, body: await res.json() }; };
test.before(async () => {
  pool = createTestPool();
  server = createApp({ pool, now: () => NOW });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  me = (await call('POST', '/auth/register', { username: 'assist_a', password: 'correct horse', clubName: 'Assist FC', continent: 'ASIA', countryCode: 'MY' })).body;
});
test.after(async () => { server.close(); await pool.end(); });

test('ten free matches, then diamonds; resting or empty orders use nothing', async () => {
  const club = (await pool.query('SELECT id FROM clubs WHERE user_id=$1', [me.userId])).rows[0].id;
  assert.equal((await call('GET', '/assistant')).body.matches, 10);
  assert.deepEqual(await ordersFor(pool, club), []);
  const saved = (await call('PUT', '/assistant', { text: 'If losing, attack\nbla bla' })).body;
  assert.deepEqual([saved.rules.length, saved.unread.length, saved.matches], [1, 1, 10]);
  assert.equal((await ordersFor(pool, club)).length, 1);
  assert.equal((await call('GET', '/assistant')).body.matches, 9);
  await call('PUT', '/assistant', { on: false });
  assert.deepEqual(await ordersFor(pool, club), []);
  assert.equal((await call('GET', '/assistant')).body.text, 'If losing, attack\nbla bla', 'resting keeps the orders');
  assert.equal((await call('PUT', '/assistant', { text: 'x'.repeat(601) })).body.error, 'BAD_ORDERS');
  const bought = (await call('POST', '/assistant/matches')).body;
  assert.deepEqual([bought.matches, bought.diamonds], [14, 40]);
});

test('looks: seen before they are bought, paid once, worn only by the owner', async () => {
  assert.equal((await call('PUT', '/stadium/skin', { skin: 'OCEAN' })).body.error, 'LOOK_NOT_OWNED');
  assert.equal((await call('POST', '/shop/looks', { skin: 'OCEAN' })).body.error, 'NOT_ENOUGH_DIAMONDS');
  await pool.query('UPDATE users SET diamonds=130 WHERE id=$1', [me.userId]);
  const both = await Promise.all([call('POST', '/shop/looks', { skin: 'OCEAN' }), call('POST', '/shop/looks', { skin: 'OCEAN' })]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);
  const w = (await call('GET', '/shop/looks')).body;
  assert.deepEqual([w.diamonds, w.skin, w.topUp, w.passes.map((p) => p.yours)], [70, 'OCEAN', false, [false, false, false]]);
  assert.equal((await call('PUT', '/stadium/skin', { skin: 'MIDNIGHT' })).status, 200);
});

test('passes: only an administrator gives them', async () => {
  const url = `/admin/users/${me.userId}/passes/FOUNDER`;
  assert.equal((await call('POST', url)).status, 403);
  await pool.query("UPDATE users SET role='ADMIN' WHERE id=$1", [me.userId]);
  assert.deepEqual((await call('POST', url)).body.passes, ['FOUNDER']);
  assert.equal((await call('POST', url.replace('FOUNDER', 'GOLD'))).status, 400);
  assert.ok((await call('GET', '/shop/looks')).body.passes.find((p) => p.id === 'FOUNDER').yours);
  assert.deepEqual((await call('DELETE', url)).body.passes, []);
});
