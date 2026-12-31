'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { createMatch, replay } = require('../engine');
const { runMatch } = require('../engine/assistant');
const { toLane, inTheWay, looseTouch, wallSize, addedMinutes } = require('../engine/duels');
const { config } = require('../shared/rules');
const { setup } = require('../scripts/fixtures');

const PLAY = config.match.play;
const app = (name) => import(path.join(__dirname, '../app/src', name));
// Runs with other settings for a moment, so rare things happen often enough to check
async function having(target, values, run) {
  const saved = Object.fromEntries(Object.keys(values).map((k) => [k, target[k]]));
  Object.assign(target, values);
  try { return await run(); } finally { Object.assign(target, saved); }
}

test('lanes, first touch, walls and added time are plain sums', () => {
  assert.deepStrictEqual(toLane({ x: 10, y: 3 }, { x: 0, y: 0 }, { x: 20, y: 0 }), { along: 0.5, away: 3 });
  const near = { x: 10, y: 0.3, ovr: 70 }, far = { x: 10, y: 9, ovr: 70 }, from = { x: 0, y: 0 }, to = { x: 20, y: 0 };
  assert.deepStrictEqual(inTheWay([far, near], from, to, false).map((x) => x.f), [near]);
  assert.strictEqual(inTheWay([near], from, to, true).length, 0, 'a high ball goes over him');
  const calm = { control: 80, length: 8, pressure: 9 };
  for (const worse of [{ control: 45 }, { length: 40 }, { pressure: 0.5 }, { weather: 0.03 }, { tired: 0.9 }]) assert.ok(looseTouch({ ...calm, ...worse }) >= looseTouch(calm));
  assert.ok(looseTouch({ control: 50, length: 40, pressure: 0.5, tired: 0.9 }) > looseTouch(calm) * 3);
  assert.ok(wallSize(18) > wallSize(30) && wallSize(60) === 2);
  assert.deepStrictEqual([addedMinutes(0), addedMinutes(6), addedMinutes(99)], [1, 2, 3]);
});

test('throw-ins, blocks, advantage, knocks and added time all happen, and a match with them replays exactly', () => {
  const seen = {};
  for (let i = 0; i < 80; i++) {
    const s = { ...setup(4000 + i), homeEdge: 0.8, weather: ['CLEAR', 'RAIN', 'WIND'][i % 3] }, r = createMatch(s).run();
    for (const e of r.events) seen[e.type] = (seen[e.type] ?? 0) + 1;
    if (i % 10 === 0) assert.deepStrictEqual(replay(s, r.inputs), r);
    for (const e of r.events.filter((x) => x.type === 'ADDED_TIME')) assert.ok(e.detail.minutes >= 1 && e.detail.minutes <= 3);
    // Every advantage ends well or goes back; the free kick never belongs to the other side
    for (const e of r.events.filter((x) => x.type === 'ADVANTAGE_OVER')) assert.strictEqual(r.events.findLast((x) => x.seq < e.seq && x.type === 'ADVANTAGE').side, e.side);
  }
  for (const type of ['THROW_IN', 'BLOCK', 'REBOUND', 'ADVANTAGE', 'ADVANTAGE_OVER', 'CLAIM', 'KNOCK', 'ADDED_TIME', 'CORNER_AWARDED']) assert.ok(seen[type], `${type} never happened`);
});

test('a hurt player is changed by himself after five seconds, or for the man the manager chose', async () => {
  await having(PLAY.knock, { foul: 0.5, bad: 1 }, () => {
    let own = 0, chosen = 0;
    for (let i = 0; i < 12; i++) {
      const s = setup(5000 + i), m = createMatch(s);
      let asked = 0;
      while (m.step()) {
        const hurt = m.eventsFrom(asked).find((e) => e.type === 'INJURY' && e.side === 'home');
        if (hurt && !chosen && m.snapshot().tick - hurt.tick < 10) {
          const on = s.home.bench.find((p) => p.position !== 'GK');
          m.submit('home', { type: 'SUB', out: hurt.playerId, in: on.id });
          asked = hurt.seq + 1; chosen += 1;
        }
      }
      const r = m.run();
      for (const e of r.events.filter((x) => x.type === 'INJURY')) {
        const after = r.events.find((x) => x.seq > e.seq && ((x.type === 'SUBSTITUTION' && x.detail.out === e.playerId) || (x.type === 'OFF_HURT' && x.playerId === e.playerId)));
        if (after) { own += 1; assert.ok(after.tick - e.tick <= 20 * PLAY.knock.waitSeconds + 120, 'nobody waits for ever' /* a VAR check comes first */); }
        assert.ok(!r.events.some((x) => after && x.seq > after.seq && x.playerId === e.playerId && ['SHOT', 'GOAL'].includes(x.type)), 'he is off');
      }
      for (const side of ['home', 'away']) assert.ok(r.events.filter((x) => x.type === 'SUBSTITUTION' && x.side === side).length <= 5);
      assert.deepStrictEqual(replay(s, r.inputs), r);
    }
    assert.ok(own > 5 && chosen === 1);
  });
});

test('bots change their plan: they chase a lost match, protect a lead and replay the same', () => {
  const seen = new Set();
  for (let i = 0; i < 30; i++) {
    const s = setup(6000 + i);
    s.home.orders = config.assistant.bots;
    const r = runMatch(s);
    for (const e of r.events.filter((x) => x.type === 'STRATEGY' && x.side === 'home')) {
      const goals = (side) => r.events.filter((x) => x.type === 'GOAL' && x.side === side && x.seq < e.seq).length - r.events.filter((x) => x.type === 'GOAL_DISALLOWED' && x.side === side && x.seq < e.seq).length;
      if (e.detail.value === 'OVERLOAD') seen.add('chase');
      if (e.detail.value === 'DEFENSIVE' && goals('home') > goals('away')) seen.add('protect');
    }
    if (r.events.some((x) => x.type === 'SUBSTITUTION' && x.side === 'home')) seen.add('fresh');
    assert.ok(!r.events.some((x) => x.type === 'INPUT_REJECTED' && x.detail?.reason === 'UNKNOWN_COMMAND'));
    assert.deepStrictEqual(replay(s, r.inputs), r);
  }
  assert.deepStrictEqual([...seen].sort(), ['chase', 'fresh', 'protect']);
});

test('the app has words and a sign for the new events', async () => {
  const { noteNow, hurtOnes, pictureNow, poses } = await app('matchArt.js');
  const state = (e, tick) => ({ events: [e], frame: { tick, players: [] }, phase: 'FIRST_HALF', over: null });
  const knock = { seq: 1, tick: 100, type: 'KNOCK', side: 'home', playerId: 'a', detail: {} };
  assert.strictEqual(noteNow(state(knock, 110)).playerId, 'a');
  assert.strictEqual(noteNow(state(knock, 200)), null);
  assert.ok(hurtOnes([knock]).has('a'));
  assert.ok(pictureNow(state({ ...knock, type: 'ADDED_TIME', detail: { minutes: 2 } }, 101)));
  assert.ok(poses);
});
