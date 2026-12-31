'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { createMatch, replay } = require('../engine');
const { runMatch } = require('../engine/assistant');
const { toLane, inTheWay, looseTouch, wallSize, addedMinutes, downTicks } = require('../engine/duels');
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
  assert.deepStrictEqual([addedMinutes(0), addedMinutes(130), addedMinutes(9999)], [1, 2, 6]);
});

test('throw-ins, blocks, advantage, knocks and added time all happen, and a match with them replays exactly', () => {
  const seen = {};
  for (let i = 0; i < 80; i++) {
    const s = { ...setup(4000 + i), homeEdge: 0.8, weather: ['CLEAR', 'RAIN', 'WIND'][i % 3] }, r = createMatch(s).run();
    for (const e of r.events) seen[e.type] = (seen[e.type] ?? 0) + 1;
    if (i % 10 === 0) assert.deepStrictEqual(replay(s, r.inputs), r);
    for (const e of r.events.filter((x) => x.type === 'ADDED_TIME')) assert.ok(e.detail.minutes >= 1 && e.detail.minutes <= 6);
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

test('the ball over the goal line is a corner or a goal kick, and every stop has a pause', () => {
  const seen = { GOAL_KICK: 0, CORNER_AWARDED: 0 };
  let waited = 0;
  for (let i = 0; i < 40; i++) {
    const r = createMatch(setup(7000 + i)).run();
    waited += r.waited;
    r.events.forEach((e, k) => {
      if (e.type in seen) seen[e.type] += 1;
      if (e.type === 'MISS') assert.deepStrictEqual([r.events[k + 1].type, r.events[k + 1].side], ['GOAL_KICK', e.side === 'home' ? 'away' : 'home']);
      if (e.type === 'FOUL') { const next = r.events.slice(k + 1).find((x) => x.tick > e.tick && ['SHOT', 'GOAL', 'SAVE'].includes(x.type)); if (next) assert.ok(next.tick - e.tick > 30, 'a man needs time to get up'); }
    });
  }
  assert.ok(seen.GOAL_KICK > 200 && seen.CORNER_AWARDED > 60, JSON.stringify(seen));
  assert.ok(waited / 40 / 20 > 30);
});

test('during a check they wait, after it they celebrate, and a goal at the end brings everyone', async () => {
  const { poses, refereeNow, focusOf, pictureNow } = await app('matchArt.js');
  const goal = { seq: 1, tick: 100, type: 'GOAL', side: 'home', playerId: 'a', detail: {}, minute: 90 };
  const players = [{ id: 'a', side: 'home', x: 90, y: 60 }, { id: 'b', side: 'home', x: 80, y: 50 }, { id: 'c', side: 'away', x: 80, y: 30 }, { id: 'd', side: 'away', x: 70, y: 30 }];
  const at = (tick, phase = 'SECOND_HALF') => ({ tick, phase, players, ball: { x: 105, y: 34, z: 0 } });
  const check = [goal, { seq: 2, tick: 100, type: 'VAR_CHECK', detail: { ticks: 90 } }];
  assert.ok([...poses(at(120, 'VAR_CHECK'), check).values()].every((x) => x === 'WAIT' || x === 'HEAD'));
  assert.strictEqual(refereeNow(at(120, 'VAR_CHECK'), check).pose, 'EAR');
  const given = [...check, { seq: 3, tick: 100, type: 'VAR_DECISION', detail: {} }];
  assert.strictEqual(poses(at(195), given).get('b'), 'CHEER');
  assert.strictEqual(focusOf(at(210), given).x, 90);
  const no = [...given, { seq: 4, tick: 100, type: 'GOAL_DISALLOWED', side: 'home', playerId: 'a' }];
  assert.strictEqual(poses(at(195), no).get('a'), 'HEAD');
  const late = [{ ...goal, detail: { late: 'WINNER' } }];
  assert.strictEqual(poses(at(200), late).get('b'), 'JUMP');
  assert.strictEqual(poses(at(200), late).get('d'), 'DOWN');
  const foul = [{ seq: 1, tick: 100, type: 'FOUL', side: 'home', playerId: 'a', detail: { victimId: 'c' } }];
  assert.deepStrictEqual([110, 145, 170].map((t) => poses(at(t), foul).get('c') ?? null), ['DOWN', 'RISE', null]);
  assert.ok(refereeNow(at(105), foul).whistle);
  assert.strictEqual(pictureNow({ events: foul, frame: at(105), phase: 'SECOND_HALF' }).type, 'FOUL');
  // On the pitch itself: a late winner, and the whole side is around the man who scored
  for (let i = 0; i < 400; i++) {
    const s = setup(i), quick = createMatch(s).run().events.find((e) => e.type === 'GOAL' && e.detail.late);
    if (!quick) continue;
    const m = createMatch(s, { view: true });
    while (m.snapshot().tick < quick.tick + 130) m.step();
    const now = m.snapshot(), him = now.players.find((p) => p.id === quick.playerId);
    if (now.phase === 'VAR_CHECK') continue;
    const close = now.players.filter((p) => p.side === quick.side && Math.hypot(p.x - him.x, p.y - him.y) < 9).length;
    assert.ok(close >= 9, `${close} men around him`);
    return;
  }
  assert.fail('no late goal');
});

test('a man who slides in and misses is out of the match until he is up, and a hard foul keeps the other one down longer', () => {
  const { slide, standing, light, hard } = config.match.down, quick = { attrs: { pace: 90, strength: 90 } }, slow = { attrs: { pace: 40, strength: 40 } };
  assert.ok(downTicks(slide, slow, 0.9) > downTicks(slide, slow) && downTicks(slide, slow) > downTicks(slide, quick) && downTicks(slide, quick) > downTicks(standing, slow));
  assert.ok(downTicks(hard, quick) > downTicks(light, slow));
  let watched = 0;
  for (let i = 0; i < 8; i++) {
    const m = createMatch(setup(8000 + i));
    let last = null, from = null;
    while (m.step()) {
      const { moment: x, tick, players, phase } = m.snapshot();
      if (x?.type === 'SKILL' && x.slide && x.tick !== last) { last = x.tick; from = players.find((p) => p.id === x.otherId); continue; }
      const now = from && players.find((p) => p.id === from.id);
      if (now && x.tick === last && tick - last < x.down && phase.endsWith('HALF')) {
        if (m.eventsFrom(0).some((e) => e.tick >= last)) { from = null; continue; }
        assert.ok(Math.hypot(now.x - from.x, now.y - from.y) < 0.01, 'he moved while he was on the grass'); watched += 1;
      }
    }
    for (const e of m.run().events.filter((e) => e.type === 'FOUL')) assert.ok(e.detail.down >= 15 && e.detail.down < 260, String(e.detail.down));
  }
  assert.ok(watched > 50);
});

test('the whistle waits for an attack that is still on', () => {
  for (let i = 0; i < 60; i++) {
    const m = createMatch(setup(9000 + i));
    let before = null;
    while (m.step()) { const now = m.snapshot(); if (before && now.phase !== before.phase && ['HALF_TIME', 'FULL_TIME'].includes(now.phase)) assert.ok(!m.eventsFrom(0).some((e) => e.type === 'SHOT' && now.tick - e.tick < 3), 'he blew while the ball was in the air'); before = now; }
  }
});
