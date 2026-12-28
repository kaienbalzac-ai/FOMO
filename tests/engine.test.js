'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { createMatch, replay, pickLineup, moraleModifier, applyResult, dailyDrift, physics } = require('../engine');
const { config } = require('../shared/rules');
const { setup, team } = require('../scripts/fixtures');

const HZ = config.match.tickHz;
const runUntil = (m, tick) => { while (m.snapshot().tick < tick) m.step(); };

test('engine uses no unseeded randomness or wall clock', () => {
  const dir = path.join(__dirname, '../engine');
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.js')))
    assert.doesNotMatch(fs.readFileSync(path.join(dir, f), 'utf8'), /Math\.random|Date\.now|new Date|randomInt|randomBytes/, f);
});

test('same setup gives the same match; a different seed does not', () => {
  const s = setup(1);
  assert.deepStrictEqual(createMatch(s).run(), createMatch(s).run());
  assert.notDeepStrictEqual(createMatch(s).run().events, createMatch({ ...s, seed: 'other' }).run().events);
});

test('a live match with tactic inputs replays exactly from its log', () => {
  const s = setup(2);
  const m = createMatch(s);
  runUntil(m, 600);
  m.submit('home', { type: 'STRATEGY', value: 'OVERLOAD' });
  runUntil(m, 1500);
  m.submit('away', { type: 'TWEAK', value: 'DISRUPT' });
  m.submit('home', { type: 'SUB', out: s.home.starters[9].id, in: s.home.bench[5].id });
  const live = m.run();
  assert.deepStrictEqual(live.inputs.map((i) => i.tick), [600, 1500, 1500]);
  assert.deepStrictEqual(replay(s, live.inputs), live);
  assert.ok(live.events.some((e) => e.type === 'SUBSTITUTION'));
  assert.notDeepStrictEqual(replay(s, []).events, live.events);
});

test('input rules: bad commands rejected, 5 subs max, tweak cooldown', () => {
  const s = setup(3);
  const m = createMatch(s);
  assert.throws(() => m.submit('home', { type: 'PAUSE' }));
  assert.throws(() => m.submit('home', { type: 'STRATEGY', value: 'toString' }));
  runUntil(m, 500);
  for (let i = 0; i < 6; i++) m.submit('home', { type: 'SUB', out: s.home.starters[i + 1].id, in: s.home.bench[i + 1].id });
  m.submit('home', { type: 'TWEAK', value: 'ALL_OUT' });
  m.submit('home', { type: 'TWEAK', value: 'ALL_OUT' });
  const r = m.run();
  const count = (type) => r.events.filter((e) => e.type === type).length;
  assert.strictEqual(count('SUBSTITUTION'), 5);
  assert.deepStrictEqual(r.events.filter((e) => e.type === 'INPUT_REJECTED').map((e) => e.detail.reason), ['NO_SUBS_LEFT', 'COOLDOWN']);
});

test('length stays within 300-346s and VAR never exceeds 2', () => {
  const [min, max] = config.match.lengthSeconds;
  const saved = structuredClone(config.var.triggers);
  try {
    for (const forced of [false, true]) {
      if (forced) for (const t of Object.values(config.var.triggers)) t.review = 1;
      for (let i = 0; i < 40; i++) {
        const r = createMatch(setup(100 + i)).run();
        assert.ok(r.ticks >= min * HZ && r.ticks <= max * HZ, `ticks ${r.ticks}`);
        assert.ok(r.reviews <= 2);
        assert.strictEqual(r.events.filter((e) => e.type === 'VAR_CHECK').length, r.reviews);
        const goals = (side) => r.events.filter((e) => e.side === side && e.type === 'GOAL').length
          - r.events.filter((e) => e.side === side && e.type === 'GOAL_DISALLOWED').length;
        assert.deepStrictEqual(r.score, { home: goals('home'), away: goals('away') });
      }
    }
  } finally { Object.assign(config.var.triggers, saved); }
});

test('physics: curl, Trivela and knuckleball', () => {
  const kick = (spinRpm) => physics.launch({ from: { x: 75, y: 34 }, velocity: { x: 24, y: 0, z: 5 }, spinRpm });
  const lateral = (spin) => physics.crossing(kick(spin), 105).y - 34;
  assert.ok(lateral(500) > 1);
  assert.ok(Math.abs(lateral(500) + lateral(-500)) < 1e-9, 'Trivela mirrors the curl');
  const b = kick(5), sideways = [];
  for (let i = 0; i < 24; i++) { physics.stepBall(b); sideways.push(b.vy); }
  assert.ok(Math.max(...sideways) > 0.2 && sideways.some((v, i) => i && v < sideways[i - 1]), 'wobbles both ways');
  const from = { x: 80, y: 20, z: 0 }, target = { x: 105, y: 37, z: 2 };
  const opts = { from, target, speed: 24, spinRpm: -450, km: 0.002, wobble: 0, phase: 0 };
  const hit = physics.crossing(physics.launch({ ...opts, velocity: physics.aimAt(opts) }), 105);
  assert.ok(Math.abs(hit.y - 37) < 0.3 && Math.abs(hit.z - 2) < 0.3, JSON.stringify(hit));
});

test('morale: modifier range, changes and daily pull', () => {
  assert.deepStrictEqual([moraleModifier(0), moraleModifier(50), moraleModifier(100)], [0.95, 1, 1.05]);
  assert.strictEqual(applyResult(50, 'win', { northLevel: 5 }), 56.6);
  assert.strictEqual(applyResult(50, 'loss', { lossMoraleReductionPct: 40 }), 46.4);
  assert.strictEqual(dailyDrift(100), 90);
});

test('stronger and happier squads win more', () => {
  const margin = (home) => Array.from({ length: 40 }, (_, i) => createMatch(setup(300 + i, { home })).run().score)
    .reduce((a, s) => a + s.home - s.away, 0);
  const even = margin({});
  assert.ok(margin({ boost: 10 }) > even + 20);
  assert.ok(margin({ morale: 100 }) > even);
});

test('scoring stays in a football-like range', () => {
  let goals = 0;
  for (let i = 0; i < 150; i++) { const { score } = createMatch(setup(500 + i)).run(); goals += score.home + score.away; }
  assert.ok(goals / 150 > 1.8 && goals / 150 < 3.5, String(goals / 150));
});

test('approved shot-rate tuning averages 2.6 goals over 1,000 matches', () => {
  let goals = 0, shots = 0;
  for (let i = 0; i < 1000; i++) {
    const result = createMatch(setup(500 + i)).run();
    goals += result.score.home + result.score.away;
    shots += result.stats.home.shots + result.stats.away.shots;
  }
  const averageGoals = goals / 1000, averageShots = shots / 1000;
  console.log(`1,000-match average: ${averageGoals.toFixed(3)} goals, ${averageShots.toFixed(3)} shots`);
  assert.ok(averageGoals >= 2.55 && averageGoals <= 2.65, `average goals ${averageGoals}`);
});

test('bot lineup picks the best eligible players and a keeper', () => {
  const a = team('x'), b = team('y', { boost: 15 });
  const all = [...a.starters, ...a.bench, ...b.starters, ...b.bench];
  const l = pickLineup(all);
  assert.strictEqual(l.starters[0].position, 'GK');
  assert.ok(l.starters.every((p) => p.id.startsWith('y')));
  const hurt = pickLineup(all.map((p) => (p.id === l.starters[9].id ? { ...p, unavailable: true } : p)));
  assert.ok(![...hurt.starters, ...hurt.bench].some((p) => p.id === l.starters[9].id));
});

test('client snapshot exposes no attributes or seed', () => {
  const m = createMatch(setup(4));
  runUntil(m, 800);
  assert.doesNotMatch(JSON.stringify(m.snapshot()), /attributes|attrs|dirtiness|consistency|seed/);
});

test('knockout matches always have a winner; league draws stay draws', () => {
  let extra = 0, shootouts = 0;
  for (let i = 0; i < 150; i++) {
    const r = createMatch(setup(900 + i, { knockout: true, competition: 'LOC_CUP' })).run();
    assert.ok(r.winner, `match ${i} has no winner`);
    const types = new Set(r.events.map((e) => e.type));
    if (types.has('ET_BREAK')) extra++;
    else assert.ok(r.score.home !== r.score.away);
    if (r.penalties) {
      shootouts++;
      assert.strictEqual(r.score.home, r.score.away);
      assert.notStrictEqual(r.penalties.home, r.penalties.away);
      assert.strictEqual(r.winner, r.penalties.home > r.penalties.away ? 'home' : 'away');
      const kicks = r.events.filter((e) => e.type.startsWith('SHOOTOUT_'));
      const taken = (s) => kicks.filter((k) => k.side === s).length;
      assert.ok(Math.abs(taken('home') - taken('away')) <= 1);
    }
  }
  assert.ok(extra > 10 && shootouts > 5, `${extra} ${shootouts}`);
  const draw = Array.from({ length: 30 }, (_, i) => createMatch(setup(i)).run()).find((r) => r.score.home === r.score.away);
  assert.deepStrictEqual([draw.winner, draw.penalties], [null, null]);
});

test('a knockout match that goes to penalties replays exactly', () => {
  for (let i = 0; i < 100; i++) {
    const s = setup(2000 + i, { knockout: true });
    const r = createMatch(s).run();
    if (r.penalties) return assert.deepStrictEqual(replay(s, r.inputs), r);
  }
  return assert.fail('no shootout found');
});
