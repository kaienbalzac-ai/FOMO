'use strict';
// The owner's own checklist for the match (part 10 of his specification), run without a screen
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { createMatch, replay } = require('../engine');
const { config } = require('../shared/rules');
const { setup } = require('../scripts/fixtures');

const view = () => import(path.join(__dirname, '../app/src/matchView.js'));
const PLAY = config.match.play ?? config.match.tuning.play;
// One walk through some matches, looked at tick by tick
const seen = { box: 0, close: 0, kickoffs: 0, illegal: 0, moved: 0, checks: 0 };
for (let i = 0; i < 24; i++) {
  const m = createMatch(setup(i), { view: true });
  let last = null;
  while (m.step()) {
    const s = m.snapshot();
    if (s.phase === 'VAR_CHECK' && last?.phase === 'VAR_CHECK') { seen.checks += 1; for (const p of s.players) { const q = last.players.find((x) => x.id === p.id); if (q && (q.x !== p.x || q.y !== p.y)) seen.moved += 1; } }
    if (last?.dead?.kind === 'KICK_OFF' && !s.dead && /FIRST|SECOND/.test(s.phase)) {
      seen.kickoffs += 1;
      const d = last.dead;
      if (last.players.some((p) => (p.side !== d.side && Math.hypot(p.x - 52.5, p.y - 34) < 9.15) || (p.id !== d.takerId && (p.side === 'home' ? p.x > 52.6 : p.x < 52.4)))) seen.illegal += 1;
    }
    if (s.dead?.kind === 'CORNER' && s.dead.left === 5) s.players.forEach((a, n) => s.players.slice(n + 1).forEach((b) => { seen.box += 1; if (Math.hypot(a.x - b.x, a.y - b.y) < 2) seen.close += 1; }));
    last = s;
  }
}

test('(a) the pitch keeps 105 to 68 on every screen, and no two discs cover each other in a full box', async () => {
  const { fitPitch, discSize } = await view();
  for (const [w, h] of [[360, Infinity], [844, 374], [1280, 720], [320, 568]]) {
    const p = fitPitch(w, h);
    assert.ok(Math.abs(p.width / p.height - 105 / 68) < 1e-9 && p.width <= w + 1e-9 && p.height <= h + 1e-9);
  }
  assert.ok(Math.abs(discSize(6) - 14.4) < 1e-9);
  assert.ok(seen.box > 5000 && seen.close < seen.box * 0.002, `${seen.close} of ${seen.box}`);
});

test('(b) the goalkeeper comes out only when nobody else can stop the attacker', () => {
  let out = 0, far = 0, looks = 0;
  for (let i = 0; i < 40; i++) {
    const m = createMatch(setup(i));
    while (m.step()) {
      const s = m.snapshot();
      if (s.dead || !/HALF$/.test(s.phase)) continue;
      for (const side of ['home', 'away']) {
        const gx = side === 'home' ? 0 : 105, keeper = s.players.filter((p) => p.side === side).reduce((a, p) => (Math.abs(p.x - gx) < Math.abs(a.x - gx) ? p : a));
        const ball = Math.abs(s.ball.x - gx), off = Math.abs(keeper.x - gx);
        if (ball > 60) { looks += 1; if (off > 6.5) far += 1; }
      }
    }
    const r = m.result();
    out += r.dataHub.losses.filter((l) => l.reason === 'KEEPER').length;
  }
  assert.ok(out > 10, `he does come out: ${out}`);
  assert.ok(far < looks * 0.1, `and stays at home when the ball is far away: ${far} of ${looks}`);
});

test('(c) everyone stands still from the first moment of a check', () => {
  assert.ok(seen.checks > 50);
  assert.strictEqual(seen.moved, 0);
});

test('(d) every kick-off is legal, and the teams change ends after half time', async () => {
  const { endsSwapped, turn } = await view();
  assert.ok(seen.kickoffs > 80);
  assert.strictEqual(seen.illegal, 0);
  const at = (...types) => types.map((type, seq) => ({ seq, type }));
  assert.deepStrictEqual([at('FIRST_HALF'), at('FIRST_HALF', 'HALF_TIME'), at('FIRST_HALF', 'HALF_TIME', 'SECOND_HALF', 'GOAL'), at('SECOND_HALF', 'ET_FIRST'), at('ET_FIRST', 'ET_SECOND'), at('ET_SECOND', 'PENALTIES')].map(endsSwapped), [false, false, true, false, true, false]);
  assert.deepStrictEqual(turn({ id: 1, x: 5, y: 8 }, true), { id: 1, x: 100, y: 60 });
});

test('(e) legs get heavy: below 65% by minute 80, and a substitute takes the same place', () => {
  const energy = [];
  for (let i = 0; i < 12; i++) {
    const m = createMatch(setup(i));
    while (m.step()) if (m.situation('home').minute >= 80) break;
    energy.push(...m.situation('home').pitch.filter((p) => ['CM', 'DM'].includes(p.place)).map((p) => p.energy));
  }
  const mean = energy.reduce((a, b) => a + b, 0) / energy.length;
  assert.ok(mean < 65 && mean > 35, String(mean));
  const s = setup(3), m = createMatch(s);
  for (let t = 0; t < 1500; t++) m.step();
  const off = m.shape('home').places.find((p) => p.position === 'CM' || p.position === 'DM'), on = s.home.bench.find((p) => p.position !== 'GK'), before = m.situation('home').subsLeft;
  m.submit('home', { type: 'SUB', out: off.id, in: on.id }); m.step(); m.step();
  const now = m.shape('home').places.find((p) => p.id === on.id);
  assert.deepStrictEqual([now.x, now.y, now.position, now.roleIp], [off.x, off.y, off.position, off.roleIp]);
  assert.strictEqual(m.situation('home').subsLeft, before - 1);
});

test('ten men leave no hole: a midfielder drops in for a defender who is sent off', () => {
  let found = 0;
  for (let i = 0; i < 400 && found < 2; i++) {
    const r = createMatch(setup(i)).run(), cover = r.events.find((e) => e.type === 'COVER');
    if (!cover) continue;
    found += 1;
    assert.ok(['CB', 'FB'].includes(cover.detail.place));
    assert.ok(r.events.some((e) => e.playerId === cover.detail.out && ['RED_CARD', 'OFF_HURT'].includes(e.type)));
  }
  assert.ok(found > 0);
});

test('three opponents can be watched, no more, and it all replays', () => {
  const s = setup(7), m = createMatch(s);
  for (let t = 0; t < 400; t++) m.step();
  const foes = m.shape('away').places.filter((p) => p.position !== 'GK').slice(0, 4).map((p) => p.id);
  for (const id of foes) m.submit('home', { type: 'MARK', player: id, value: 'TIGHT_MARKING' });
  m.submit('home', { type: 'MARK', player: foes[0], value: 'TACKLE_HARDER' });
  assert.throws(() => m.submit('home', { type: 'MARK', player: foes[0], value: 'KICK_HIM' }));
  m.step();
  assert.deepStrictEqual(Object.keys(m.shape('home').marks).sort(), foes.slice(0, 3).sort());
  assert.deepStrictEqual(m.shape('home').marks[foes[0]], ['TIGHT_MARKING', 'TACKLE_HARDER']);
  assert.ok(m.eventsFrom(0).some((e) => e.type === 'INPUT_REJECTED' && e.detail.reason === 'TOO_MANY_MARKS'));
  const r = m.run();
  assert.deepStrictEqual(replay(s, r.inputs), r);
});

test('expected goals follow his table, and add up to about what is scored', () => {
  let xg = 0, goals = 0;
  for (let i = 0; i < 120; i++) {
    const r = createMatch(setup(i)).run();
    goals += r.score.home + r.score.away;
    for (const x of r.dataHub.shots) {
      xg += x.quality;
      if (x.kind === 'PENALTY') assert.strictEqual(x.quality, 0.79);
      else if (Math.hypot(105 - x.x, 34 - x.y) > 25.1) assert.ok(x.quality >= 0.01 && x.quality <= 0.05, String(x.quality));
    }
  }
  assert.ok(Math.abs(xg - goals) < goals * 0.3, `${xg} ${goals}`);
});

test('quiet play can run fast: the match is far shorter, and nothing big happens in it', () => {
  let quiet = 0, all = 0;
  for (let i = 0; i < 20; i++) {
    const m = createMatch(setup(i));
    let until = 0, tick = 0, known = 0;
    for (;;) {
      const calm = tick >= until;
      if (!m.step()) break;
      tick += 1; all += 1;
      const fresh = m.eventsFrom(known); known += fresh.length;
      if (calm) { quiet += 1; for (const e of fresh) assert.ok(!['GOAL', 'PENALTY_AWARDED'].includes(e.type) || m.highlight(), e.type); }
      if (m.highlight()) until = tick + 60;
    }
  }
  assert.ok(quiet > all * 0.35 && quiet < all * 0.75, `${quiet / all}`);
});

test('the screen helpers: momentum, timeline, numbers, mindset and colours', async () => {
  const v = await view();
  const r = createMatch(setup(2)).run();
  const share = v.momentumNow(r.dataHub, 60);
  assert.ok(share >= 0 && share <= 100);
  assert.strictEqual(v.momentumNow({ momentum: [{ minute: 0, home: 9, away: 0 }] }, 30), 50);
  assert.strictEqual(v.momentumNow({ momentum: [{ minute: 25, home: 3, away: 1 }] }, 29), 75);
  assert.ok(v.timelineMarks(r.events, 90).every((m) => m.at >= 0 && m.at <= 100));
  assert.deepStrictEqual(v.timelineMarks([{ seq: 1, tick: 5, type: 'GOAL', minute: 3 }, { seq: 2, tick: 5, type: 'GOAL_DISALLOWED', minute: 3 }], 10), []);
  assert.deepStrictEqual(v.liveNumbers(r.dataHub).map(([name]) => name), ['Possession', 'Shots (on target)', 'Big chances', 'Expected goals', 'Corners', 'Team rating']);
  assert.strictEqual(v.mindsetOf('OVERLOAD', 'VERY_ATTACKING'), 'OVERLOAD');
  assert.strictEqual(v.mindsetOf('DEFENSIVE', 'ATTACKING'), null);
  for (const [, , strategy, mentality] of v.MINDSETS) assert.ok(config.match.tuning.strategies[strategy] && config.match.tuning.mentalities[mentality]);
  assert.deepStrictEqual([80, 60, 40].map(v.energyColor), ['#4ADE80', '#FACC15', '#F87171']);
  assert.deepStrictEqual([0, 2, 20].map(v.ballScale), [1, 1.16, 1.35]);
});
