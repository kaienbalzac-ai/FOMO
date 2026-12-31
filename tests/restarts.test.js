'use strict';
// The laws of the game at every restart, checked on the pitch as it is drawn at the moment of the kick
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { createMatch } = require('../engine');
const { setup } = require('../scripts/fixtures');

const goalOf = (side) => (side === 'home' ? 105 : 0);
const inBox = (p, side) => Math.abs(goalOf(side) - p.x) < 16.5 && Math.abs(p.y - 34) < 20.15;

// Every dead ball of some matches: the picture one tick before the kick and how long it took
function restarts(from, count, extra = {}) {
  const found = [];
  for (let i = from; i < from + count; i++) {
    const m = createMatch({ ...setup(i), ...extra }, { view: true });
    let last = null, start = null;
    while (m.step()) {
      const s = m.snapshot();
      if (s.dead && s.dead.from !== start?.from) start = { from: s.dead.from, tick: s.tick };
      if (last?.dead && last.dead.left <= 2 && !s.dead && /HALF$|^ET_|PENALTIES/.test(s.phase)) found.push({ ...last.dead, ticks: s.tick - start.tick, players: last.players, ball: last.ball, keepers: null, id: i });
      last = s;
    }
  }
  return found;
}
const all = restarts(0, 45), of = (kind) => all.filter((r) => r.kind === kind);

test('a penalty: nobody but the taker and the goalkeeper is in the box or nearer than 9.15 metres', () => {
  const kicks = of('PENALTY');
  assert.ok(kicks.length >= 3, String(kicks.length));
  for (const r of kicks) {
    const inside = r.players.filter((p) => inBox(p, r.side));
    assert.deepStrictEqual(inside.filter((p) => p.side === r.side).map((p) => p.id), [r.takerId]);
    assert.strictEqual(inside.filter((p) => p.side !== r.side).length, 1);
    const keeper = inside.find((p) => p.side !== r.side);
    assert.ok(Math.abs(keeper.x - goalOf(r.side)) < 1.6 && Math.abs(keeper.y - 34) < 3.66);
    for (const p of r.players.filter((x) => !inside.includes(x))) assert.ok(Math.hypot(p.x - r.x, p.y - r.y) > 9.1);
  }
});

test('a goal kick: the other side is out of the box, and the ball is still on its spot', () => {
  const kicks = of('GOAL_KICK').filter((r) => r.ticks > 72);
  assert.ok(kicks.length > 100);
  const wrong = kicks.filter((r) => r.players.some((p) => p.side !== r.side && inBox(p, r.side === 'home' ? 'away' : 'home')));
  assert.ok(wrong.length <= kicks.length * 0.01, `${wrong.length} of ${kicks.length}`);
  for (const r of kicks) assert.ok(Math.hypot(r.ball.x - r.x, r.ball.y - r.y) < 1);
});

test('a free kick: the other side keeps its distance', () => {
  const kicks = [...of('FREE_KICK'), ...of('INDIRECT')];
  assert.ok(kicks.length > 100);
  const near = kicks.filter((r) => r.players.some((p) => p.side !== r.side && Math.hypot(p.x - r.x, p.y - r.y) < 8.8));
  assert.ok(near.length <= kicks.length * 0.03, `${near.length} of ${kicks.length}`);
});

test('a corner: the box is full, the taker is at the flag, and both sides leave men behind', () => {
  const kicks = of('CORNER');
  assert.ok(kicks.length > 40);
  for (const r of kicks) {
    const taker = r.players.find((p) => p.id === r.takerId);
    assert.ok(taker && Math.hypot(taker.x - r.x, taker.y - r.y) < 5, 'he is there');
    assert.ok(Math.hypot(r.ball.x - r.x, r.ball.y - r.y) < 1);
  }
  const mean = (side) => kicks.reduce((n, r) => n + r.players.filter((p) => (p.side === r.side) === side && inBox(p, r.side)).length, 0) / kicks.length;
  assert.ok(mean(true) >= 3.5 && mean(false) >= 6, `${mean(true)} ${mean(false)}`);
});

test('every dead ball gives them time to walk to their places and stand still', () => {
  const least = { THROW_IN: 60, GOAL_KICK: 100, CORNER: 140, FREE_KICK: 80, INDIRECT: 80, PENALTY: 120 };
  for (const [kind, ticks] of Object.entries(least)) {
    const long = of(kind).filter((r) => kind !== 'GOAL_KICK' || r.ticks > 72); // a ball the keeper holds is played at once
    assert.ok(long.length && long.every((r) => r.ticks >= ticks), `${kind} ${Math.min(...long.map((r) => r.ticks))}`);
  }
  assert.ok(of('THROW_IN').length > 100, 'balls go over the touchline');
});

test('a throw-in is in his hands over his head, on the line', () => {
  const good = of('THROW_IN').filter((r) => r.ball.z > 1.5 && (r.ball.y < 1.5 || r.ball.y > 66.5));
  assert.ok(good.length > of('THROW_IN').length * 0.95, `${good.length} of ${of('THROW_IN').length}`);
});

test('a shootout: everyone else waits at the halfway line', () => {
  const kicks = restarts(0, 3, { penaltiesOnly: true, knockout: true }).filter((r) => r.kind === 'SHOOTOUT').slice(2);
  assert.ok(kicks.length > 6);
  for (const r of kicks) assert.ok(r.players.filter((p) => inBox(p, r.side)).length <= 3, String(r.players.filter((p) => inBox(p, r.side)).length));
});

test('the screen shows it: gestures, the flag, the sign and the camera', async () => {
  const { poses, noteNow, focusOf } = await import(path.join(__dirname, '../app/src/matchArt.js'));
  const { flagNow } = await import(path.join(__dirname, '../app/src/officials.js'));
  const r = of('CORNER')[0], frame = (left) => ({ tick: r.from + 164 - left, phase: 'FIRST_HALF', moment: null, players: r.players, ball: r.ball, dead: { ...r, left } });
  assert.strictEqual(poses(frame(20), []).get(r.takerId), 'ARM_UP');
  assert.strictEqual(poses(frame(2), []).get(r.takerId), 'KICK');
  assert.ok(new Set(poses(frame(60), []).values()).size >= 1);
  assert.strictEqual(noteNow({ frame: frame(20), events: [], phase: 'FIRST_HALF', over: null }).title, 'CORNER');
  assert.ok(flagNow(frame(150)) && !flagNow(frame(20)));
  assert.ok(Math.abs(focusOf(frame(20), []).x - r.x) < 12);
  const p = of('PENALTY')[0];
  assert.ok([...poses({ tick: p.from + 100, phase: 'FIRST_HALF', moment: null, players: p.players, ball: p.ball, dead: { ...p, left: 30 } }, []).values()].includes('SPREAD'));
});
