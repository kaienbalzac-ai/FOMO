'use strict';
// Things nobody expects, and the good sense of the players: shoot when clear, keep the ball at goal kicks, keep the shape
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { createMatch, replay } = require('../engine');
const { setup } = require('../scripts/fixtures');

const ALL = Array.from({ length: 260 }, (_, i) => ({ i, r: createMatch(setup(i)).run() }));
const of = (type) => ALL.flatMap(({ i, r }) => r.events.filter((e) => e.type === type).map((e) => ({ ...e, i, r })));

test('a hand on the line: sent off, a penalty for the others, no goal, and it stays rare', () => {
  const hands = of('HANDBALL');
  assert.ok(hands.length >= 2 && hands.length < 26, String(hands.length));
  for (const h of hands) {
    const after = h.r.events.filter((e) => e.tick === h.tick && e.seq > h.seq);
    assert.ok(after.some((e) => e.type === 'RED_CARD' && e.playerId === h.playerId && e.detail.reason === 'GOAL_HAND'));
    assert.ok(after.some((e) => e.type === 'PENALTY_AWARDED' && e.side !== h.side && e.detail.hand));
    assert.ok(!after.some((e) => e.type === 'GOAL'));
  }
});

test('elbows, dives, tempers, bare chests and the post, each with its card, and all of it replays', () => {
  const reasons = of('RED_CARD').concat(of('YELLOW_CARD')).map((e) => `${e.type[0]}:${e.detail.reason}`);
  for (const why of ['R:ELBOW', 'Y:SCUFFLE', 'Y:SHIRT_OFF']) assert.ok(reasons.includes(why), why);
  assert.ok(of('WOODWORK').length > 40);
  for (const s of of('SCUFFLE')) assert.ok(s.detail.groups.home.length && s.detail.groups.away.length);
  assert.ok(of('SCUFFLE').length < ALL.length * 0.25);
  assert.ok(of('RED_CARD').length < ALL.length * 0.3, String(of('RED_CARD').length));
  const { i, r } = ALL.find((x) => x.r.events.some((e) => e.type === 'HANDBALL'));
  assert.deepStrictEqual(replay(setup(i), r.inputs), r);
});

test('five seconds: a side that keeps wasting time loses the throw-in, and a goal kick becomes a corner', () => {
  let counted = 0;
  for (let i = 0; i < 120 && counted < 4; i++) {
    const m = createMatch(setup(i)), order = { key: 'timeWasting', value: true, type: 'TEAM' };
    for (const side of ['home', 'away']) m.submit(side, order);
    const { events } = m.run();
    for (const e of events.filter((x) => x.type === 'COUNTDOWN_OVER')) {
      const before = events.findLast((x) => x.type === 'COUNTDOWN' && x.seq < e.seq);
      assert.notStrictEqual(before.side, e.side);
      assert.ok(events.some((x) => x.seq > e.seq && x.seq < e.seq + 4 && x.type === 'CORNER_AWARDED' && x.side === e.side) === (e.detail.kind === 'GOAL_KICK'));
      counted += 1;
    }
  }
  assert.ok(counted >= 1, String(counted));
});

// Who has the ball, seen from the picture alone
const holder = (s) => s.players.reduce((best, p) => { const far = Math.hypot(p.x - s.ball.x, p.y - s.ball.y); return !best || far < best.far ? { p, far } : best; }, null);

test('clear in front of goal he shoots: he does not turn away and pass it to the side', () => {
  let clear = 0, shot = 0, passed = 0;
  for (let i = 0; i < 24; i++) {
    const m = createMatch(setup(i), { view: true });
    let him = null, seq = 0, last = null;
    while (m.step()) {
      const s = m.snapshot(), fresh = m.eventsFrom(seq), { p, far } = holder(s);
      if (fresh.length) seq = fresh.at(-1).seq + 1;
      if (him) {
        if (fresh.some((e) => ['SHOT', 'GOAL', 'SAVE', 'MISS', 'BLOCK', 'WOODWORK'].includes(e.type))) { shot += 1; him = null; }
        else if (s.dead || s.tick - him.tick > 80) him = null;
        else if (p.id !== him.id && far < 1.6 && p.id !== him.keeper) { if (p.side === him.side) passed += 1; him = null; }
      } else if (!s.dead && far < 1.8 && s.ball.z < 0.5 && p.id !== last && /HALF$/.test(s.phase)) {
        const gx = p.side === 'home' ? 105 : 0, foes = s.players.filter((q) => q.side !== p.side), keeper = foes.reduce((a, q) => (Math.abs(q.x - gx) < Math.abs(a.x - gx) ? q : a));
        const blocked = foes.some((q) => q !== keeper && (Math.hypot(q.x - p.x, q.y - p.y) < 2.5 || (Math.abs(q.x - gx) < Math.abs(p.x - gx) && Math.abs((q.y - p.y) - (34 - p.y) * (q.x - p.x) / (gx - p.x)) < 2.2)));
        if (Math.hypot(gx - p.x, 34 - p.y) < 18 && Math.abs(p.y - 34) < 14 && !blocked) { clear += 1; him = { id: p.id, side: p.side, tick: s.tick, keeper: keeper.id }; }
      }
      if (far < 1.8) last = p.id;
    }
  }
  assert.ok(clear > 100 && shot > clear * 0.72, `${shot} of ${clear}`);
  assert.ok(passed < clear * 0.06, `${passed} of ${clear}`);
});

test('three men stay behind the ball when the side attacks, and friends do not stand on one spot', () => {
  let looks = 0, safe = 0, near = 0, pairs = 0;
  for (let i = 0; i < 10; i++) {
    const m = createMatch(setup(i));
    while (m.step()) {
      const s = m.snapshot(), { p, far } = holder(s);
      if (s.tick % 40 || s.dead || far > 0.5 || !/HALF$/.test(s.phase)) continue;
      const up = (q) => (p.side === 'home' ? q.x : 105 - q.x);
      if (up(p) < 72) continue;
      const mine = s.players.filter((q) => q.side === p.side && q !== p && up(q) > 25);
      looks += 1;
      if (mine.filter((q) => up(q) < up(p) - 4).length >= 3) safe += 1;
      mine.forEach((a, k) => mine.slice(k + 1).forEach((b) => { pairs += 1; if (Math.hypot(a.x - b.x, a.y - b.y) < 3) near += 1; }));
    }
  }
  assert.ok(looks > 80 && safe > looks * 0.85, `${safe} of ${looks}`);
  assert.ok(near < pairs * 0.03, `${near} of ${pairs}`);
});

test('the screen shows what he did before the card, and has words for all of it', async () => {
  const { pictureNow, noteNow, poses, lookOf } = await import(path.join(__dirname, '../app/src/matchArt.js'));
  const { commentary } = await import(path.join(__dirname, '../app/src/commentary.js'));
  const h = of('HANDBALL')[0], events = h.r.events, card = events.find((e) => e.type === 'RED_CARD' && e.tick === h.tick);
  const state = (tick) => ({ events: events.filter((e) => e.tick <= tick), over: null, phase: 'SECOND_HALF', lineups: { home: [], away: [] }, clubs: { home: 'A', away: 'B' }, frame: { tick, phase: 'SECOND_HALF', moment: null, dead: null, ball: { x: 1, y: 34, z: 0 }, players: [{ id: h.playerId, side: h.side, x: 1, y: 34 }] } });
  assert.strictEqual(noteNow(state(h.tick + 5)).title, 'HANDBALL');
  assert.notStrictEqual(pictureNow(state(h.tick + 10))?.type, 'RED_CARD');
  assert.strictEqual(pictureNow(state(h.tick + 60))?.seq, card.seq);
  assert.strictEqual(poses(state(h.tick + 5).frame, state(h.tick + 5).events).get(h.playerId), 'HAND');
  assert.strictEqual(lookOf('ROLL'), 'PAIN');
  const said = commentary({ ...state(h.tick + 60), minute: 90 }).map((l) => l.text).join(' ');
  assert.match(said, /with his hands/);
});
