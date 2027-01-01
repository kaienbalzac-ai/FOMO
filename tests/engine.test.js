'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { createMatch, replay, pickLineup, moraleModifier, applyResult, dailyDrift, physics } = require('../engine');
const { config } = require('../shared/rules');
const {
  definitions: tactics, familiarity, styleFit, defaultInstructions, assessTactics,
  defaultRole, defaultRoles, roleSuitability, autoPickDualLineup, instructionLockReason,
  resolvePlayerTactics, tacticalStaffContext,
  normalizeOppositionInstructions, defaultSetPiecePlan, normalizeSetPiecePlan,
} = require('../shared/tactics');
const { pickDualLineup } = require('../engine/lineup');
const { setup, team } = require('../scripts/fixtures');
const { traitsForPlayer } = require('../shared/playerTraits');
const { evaluateTacticalFit } = require('../shared/tacticalFit');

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

test('MOVE puts one man in any place, swaps with whoever is there, and keeps two at the back', () => {
  const { cellsOf } = require('../shared/tactics');
  const s = setup(4), m = createMatch(s), cells = () => cellsOf(m.shape('home').places), at = (cell) => [...cells()].find(([, c]) => c === cell)?.[0];
  assert.strictEqual(cells().size, 10);
  const last = () => m.eventsFrom(0).at(-1), move = (player, value) => { m.submit('home', { type: 'MOVE', player, value }); m.settle(); return last(); };
  const holder = at('DMC');
  for (const [cell, position] of [['AMC', 'AM'], ['MC', 'CM'], ['DMC', 'DM']]) {
    assert.strictEqual(move(holder, cell).type, 'MOVE');
    assert.deepStrictEqual([at(cell), m.shape('home').places.find((p) => p.id === holder).position], [holder, position]);
  }
  const striker = at('STC');
  assert.strictEqual(move(holder, 'STC').detail.with, striker);
  assert.deepStrictEqual([at('STC'), at('DMC')], [holder, striker]);
  assert.match(m.shape('home').formation, /^GRID:/);
  assert.strictEqual(move(at('DL'), 'ML').type, 'MOVE');
  assert.strictEqual(move(at('DR'), 'MR').type, 'MOVE');
  assert.strictEqual(move(at('DCL'), 'DMCL').detail.reason, 'DEFENDERS_NEEDED');
  assert.throws(() => m.submit('home', { type: 'MOVE', player: holder, value: 'GK' }));
  const live = m.run();
  assert.deepStrictEqual(replay(s, live.inputs), live);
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

test('a plan chosen in open play waits for the next stoppage, and only the last one of its kind counts', () => {
  const s = setup(4242);
  const m = createMatch(s);
  const stops = new Set(['FOUL', 'MISS', 'SAVE', 'GOAL', 'WALL_BLOCK', 'HALF_TIME', 'SECOND_HALF', 'CORNER_AWARDED', 'GOAL_DISALLOWED', 'PENALTY_OVERTURNED', 'VAR_CHECK', 'OFFSIDE', 'THROW_IN', 'DIVE', 'GOAL_KICK']);
  let sent = 0;
  for (let tick = 700; tick < 5000; tick += 430) {
    runUntil(m, tick);
    m.submit('home', { type: 'FORMATION', value: '5-4-1' });
    m.submit('home', { type: 'FORMATION', value: sent++ % 2 ? '4-4-2' : '3-5-2' });
    m.submit('away', { type: 'MENTALITY', value: 'ATTACKING' });
  }
  const r = m.run();
  const waiting = r.events.filter((e) => e.type === 'PLAN_WAITING' && e.side === 'home');
  assert.ok(waiting.length >= 6, `only ${waiting.length} waited`);
  for (const w of waiting) {
    const start = r.events.find((e) => e.type === 'FORMATION' && e.side === 'home' && e.seq > w.seq);
    if (!start) continue; // the match ended first
    assert.notStrictEqual(start.detail.value, '5-4-1'); // replaced before it could start
    assert.ok(r.events.some((e) => stops.has(e.type) && e.tick >= w.tick && e.tick <= start.tick), `no stoppage before ${start.tick}`);
  }
  assert.deepStrictEqual(replay(s, r.inputs), r);
  // How brave the team is changes at once, in open play too
  assert.ok(r.events.some((e) => e.type === 'MENTALITY' && e.side === 'away') && !r.events.some((e) => e.type === 'PLAN_WAITING' && e.side === 'away'));
  // Before kick-off nothing has to wait
  const early = createMatch(s);
  early.submit('home', { type: 'STRATEGY', value: 'ATTACKING' });
  early.step();
  assert.ok(early.eventsFrom(0).some((e) => e.type === 'STRATEGY') && !early.eventsFrom(0).some((e) => e.type === 'PLAN_WAITING'));
});

test('input rules: bad commands rejected, 5 subs max, tweak cooldown', () => {
  const s = setup(3);
  const m = createMatch(s);
  assert.throws(() => m.submit('home', { type: 'PAUSE' }));
  assert.throws(() => m.submit('home', { type: 'STRATEGY', value: 'toString' }));
  m.submit('home', { type: 'TWEAK', value: 'ALL_OUT' });
  m.submit('home', { type: 'TWEAK', value: 'ALL_OUT' });
  runUntil(m, 500); // before kick-off a change is free
  for (let i = 0; i < 6; i++) m.submit('home', { type: 'SUB', out: s.home.starters[i + 1].id, in: s.home.bench[i + 1].id });
  const r = m.run();
  const count = (type) => r.events.filter((e) => e.type === type).length;
  assert.strictEqual(r.events.filter((e) => e.type === 'SUBSTITUTION' && e.side === 'home').length, 5);
  assert.deepStrictEqual(r.events.filter((e) => e.type === 'INPUT_REJECTED').map((e) => e.detail.reason), ['COOLDOWN', 'NO_SUBS_LEFT']);
});

test('the playing time stays within 300-346s, stoppages come on top, and VAR never exceeds 2', () => {
  const [min, max] = config.match.lengthSeconds;
  const saved = structuredClone(config.var.triggers);
  try {
    for (const forced of [false, true]) {
      if (forced) for (const t of Object.values(config.var.triggers)) t.review = 1;
      for (let i = 0; i < 40; i++) {
        const r = createMatch(setup(100 + i)).run();
        assert.ok(r.ticks - r.waited >= min * HZ && r.ticks - r.waited <= max * HZ && r.ticks <= 620 * HZ, `ticks ${r.ticks}`);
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
  const margin = (home, n = 200) => Array.from({ length: n }, (_, i) => createMatch(setup(300 + i, { home })).run().score)
    .reduce((a, s) => a + s.home - s.away, 0);
  const even = margin({});
  assert.ok(margin({ boost: 10 }) > even + 100);
  assert.ok(margin({ morale: 100 }, 400) > margin({}, 400));
});

test('scoring stays in a football-like range', () => {
  let goals = 0;
  for (let i = 0; i < 150; i++) { const { score } = createMatch(setup(500 + i)).run(); goals += score.home + score.away; }
  assert.ok(goals / 150 > 1.8 && goals / 150 < 3.5, String(goals / 150));
});

test('match simulation averages about 2.6 goals over 1000 matches', () => {
  let goals = 0, shots = 0;
  for (let i = 0; i < 1000; i += 1) {
    const result = createMatch(setup(10000 + i)).run();
    goals += result.score.home + result.score.away;
    shots += result.stats.home.shots + result.stats.away.shots;
  }
  const averages = { matches: 1000, goals: goals / 1000, shots: shots / 1000 };
  assert.ok(averages.goals >= 2.4 && averages.goals <= 2.8, JSON.stringify(averages));
  assert.ok(averages.shots > 10 && averages.shots < 50, JSON.stringify(averages));
});

test('match data hub samples both phases, zones, passing links and losses', () => {
  const result = createMatch(setup(808)).run();
  const hub = result.dataHub;
  assert.strictEqual(hub.players.length, 40);
  assert.deepStrictEqual([hub.zoneColumns, hub.zoneRows], [5, 4]);
  assert.ok(hub.passing.some((edge) => edge.attempted > 0));
  assert.ok(hub.losses.length > 0 && hub.keyEvents.length > 0);
  assert.ok(hub.partnerships.some((partnership) => partnership.adjacentMinutes > 0));
  for (const player of hub.players) {
    for (const phase of [player.inPossession, player.outOfPossession]) {
      assert.strictEqual(phase.zones.reduce((sum, count) => sum + count, 0), phase.samples);
      if (phase.averagePosition) {
        assert.ok(phase.averagePosition.x >= 0 && phase.averagePosition.x <= 105);
        assert.ok(phase.averagePosition.y >= 0 && phase.averagePosition.y <= 68);
      }
    }
  }
});

test('player traits are deterministic and tactical-fit reports a five-star style rating', () => {
  assert.deepStrictEqual(traitsForPlayer('W', { dribbling: 75, technique: 76, movement: 72, decisions: 70 }),
    ['CUTS_INSIDE', 'BEATS_OFFSIDE_TRAP']);
  const player = {
    id: 'fit-player', position: 'W', ovr: 75,
    attributes: { pace: 80, dribbling: 80, technique: 76, crossing: 70, creativity: 68, passing: 65 },
    traits: ['CUTS_INSIDE'],
  };
  const activeTacticSlot = {
    styleId: 'TIKI_TAKA',
    inPossession: { formationId: '4-3-3', slots: [{ slotId: 'LW', playerId: player.id }] },
    playerTactics: { [player.id]: { ipRoleId: 'INSIDE_FORWARD' } },
  };
  const fit = evaluateTacticalFit(player, activeTacticSlot);
  const withoutTrait = evaluateTacticalFit({ ...player, traits: [] }, activeTacticSlot);
  assert.deepStrictEqual([fit.position, fit.familiarity], ['W', 'NATURAL']);
  assert.ok(fit.rating > withoutTrait.rating);
  assert.ok(fit.stars > 0 && fit.stars <= 5);
});

test('preferred-move traits alter positioning and match decisions', () => {
  const ordinary = setup(880);
  const changed = structuredClone(ordinary);
  const winger = changed.home.starters.find((player) => player.position === 'W');
  winger.traits = ['CUTS_INSIDE'];
  const normalData = createMatch(ordinary).run().dataHub.players.find((player) => player.playerId === winger.id);
  const traitData = createMatch(changed).run().dataHub.players.find((player) => player.playerId === winger.id);
  assert.notDeepStrictEqual(traitData.inPossession.averagePosition, normalData.inPossession.averagePosition);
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

test('tactic presets define complete 3-, 4- and 5-at-the-back shapes and style fit', () => {
  for (const [id, centreBacks] of [['3-5-2', 3], ['4-4-2-DIAMOND', 2], ['5-4-1', 3]]) {
    const preset = tactics.formations.find((item) => item.id === id);
    assert.strictEqual(preset.slots.length, 11);
    assert.strictEqual(preset.slots.filter((slot) => slot[1] === 'GK').length, 1);
    assert.strictEqual(preset.slots.filter((slot) => slot[1] === 'CB').length, centreBacks);
  }
  assert.deepStrictEqual([
    familiarity('CM', 'CM'),
    familiarity('DM', 'CM'),
    familiarity('ST', 'CB'),
  ].map((item) => [item.level, item.penaltyPercent]), [['NATURAL', 0], ['SECONDARY', 10], ['OUT_OF_POSITION', 25]]);
  const players = ['passing', 'technique', 'decisions', 'teamwork', 'creativity'].map((attribute, i) => ({
    id: String(i), position: 'CM', ovr: 70, attributes: { [attribute]: 90 },
  }));
  const fit = styleFit(players, 'TIKI_TAKA');
  assert.ok(fit.rating > 70);
  assert.ok(fit.reasons.some((reason) => reason.kind === 'STRENGTH'));
});

test('match setup positions and style modifiers are used by the simulation', () => {
  const s = setup(51);
  const player = s.home.starters[1];
  Object.assign(player, { x: 34, y: 12, familiarityPenaltyPct: 25 });
  const match = createMatch(s);
  const initial = match.snapshot().players.find((p) => p.id === player.id);
  assert.deepStrictEqual([initial.x, initial.y], [34, 12]);

  const baseline = setup(51), defensive = setup(51);
  defensive.away.tactics = { style: { modifiers: tactics.styles.find((item) => item.id === 'LOW_BLOCK').modifiers } };
  const neutral = createMatch(baseline), lowBlock = createMatch(defensive);
  while (neutral.snapshot().phase !== 'FIRST_HALF') neutral.step();
  while (lowBlock.snapshot().phase !== 'FIRST_HALF') lowBlock.step();
  for (let i = 0; i < 60; i++) { neutral.step(); lowBlock.step(); } // they keep their places until the kick-off
  assert.notDeepStrictEqual(lowBlock.snapshot().players, neutral.snapshot().players);
});

test('dual-phase shapes and defensive instructions affect play and remain replayable', () => {
  const base = setup(61);
  const defender = base.away.starters.find((player) => player.position === 'CB');
  defender.ip = { x: 20, y: 20, position: 'CB', familiarityPenaltyPct: 0 };
  defender.oop = { x: 28, y: 20, position: 'CB', familiarityPenaltyPct: 0 };
  const advanced = structuredClone(base);
  advanced.away.tactics = { instructions: defaultInstructions() };
  advanced.away.tactics.instructions.outOfPossession.defensiveLine = 'HIGH';
  advanced.away.tactics.instructions.outOfPossession.lineEngagement = 'ALL_OVER';
  const baseline = createMatch(base), instructed = createMatch(advanced);
  while (baseline.snapshot().phase !== 'FIRST_HALF') baseline.step();
  while (instructed.snapshot().phase !== 'FIRST_HALF') instructed.step();
  for (let i = 0; i < 60; i++) { baseline.step(); instructed.step(); } // they keep their places until the kick-off
  const awayDefender = (match) => match.snapshot().players.find((player) => player.id === defender.id);
  assert.notDeepStrictEqual(awayDefender(baseline), awayDefender(instructed));

  const live = createMatch(advanced).run();
  assert.deepStrictEqual(replay(advanced, live.inputs), live);
});

test('tactic complexity and effectiveness are computed from instructions and both phase roles', () => {
  const players = team('assessment').starters;
  const instructions = defaultInstructions();
  instructions.inPossession.finalThird = ['WHIPPED_CROSSES', 'THROUGH_BALLS'];
  instructions.outOfPossession.offsideTrap = true;
  const lineup = players.map((player) => ({ ...player, familiarityPenaltyPct: 0 }));
  const result = assessTactics(lineup, lineup, lineup.map((player) => ({
    ...player, familiarityPenaltyPct: 25,
  })), instructions);
  assert.deepStrictEqual([result.complexity.score, result.complexity.overloaded], [3, false]);
  assert.strictEqual(result.effectiveness.roleSuitability, 88);
  assert.ok(result.effectiveness.tacticalUnderstanding > 0);
  assert.ok(result.effectiveness.playerBuyIn > 0);
});

test('phase roles expose star suitability, PI locks, and staff preparation ratings', () => {
  const winger = { position: 'W', ovr: 70, attributes: { dribbling: 90, movement: 80, shooting: 70 } };
  const insideForward = roleSuitability(winger, 'W', 'INSIDE_FORWARD');
  assert.deepStrictEqual([insideForward.rating, insideForward.stars], [80, 4]);
  const instructions = defaultInstructions();
  assert.strictEqual(instructionLockReason('DRIBBLE_MORE', 'INSIDE_FORWARD', instructions), 'ENFORCED_BY_ROLE');
  assert.strictEqual(instructionLockReason('HOLD_UP_BALL', 'ADVANCED_FORWARD', {
    ...instructions,
    inPossession: { ...instructions.inPossession, passingStyle: 'LONG' },
  }), 'CONFLICTS_WITH_TEAM_INSTRUCTION');

  const context = tacticalStaffContext(100, [
    { role: 'TACTICAL_COACH', tier: 4 },
    { role: 'SCOUT', tier: 3 },
  ]);
  assert.deepStrictEqual(context, {
    managerReputation: { level: 100, rating: 50 },
    staffContributions: {
      firstTeamCoach: { tier: 4, rating: 80 },
      performanceAnalystScout: { tier: 3, rating: 60 },
    },
    nextMatchInfo: { rating: 60, preparationModifier: 1.018 },
  });
});

test('dual-phase auto pick keeps one available XI and role-fit pick maximizes role suitability', () => {
  const players = [...setup(8805).home.starters, ...setup(8805).home.bench];
  const makePhase = (formationId) => {
    const shape = tactics.formations.find((item) => item.id === formationId);
    return {
      formationId,
      slots: shape.slots.map(([slotId, , x, y]) => ({ slotId, x, y, playerId: '' })),
    };
  };
  const ip = makePhase('4-3-3'), oop = makePhase('4-2-3-1');
  const standard = autoPickDualLineup(players, ip, oop);
  const roleFit = autoPickDualLineup(players, ip, oop, {}, 'BEST_ROLE_FIT');
  assert.ok(standard && roleFit);
  for (const lineup of [standard, roleFit]) {
    const ipIds = lineup.inPossession.slots.map((slot) => slot.playerId);
    const oopIds = lineup.outOfPossession.slots.map((slot) => slot.playerId);
    assert.strictEqual(new Set(ipIds).size, 11);
    assert.deepStrictEqual([...ipIds].sort(), [...oopIds].sort());
    assert.ok(ipIds.every((id) => players.find((player) => player.id === id)?.available !== false));
    assert.strictEqual(lineup.inPossession.slots.filter((slot) => (
      players.find((player) => player.id === slot.playerId)?.position === 'GK'
    )).length, 1);
  }
  const roleScore = (lineup) => {
    const playersById = new Map(players.map((player) => [player.id, player]));
    return ['inPossession', 'outOfPossession'].reduce((total, phase) => {
      const phaseName = phase === 'inPossession' ? 'IP' : 'OOP';
      const shape = tactics.formations.find((item) => item.id === lineup[phase].formationId);
      const positions = new Map(shape.slots.map(([slotId, position]) => [slotId, position]));
      return total + lineup[phase].slots.reduce((sum, slot) => (
        sum + roleSuitability(
          playersById.get(slot.playerId),
          positions.get(slot.slotId),
          defaultRoles[phaseName][positions.get(slot.slotId)],
        ).rating
      ), 0);
    }, 0);
  };
  assert.ok(roleScore(roleFit) >= roleScore(standard));
});

test('opposition orders add complexity and set-piece archetype plans validate', () => {
  const players = team('opposition').starters.map((player) => ({ ...player, familiarityPenaltyPct: 0 }));
  const instruction = { targetPosition: 'ST', instructionId: 'TACKLE_HARDER' };
  const assessment = assessTactics(players, players, players, defaultInstructions(), {
    oppositionInstructions: [instruction],
  });
  assert.strictEqual(assessment.complexity.score, 1);
  assert.deepStrictEqual(normalizeOppositionInstructions([instruction]), [instruction]);
  assert.throws(() => normalizeOppositionInstructions([instruction, instruction]), /duplicate opposition/);

  const defaults = defaultSetPiecePlan();
  assert.strictEqual(normalizeSetPiecePlan(defaults).cornerTaker, 'CREATOR');
  assert.throws(() => normalizeSetPiecePlan({ ...defaults, attackingCorner: ['AERIAL_THREAT', 'AERIAL_THREAT'] }), /set-piece roles/);
});

test('set-piece instructions validate, change corners, use the chosen taker, and stay replayable', () => {
  const neutral = normalizeSetPiecePlan({});
  assert.deepStrictEqual(normalizeSetPiecePlan(neutral), neutral);
  assert.throws(() => normalizeSetPiecePlan({ corner: { aim: 'MOON' } }), /set-piece instruction/);
  assert.throws(() => normalizeSetPiecePlan({ takers: { corner: 'someone' } }), /set-piece taker/);

  // A plan without the new settings plays exactly like the neutral one, so older saved matches still replay
  const { corner, cornerDefence, takers, ...older } = neutral;
  const play = (seed, home, away) => {
    const s = setup(seed);
    const taker = s.home.starters.find((p) => p.position === 'CB');
    s.home.tactics = { ...s.home.tactics, setPiecePlan: home(taker.id) };
    s.away.tactics = { ...s.away.tactics, setPiecePlan: away };
    const result = createMatch(s).run();
    assert.deepStrictEqual(replay(s, result.inputs), result);
    return { result, taker };
  };
  assert.deepStrictEqual(play(8803, () => older, older).result, play(8803, () => neutral, neutral).result);

  let taken = 0;
  for (let seed = 8810; seed < 8840; seed++) {
    const { result, taker } = play(seed, (id) => ({ ...neutral, takers: { ...takers, corner: id }, corner: { aim: 'FAR_POST', delivery: 'OUTSWINGER', commitment: 'STAY_HIGH' } }),
      { ...neutral, cornerDefence: { marking: 'PLAYER', posts: 'BOTH', commitment: 'COUNTER' } });
    const sentOff = result.events.some((e) => e.type === 'RED_CARD' && e.playerId === taker.id);
    for (const e of result.events) if (e.type === 'CORNER_TAKEN' && e.side === 'home' && !sentOff) { taken += 1; assert.strictEqual(e.playerId, taker.id); }
  }
  assert.ok(taken > 0);
});

test('mentality dial and touchline shouts are validated, simulated and replayable', () => {
  const setupWithCommands = setup(8804);
  const match = createMatch(setupWithCommands);
  assert.throws(() => match.submit('home', { type: 'MENTALITY', value: 'TOO_ATTACKING' }), /invalid command/);
  match.submit('home', { type: 'MENTALITY', value: 'VERY_ATTACKING' });
  match.submit('away', { type: 'MENTALITY', value: 'VERY_DEFENSIVE' });
  match.submit('home', { type: 'TWEAK', value: 'SWAP_WINGS' });
  match.submit('away', { type: 'TWEAK', value: 'BOX_FAR_POST' });
  const result = match.run();
  assert.deepStrictEqual(result.events.filter((event) => event.type === 'MENTALITY').map((event) => event.detail.value), [
    'VERY_ATTACKING', 'VERY_DEFENSIVE',
  ]);
  assert.deepStrictEqual(result.events.filter((event) => event.type === 'TWEAK').map((event) => event.detail.value), [
    'SWAP_WINGS', 'BOX_FAR_POST',
  ]);
  assert.deepStrictEqual(replay(setupWithCommands, result.inputs), result);
});

test('opposition marking changes defensive movement and corner roles survive a substitution', () => {
  const base = setup(8712);
  const marked = structuredClone(base);
  marked.home.tactics = {
    oppositionInstructions: [{ targetPosition: 'W', instructionId: 'TIGHT_MARKING' }],
  };
  const defender = base.home.starters.find((player) => player.position === 'CB');
  const baselineMatch = createMatch(base), markedMatch = createMatch(marked);
  for (const match of [baselineMatch, markedMatch]) while (match.snapshot().phase !== 'FIRST_HALF') match.step();
  for (let i = 0; i < 600; i++) {
    baselineMatch.step();
    markedMatch.step();
  }
  const baselineDefender = baselineMatch.snapshot().players.find((player) => player.id === defender.id);
  const markedDefender = markedMatch.snapshot().players.find((player) => player.id === defender.id);
  assert.ok(Math.hypot(baselineDefender.x - markedDefender.x, baselineDefender.y - markedDefender.y) > 1);

  let cornerSetup, result, corner;
  for (let seed = 8803; seed < 8823 && !corner; seed++) { // not every match has one
    cornerSetup = setup(seed);
    const outgoing = cornerSetup.home.starters.find((player) => player.position === 'ST');
    const incoming = cornerSetup.home.bench.find((player) => player.position !== 'GK');
    const cornerMatch = createMatch(cornerSetup);
    cornerMatch.submit('home', { type: 'SUB', out: outgoing.id, in: incoming.id });
    result = cornerMatch.run();
    corner = result.events.find((event) => event.type === 'CORNER_TAKEN');
  }
  assert.ok(corner);
  assert.strictEqual(corner.detail.targetArchetype, 'AERIAL_THREAT');
  assert.ok(corner.detail.assignedAttackers >= 4);
  assert.ok(corner.detail.assignedDefenders >= 4);
  assert.deepStrictEqual(replay(cornerSetup, result.inputs), result);
});

test('saved player roles and PIs resolve by player across both shapes and add complexity', () => {
  const squad = team('roles');
  const lineup = pickDualLineup(
    [...squad.starters, ...squad.bench],
    { formationId: '4-3-3' },
    { formationId: '4-4-2' },
  );
  const winger = lineup.starters.find((player) => player.position === 'W');
  const instructions = defaultInstructions();
  const assigned = resolvePlayerTactics(lineup, {
    [winger.id]: { ipRoleId: 'INSIDE_FORWARD', instructions: [] },
  }, instructions);
  const resolved = assigned.find((player) => player.playerId === winger.id);
  assert.strictEqual(resolved.ipRoleId, 'INSIDE_FORWARD');
  assert.strictEqual(resolved.oopRoleId, defaultRole('OOP', winger.oop.position));
  assert.ok(resolved.ipSuitability.stars >= 0 && resolved.ipSuitability.stars <= 5);
  assert.strictEqual(winger.ip.roleId, 'INSIDE_FORWARD');

  const low = lineup.starters.map((player) => ({
    ...player,
    attributes: { ...player.attributes, decisions: 20, teamwork: 20 },
    morale: 20,
    ip: { ...player.ip, roleSuitability: { rating: 30 } },
    oop: { ...player.oop, roleSuitability: { rating: 30 } },
  }));
  const overloaded = assessTactics(
    low, low, low, instructions,
    {
      playerTactics: low.map((player) => ({ instructions: ['STAY_WIDER', 'DRIBBLE_MORE'] })),
      staffContributions: { firstTeamCoach: { rating: 20 }, performanceAnalystScout: { rating: 20 } },
      managerReputation: { rating: 10 },
      philosophyAlignment: 20,
    },
  );
  assert.strictEqual(overloaded.complexity.score, 22);
  assert.ok(overloaded.complexity.executionErrorProbability > 0);
  assert.strictEqual(overloaded.pillars.nextMatchInfo, 20);
});

test('inside-forward, tracking-winger, and Stay Wider behaviors change player movement', () => {
  const run = (seed, side, playerId, rolePhase, roleId, instruction, ticks) => {
    const baseline = setup(seed);
    const adjusted = structuredClone(baseline);
    for (const candidate of [baseline, adjusted]) {
      const player = candidate[side].starters.find((item) => item.id === playerId);
      player.traits = [];
      player.ip = { x: player.x, y: player.y, position: player.slotPosition, familiarityPenaltyPct: 0 };
      player.oop = { x: player.x, y: player.y, position: player.slotPosition, familiarityPenaltyPct: 0 };
    }
    const player = adjusted[side].starters.find((item) => item.id === playerId);
    if (rolePhase) player[rolePhase].roleId = roleId;
    if (instruction) player.individualInstructions = [instruction];
    const matches = [createMatch(baseline), createMatch(adjusted)];
    for (const match of matches) while (match.snapshot().phase !== 'FIRST_HALF') match.step();
    for (let i = 0; i < ticks + 30; i++) for (const match of matches) match.step();
    return matches.map((match) => match.snapshot().players.find((item) => item.id === playerId));
  };

  const insideBase = setup(8801);
  const insideWinger = insideBase.home.starters.find((player) => player.position === 'W');
  const [wide, inside] = run(8801, 'home', insideWinger.id, 'ip', 'INSIDE_FORWARD', null, 30);
  assert.ok(Math.abs(inside.y - 34) < Math.abs(wide.y - 34));

  // He tracks back only when the other side has the ball, so take a match that they kick off
  const homeStarts = (n) => { const { side, detail } = createMatch(setup(n)).run().events.find((e) => e.type === 'COIN_TOSS'); return (side === 'home') === (detail.choice === 'BALL'); };
  let n = 8802;
  while (!homeStarts(n)) n += 10;
  const trackingBase = setup(n);
  const trackingWinger = trackingBase.away.starters.find((player) => player.position === 'W');
  const [higher, tracking] = run(n, 'away', trackingWinger.id, 'oop', 'TRACKING_WINGER', null, 30);
  assert.ok(105 - tracking.x < 105 - higher.x);

  const instructionBase = setup(8803);
  const instructedWinger = instructionBase.home.starters.find((player) => player.position === 'W');
  assert.ok([800, 1100, 1500, 2000].some((ticks) => { const [normal, wideMan] = run(8803, 'home', instructedWinger.id, null, null, 'STAY_WIDER', ticks); return wideMan.y !== normal.y; }));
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

test('player orders are validated, limited to three, logged and replayable; ratings and assists add up', () => {
  const s = setup(8850);
  const match = createMatch(s);
  const outfield = s.home.starters.filter((p) => p.position !== 'GK');
  assert.throws(() => match.submit('home', { type: 'PLAYER_ORDER', player: outfield[0].id, value: 'FLY' }), /invalid command/);
  for (const p of outfield.slice(0, 4)) match.submit('home', { type: 'PLAYER_ORDER', player: p.id, value: 'PRESS_HARD' });
  match.submit('home', { type: 'PLAYER_ORDER', player: s.away.starters[3].id, value: 'PRESS_HARD' });
  const result = match.run();
  assert.strictEqual(result.events.filter((e) => e.type === 'PLAYER_ORDER').length, 3);
  assert.deepStrictEqual(result.events.filter((e) => e.type === 'INPUT_REJECTED').map((e) => e.detail.reason), ['TOO_MANY_ORDERS', 'PLAYER_NOT_AVAILABLE']);
  assert.deepStrictEqual(replay(s, result.inputs), result);
  for (let seed = 8851; seed < 8861; seed++) {
    const r = createMatch(setup(seed)).run(), hub = r.dataHub;
    const total = (key) => hub.players.reduce((n, p) => n + p[key], 0);
    assert.strictEqual(total('goals'), r.score.home + r.score.away);
    assert.strictEqual(hub.shots.filter((x) => x.result === 'GOAL').length, total('goals'));
    assert.strictEqual(hub.shots.length, hub.teamStats.home.shots + hub.teamStats.away.shots);
    assert.ok(total('assists') <= total('goals'));
    for (const p of hub.players) assert.ok(p.playedSamples === 0 || p.rating === null || (p.rating >= 3 && p.rating <= 10));
  }
});

test('shouts: reactions depend on the moment, wait their turn, and replay exactly', () => {
  const s = setup(8900);
  const match = createMatch(s);
  assert.throws(() => match.submit('home', { type: 'SHOUT', value: 'SING' }), /invalid command/);
  runUntil(match, 1500);
  match.submit('home', { type: 'SHOUT', value: 'ENCOURAGE' });
  match.submit('home', { type: 'SHOUT', value: 'PRAISE' });
  runUntil(match, 4500);
  match.submit('home', { type: 'SHOUT', value: 'CALM_DOWN' });
  const result = match.run();
  const heard = result.events.filter((e) => e.type === 'SHOUT');
  assert.deepStrictEqual(heard.map((e) => e.detail.value), ['ENCOURAGE', 'CALM_DOWN']);
  for (const e of heard) assert.ok(e.detail.up + e.detail.down + e.detail.same >= 7);
  assert.strictEqual(result.events.filter((e) => e.type === 'INPUT_REJECTED').length, 1);
  assert.ok(result.dataHub.players.every((p) => p.focus === null || (p.focus >= -100 && p.focus <= 100)));
  assert.deepStrictEqual(replay(s, result.inputs), result);
});

test('player instructions: opposites are refused, and each one changes what the player does', () => {
  const { instructionsClash, playerInstructions } = require('../shared/tactics');
  assert.strictEqual(instructionsClash(['GET_FORWARD', 'HOLD_POSITION']), true);
  assert.strictEqual(instructionsClash(['GET_FORWARD', 'SHOOT_MORE']), false);
  for (const item of playerInstructions) for (const other of item.excludes ?? []) assert.ok(playerInstructions.find((x) => x.id === other).excludes.includes(item.id), item.id);
  const total = (ids, read) => {
    let sum = 0;
    for (let seed = 8910; seed < 8950; seed++) {
      const s = setup(seed);
      for (const p of s.home.starters) if (p.position !== 'GK') p.individualInstructions = ids;
      sum += read(createMatch(s).run());
    }
    return sum;
  };
  const fouls = (r) => r.stats.home.fouls;
  assert.ok(total(['EASE_OFF_TACKLES'], fouls) < total([], fouls) && total([], fouls) < total(['TACKLE_HARDER'], fouls));
  const depth = (r) => r.dataHub.players.filter((p) => p.side === 'home' && p.inPossession.averagePosition).reduce((n, p) => n + p.inPossession.averagePosition.x, 0);
  assert.ok(total(['HOLD_POSITION'], depth) < total(['GET_FORWARD'], depth));
});

test('offside: given for real positions, never from a goal kick, and no offside goal stands', () => {
  const { createMatch: make } = require('../engine/match');
  const rules = config.match.tuning.offside, saved = { ...rules };
  let calls = 0, ruledOut = 0;
  for (let i = 0; i < 60; i++) {
    if (i === 40) Object.assign(rules, { missClose: 0.8, missNear: 0.8, missClear: 0.8 }); // a careless assistant referee: the VAR must find them
    const m = make(setup(500 + i)), away = { home: 'away', away: 'home' };
    let before = m.snapshot(), seen = 0;
    const kept = [];
    while (m.step()) {
      for (const e of m.eventsFrom(seen)) {
        seen += 1;
        if (e.type === 'OFFSIDE') {
          calls += 1;
          const up = (x) => (e.side === 'home' ? x : 105 - x);
          assert.ok(up(e.detail.line) >= 52.5 - 1e-9 && e.detail.metres > 0, 'only in their half');
          assert.ok(before.players.some((p) => p.id === e.playerId && p.side === e.side));
          assert.ok(before.players.some((p) => p.id === e.detail.defenderId && p.side === away[e.side]));
        }
        if (e.type === 'VAR_DECISION' && e.detail.kind === 'goal') {
          assert.equal(e.detail.overturned, ['OFFSIDE', 'HANDBALL', 'FOUL_BEFORE', 'BALL_OUT'].includes(e.detail.reason), e.detail.reason);
          if (e.detail.reason === 'OFFSIDE') { assert.ok(e.detail.metres > 0); ruledOut += 1; }
        }
        kept.push(e);
      }
      before = m.snapshot();
    }
    assert.equal(kept.filter((e) => e.type === 'GOAL_DISALLOWED').length, kept.filter((e) => e.type === 'VAR_DECISION' && e.detail.kind === 'goal' && e.detail.overturned).length);
  }
  Object.assign(rules, saved);
  assert.ok(calls > 40, `${calls} offsides`);
  assert.ok(ruledOut >= 1, 'the VAR finds one the flag missed');
});

test('VAR: what it may check, how each thing is settled, and what happens next', () => {
  const saved = structuredClone(config.var), reasons = new Set();
  const FACT = new Set(['OFFSIDE', 'ONSIDE', 'BALL_OUT', 'INSIDE_BOX', 'OUTSIDE_BOX', 'KEEPER_OFF_LINE', 'WRONG_PLAYER']);
  try {
    Object.assign(config.var.missed, { handball: 0.1, foulBefore: 0.1, ballOut: 0.1, boxFoul: 0.4, boxEdge: 1, boxEdgeMetres: 3, keeperOffLine: 0.9, wrongPlayer: 0.3 });
    for (let i = 0; i < 260; i++) {
      const { events } = createMatch(setup(3000 + i)).run();
      for (const e of events.filter((x) => x.type === 'VAR_DECISION')) {
        const { kind, reason, way, overturned, given } = e.detail, after = events.filter((x) => x.seq > e.seq && x.tick === e.tick).map((x) => x.type);
        reasons.add(reason);
        assert.equal(way, FACT.has(reason) ? 'FACT' : 'MONITOR', reason);
        assert.equal(events[e.seq - 1].detail.way, way);
        if (kind === 'goal') assert.equal(after.includes('GOAL_DISALLOWED'), overturned);
        if (kind === 'penalty') assert.equal(after.includes(given ? 'PENALTY_AWARDED' : 'PENALTY_OVERTURNED'), overturned, reason);
        if (kind === 'retake') assert.ok(after.includes('PENALTY_READY') && events[e.seq - 2].type === 'SAVE');
        if (kind === 'identity') { const card = events.find((x) => x.seq > e.seq && /_CARD$/.test(x.type)); assert.equal(card.playerId, e.detail.playerId); assert.notEqual(card.playerId, e.detail.wrongId); }
      }
      for (const e of events.filter((x) => /_CARD$/.test(x.type))) assert.ok(e.detail.reason, 'every card has a reason');
    }
  } finally { Object.assign(config.var, saved); }
  for (const r of ['HANDBALL', 'FOUL_BEFORE', 'BALL_OUT', 'INSIDE_BOX', 'OUTSIDE_BOX', 'FOUL_MISSED', 'KEEPER_OFF_LINE', 'WRONG_PLAYER']) assert.ok(reasons.has(r), `${r} never happened`);
});

test('orders in a match: role, own job and team settings change it, are checked, and replay', () => {
  const s = setup(77), m = createMatch(s), striker = s.home.starters.find((p) => p.position === 'ST').id, centre = s.home.starters.find((p) => p.position === 'CB').id;
  assert.throws(() => m.submit('home', { type: 'ROLE', player: striker, value: 'KING' }));
  assert.throws(() => m.submit('home', { type: 'TEAM', key: 'defensiveLine', value: 'MOON' }));
  assert.throws(() => m.submit('home', { type: 'TEAM', key: 'offsideTrap', value: 'yes' }));
  assert.throws(() => m.submit('home', { type: 'TEAM', key: 'constructor', value: 'x' }));
  runUntil(m, 900);
  m.submit('home', { type: 'ROLE', player: striker, value: 'FALSE_NINE' });
  m.submit('home', { type: 'ROLE', player: centre, value: 'POACHER' });
  m.submit('home', { type: 'JOB', player: striker, value: 'GET_FORWARD' });
  m.submit('home', { type: 'JOB', player: striker, value: 'HOLD_POSITION' });
  m.submit('home', { type: 'TEAM', key: 'finalThird', value: 'SHOOT_ON_SIGHT' });
  m.submit('home', { type: 'TEAM', key: 'offsideTrap', value: true });
  m.step();
  const me = m.shape('home'), at = me.places.find((p) => p.id === striker);
  assert.deepStrictEqual([at.roleIp, at.jobs, me.instructions.inPossession.finalThird, me.instructions.outOfPossession.offsideTrap], ['FALSE_NINE', ['HOLD_POSITION'], ['SHOOT_ON_SIGHT'], true]);
  const r = m.run();
  assert.deepStrictEqual(r.events.filter((e) => e.type === 'INPUT_REJECTED').map((e) => e.detail.reason), ['ROLE_NOT_FOR_POSITION']);
  assert.deepStrictEqual(replay(s, r.inputs).events, r.events);
});

test('roles do what they say: a false nine drops off, a poacher stays high', () => {
  const height = (roleId) => {
    let sum = 0, n = 0;
    for (let i = 0; i < 40; i++) {
      const s = setup(900 + i), p = s.home.starters.find((x) => x.position === 'ST');
      p.ip = { x: p.x, y: p.y, position: 'ST', familiarityPenaltyPct: 0, roleId }; p.oop = { x: p.x, y: p.y, position: 'ST', familiarityPenaltyPct: 0 };
      const m = createMatch(s);
      for (let t = 1; m.step(); t++) { if (t % 20) continue; const at = m.snapshot(); if ( at.ball.x > 45 && ['FIRST_HALF', 'SECOND_HALF'].includes(at.phase)) { sum += at.players.find((x) => x.id === p.id)?.x ?? 0; n += 1; } }
    }
    return sum / n;
  };
  assert.ok(height('POACHER') - height('FALSE_NINE') > 2);
});
