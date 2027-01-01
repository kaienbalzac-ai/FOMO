'use strict';
// Deterministic 20Hz match. No clock, database or unseeded randomness: same setup + inputs = same match.
const { config } = require('../shared/rules');
const { stream } = require('./rng');
const P = require('./physics');
const { moraleModifier } = require('./morale');
const { createView } = require('./view');
const { inTheWay, looseTouch, wallSize, addedMinutes, downTicks } = require('./duels');
const { places } = require('./deadBall');
const { WEATHER } = require('../shared/weather');
const { SHAPE } = require('./lineup');
const { defaultInstructions, familiarity, roleSuitability, defaultRole, formation, cellsOf, isBackCell, cellById, gridFormationId, minimumDefenders, roleEffect, NO_WORK, roles, playerInstructions, definitions: tacticRules } = require('../shared/tactics');

const CFG = config.match;
const TUNE = CFG.tuning, PLAY = CFG.play;
const ET = CFG.extraTime;
const SHOOTOUT = CFG.shootout;
const FOCUS = CFG.focus;
const NEUTRAL_STYLE = {
  attack: 1, defence: 1, lineShift: 0, press: 1, fatigue: 1,
  passRange: 1, forwardBias: 0, flankBias: 0,
};
// match minute at which each timed phase starts, and how many minutes it covers
const CLOCK = { FIRST_HALF: [0, 45], SECOND_HALF: [45, 45], ET_FIRST: [90, 15], ET_SECOND: [105, 15] };
const HZ = CFG.tickHz;
const PARTNERSHIP_ADJACENCY_DISTANCE = 24;
const SIDES = ['home', 'away'];
const other = (s) => (s === 'home' ? 'away' : 'home');
const dir = (s) => (s === 'home' ? 1 : -1);
const goalX = (s) => (s === 'home' ? 105 : 0); // goal that side s attacks
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const dist = (a, b) => { const x = a.x - b.x, y = a.y - b.y; return Math.sqrt(x * x + y * y); }; // asked thousands of times a second
const round = (v) => Math.round(v * 10) / 10 + 0; // + 0 turns -0 into 0: the database cannot keep -0
// Moments a manager always sees on the pitch
const BIG = new Set(['GOAL', 'RED_CARD', 'PENALTY_AWARDED', 'HANDBALL', 'SCUFFLE', 'INJURY', 'VAR_DECISION', 'WOODWORK', 'FIRST_HALF', 'SECOND_HALF']);
const cm = (v) => Math.round(v * 100) / 100 + 0;
const toPitch = (side, x, y) => (side === 'home' ? { x, y } : { x: 105 - x, y: 68 - y });

// `view: true` also works out how the match looks, for matches somebody will watch
function createMatch(setup, { view: wanted = false } = {}) {
  const { matchId, seed, competition = 'LEAGUE', knockout = false } = setup;
  const weather = WEATHER[setup.weather] ?? WEATHER.CLEAR;
  if (!matchId || !seed) throw new Error('matchId and seed are required');
  // Rain digs the pitch up: every part of it gets worse until the end
  const mud = (what) => (setup.weather === 'RAIN' ? PLAY.mud[what] * Math.min(1, minute() / 90) : 0);
  const init = stream(seed, matchId, 'setup');
  const secs = ([a, b]) => Math.round(init.range(a, b) * HZ);
  const lengths = {
    PRE_MATCH: secs(CFG.preMatchSeconds),
    FIRST_HALF: (CFG.halfSeconds + CFG.addedSeconds) * HZ,
    HALF_TIME: secs(CFG.halfTimeSeconds),
    SECOND_HALF: (CFG.halfSeconds + CFG.addedSeconds) * HZ,
    ET_BREAK: ET.breakSeconds * HZ,
    ET_FIRST: ET.halfSeconds * HZ,
    ET_SECOND: ET.halfSeconds * HZ,
  };

  // The captains toss a coin before kick-off. The winner takes the ball or the choice of side.
  const coin = stream(seed, matchId, 'toss');
  const toss = { side: coin.chance(0.5) ? 'home' : 'away', face: coin.chance(0.5) ? 'HEADS' : 'TAILS', choice: coin.chance(0.65) ? 'BALL' : 'SIDE' };
  const firstKick = toss.choice === 'BALL' ? toss.side : other(toss.side);
  const TOSS_TICK = 10 * HZ;

  const teams = {}, inputs = [], events = [];
  for (const side of SIDES) {
    const t = setup[side];
    const make = (p, slot) => {
      const [, defaultX, defaultY] = SHAPE[slot] ?? SHAPE[6];
      const ip = p.ip ?? { x: p.x ?? defaultX, y: p.y ?? defaultY, familiarityPenaltyPct: p.familiarityPenaltyPct ?? 0 };
      const oop = p.oop ?? ip;
      const sx = Number(ip.x), sy = Number(ip.y);
      const consistency = p.hidden?.consistency ?? 50;
      return {
        id: p.id, side, position: p.position, ovr: p.ovr, attrs: p.attributes,
        preferredFoot: p.preferredFoot ?? 'RIGHT',
        traits: [...(p.traits ?? [])],
        dirtiness: p.hidden?.dirtiness ?? 50,
        slotPositionIp: ip.position ?? p.slotPosition ?? p.position,
        slotPositionOop: oop.position ?? ip.position ?? p.slotPosition ?? p.position,
        roleIp: ip.roleId ?? p.roleIp ?? null,
        roleOop: oop.roleId ?? p.roleOop ?? null,
        roleSuitability: {
          ip: ip.roleSuitability?.rating ?? 100 - (ip.familiarityPenaltyPct ?? p.familiarityPenaltyPct ?? 0),
          oop: oop.roleSuitability?.rating ?? 100 - (oop.familiarityPenaltyPct ?? ip.familiarityPenaltyPct ?? p.familiarityPenaltyPct ?? 0),
        },
        individualInstructions: [...(p.individualInstructions ?? [])],
        familiarityPenaltyPct: {
          ip: ip.familiarityPenaltyPct ?? p.familiarityPenaltyPct ?? 0,
          oop: oop.familiarityPenaltyPct ?? ip.familiarityPenaltyPct ?? p.familiarityPenaltyPct ?? 0,
        },
        form: moraleModifier(p.morale ?? config.morale.neutral) * (1 + init.range(-1, 1) * (100 - consistency) / 2000),
        baseIp: { x: sx, y: sy },
        baseOop: { x: Number(oop.x), y: Number(oop.y) },
        ...toPitch(side, Math.min(sx, 50), sy), yellow: false, focus: 0,
        // Tired legs from earlier matches: part of the missing energy is there from kick-off
        fatigue: clamp((100 - (p.energy ?? 100)) / 100 * CFG.startFatigueShare, 0, 1), tackleReady: 0,
        downUntil: 0, knock: false, freshUntil: 0, foulCount: 0, order: null, effort: 1, aim: null, rush: -99,
      };
    };
    const instructions = t.tactics?.instructions ?? defaultInstructions();
    const playerBuyIn = t.tactics?.pillars?.playerBuyIn ?? 50;
    teams[side] = {
      division: t.divisionTier, strategy: t.strategy ?? 'BALANCED',
      style: t.tactics?.style?.modifiers ?? NEUTRAL_STYLE,
      mentality: 'BALANCED',
      playerBuyIn,
      workRateMultiplier: 0.85 + playerBuyIn * 0.003,
      instructionAdherence: 0.7 + playerBuyIn * 0.003,
      executionErrorProbability: t.tactics?.complexity?.executionErrorProbability ?? 0,
      complexityScore: t.tactics?.complexity?.score ?? 0,
      complexityCapacity: t.tactics?.complexity?.capacity ?? Infinity,
      effectiveAbility: t.tactics?.complexity?.effectiveAbility ?? 50,
      preparationModifier: t.tactics?.nextMatchInfo?.preparationModifier ?? 1,
      oppositionInstructions: [...(t.tactics?.oppositionInstructions ?? [])],
      setPiecePlan: t.tactics?.setPiecePlan ?? config.tactics.setPieces.defaultPlan,
      captainPriority: [...(t.tactics?.captainPriority ?? [])],
      partnerships: new Map((t.tactics?.partnerships ?? []).map((item) => [
        [item.playerAId, item.playerBId].sort().join(':'),
        item.strength,
      ])),
      instructions: {
        inPossession: { ...instructions.inPossession, finalThird: [...instructions.inPossession.finalThird] },
        outOfPossession: { ...instructions.outOfPossession },
      },
      formation: t.tactics?.inPossession?.formationId ?? t.formationId ?? null,
      tweak: null, tweakReady: {}, marks: new Map(), waiting: {}, shoutReady: 0, calmUntil: 0, subsUsed: 0,
      pitch: t.starters.map(make), bench: t.bench.map((p, i) => make(p, 11 + i)),
    };
  }

  const S = {
    tick: 0, phase: 'PRE_MATCH', phaseTick: 0, resume: null, varTicks: 0, reviews: 0, pause: 0,
    score: { home: 0, away: 0 }, ball: { x: 52.5, y: 34, z: 0 },
    owner: null, pass: null, shot: null, dead: null, decideAt: 0, lastPass: null, counter: null,
    stats: { home: blank(), away: blank() }, pens: null, minuteMark: 0,
    stops: 0, advantage: null, toBook: [], lostAt: { home: -999, away: -999 }, hurt: null, waited: 0, wings: { home: { LEFT: 0, RIGHT: 0 }, away: { LEFT: 0, RIGHT: 0 } },
  };
  function blank() { return { shots: 0, onTarget: 0, fouls: 0, yellows: 0, reds: 0, freeKickShots: 0, freeKickGoals: 0, offsides: 0, possessionTicks: 0 }; }

  const DATA_SAMPLE_TICKS = HZ;
  const ZONE_COLUMNS = 5, ZONE_ROWS = 4;
  const playerData = new Map();
  const passingData = new Map();
  const partnershipData = new Map();
  const losses = [];
  const shotLog = [];
  const momentum = new Map(); // five-minute blocks: time spent, and shots taken, near the other goal
  const tally = (player, key, by = 1) => { const d = player && playerData.get(player.id); if (d) d[key] += by; if (player) shift(player, FOCUS.events[key] ?? 0); };
  // Focus runs from -1 (nervous) to 1 (sharp). Good and bad moments move it, and it settles again.
  const shift = (player, by) => { player.focus = clamp(player.focus + by, -1, 1); };
  const pressure = (side, amount) => {
    const block = Math.floor(Math.min(minute(), 119) / 5) * 5;
    if (!momentum.has(block)) momentum.set(block, { minute: block, home: 0, away: 0 });
    momentum.get(block)[side] += amount;
  };
  for (const side of SIDES) {
    const squad = [...teams[side].pitch, ...teams[side].bench];
    for (const player of squad) {
      playerData.set(player.id, {
        playerId: player.id, side, playedSamples: 0, passesAttempted: 0, passesCompleted: 0,
        shots: 0, goals: 0, losses: 0, onTarget: 0, assists: 0, tackles: 0, interceptions: 0, blocks: 0, keyPasses: 0, bigMisses: 0, errors: 0, fouls: 0, saves: 0, conceded: 0, yellows: 0, reds: 0,
        position: player.position,
        phases: Object.fromEntries(['inPossession', 'outOfPossession'].map((phase) => [phase, {
          samples: 0, sumX: 0, sumY: 0, zones: Array(ZONE_COLUMNS * ZONE_ROWS).fill(0),
        }])),
      });
    }
  }

  let rng; // stream for the current tick
  const playing = () => S.phase in CLOCK;
  const minute = () => {
    const phase = S.resume ?? S.phase;
    if (!(phase in CLOCK)) return S.minuteMark;
    const [from, span] = CLOCK[phase];
    if (phase === 'FIRST_HALF' && S.phaseTick >= CFG.halfSeconds * HZ) return 45;
    const full = (phase.startsWith('ET') ? ET.halfSeconds : CFG.halfSeconds) * HZ;
    return Math.floor(from + S.phaseTick / full * span);
  };
  const emit = (type, side, player, detail) =>
    events.push({ seq: events.length, tick: S.tick, minute: minute(), type, side, playerId: player?.id ?? null, ...(detail && { detail }) });

  function recordLoss(playerId, side, x, y, reason) {
    const data = playerData.get(playerId);
    if (data) data.losses += 1;
    const loser = teams[side].pitch.find((p) => p.id === playerId);
    if (loser) shift(loser, FOCUS.events.losses);
    const local = side === 'home' ? { x, y } : { x: 105 - x, y: 68 - y };
    losses.push({ tick: S.tick, minute: minute(), side, playerId, ...local, reason });
    if (losses.length > 100) losses.shift();
  }

  function recordPass(fromId, toId, complete) {
    const data = playerData.get(fromId);
    if (data) {
      if (complete === null) data.passesAttempted += 1;
      else if (complete) data.passesCompleted += 1;
    }
    const key = `${fromId}:${toId}`;
    const edge = passingData.get(key) ?? { fromPlayerId: fromId, toPlayerId: toId, attempted: 0, completed: 0 };
    if (complete === null) edge.attempted += 1;
    else if (complete) edge.completed += 1;
    passingData.set(key, edge);
  }

  // 6.5 is an ordinary game. Only what the player did counts, so anyone can see why it moved.
  function ratingOf(d) {
    if (!d.playedSamples) return null;
    const R = config.match.ratings;
    const missed = d.passesAttempted - d.passesCompleted;
    const conceding = d.position === 'GK' ? R.concededKeeper : ['CB', 'FB', 'DM'].includes(d.position) ? R.concededDefender : 0;
    const value = R.base + d.goals * R.goal + d.assists * R.assist + (d.onTarget - d.goals) * R.onTarget
      + d.interceptions * R.interception + d.blocks * R.block + d.keyPasses * R.keyPass + d.bigMisses * R.bigMiss
      + d.tackles * R.tackle + d.passesCompleted * R.pass + missed * R.missedPass + d.losses * R.loss
      + d.errors * R.errorGoal + d.fouls * R.foul + d.yellows * R.yellow + d.reds * R.red + d.saves * R.save + d.conceded * conceding;
    return round(clamp(value, 3, 10));
  }

  function recordDataSample() {
    for (const side of SIDES) for (const p of teams[side].pitch) p.focus *= FOCUS.settle;
    const currentSide = possessionSide();
    if (currentSide) {
      const ballX = currentSide === 'home' ? S.ball.x : 105 - S.ball.x;
      if (ballX > 65) pressure(currentSide, 1);
      // Which wing they come down, as the defending side sees it
      const across = (currentSide === 'home' ? 68 - S.ball.y : S.ball.y) - 34;
      if (ballX > 70 && Math.abs(across) > 9) S.wings[other(currentSide)][across < 0 ? 'LEFT' : 'RIGHT'] += 1;
    }
    for (const side of SIDES) {
      const team = teams[side];
      const phase = currentSide === side ? 'inPossession' : 'outOfPossession';
      const active = team.pitch;
      for (const player of active) {
        const data = playerData.get(player.id);
        data.playedSamples += 1;
        const sample = data.phases[phase];
        const x = side === 'home' ? player.x : 105 - player.x;
        const y = side === 'home' ? player.y : 68 - player.y;
        sample.samples += 1;
        sample.sumX += x;
        sample.sumY += y;
        const column = clamp(Math.floor(x / 105 * ZONE_COLUMNS), 0, ZONE_COLUMNS - 1);
        const row = clamp(Math.floor(y / 68 * ZONE_ROWS), 0, ZONE_ROWS - 1);
        sample.zones[row * ZONE_COLUMNS + column] += 1;
      }
      for (let i = 0; i < active.length; i++) {
        for (let j = i + 1; j < active.length; j++) {
          const a = active[i], b = active[j];
          const adjacentIp = Math.hypot(a.baseIp.x - b.baseIp.x, a.baseIp.y - b.baseIp.y) <= PARTNERSHIP_ADJACENCY_DISTANCE;
          const adjacentOop = Math.hypot(a.baseOop.x - b.baseOop.x, a.baseOop.y - b.baseOop.y) <= PARTNERSHIP_ADJACENCY_DISTANCE;
          if (!adjacentIp && !adjacentOop) continue;
          const [playerAId, playerBId] = [a.id, b.id].sort();
          const key = `${side}:${playerAId}:${playerBId}`;
          partnershipData.set(key, (partnershipData.get(key) ?? 0) + 1);
        }
      }
    }
  }

  const focusOf = (id) => {
    const player = SIDES.flatMap((side) => teams[side].pitch).find((p) => p.id === id);
    return player ? Math.round(player.focus * 100) + 0 : null; // only for those on the pitch
  };
  const energyOf = (id) => {
    for (const side of SIDES) {
      const player = [...teams[side].pitch, ...teams[side].bench].find((p) => p.id === id);
      if (player) return Math.round(100 * (1 - player.fatigue));
    }
    return null; // came off
  };

  function dataHub() {
    const gameMinutesPerSample = DATA_SAMPLE_TICKS / HZ * 45 / CFG.halfSeconds;
    const players = [...playerData.values()].map((player) => ({
      playerId: player.playerId,
      side: player.side,
      minutesPlayed: Math.round(player.playedSamples * gameMinutesPerSample * 10) / 10,
      passesAttempted: player.passesAttempted,
      passesCompleted: player.passesCompleted,
      shots: player.shots,
      goals: player.goals,
      losses: player.losses,
      yellows: player.yellows, reds: player.reds,
      assists: player.assists, onTarget: player.onTarget, tackles: player.tackles, saves: player.saves,
      interceptions: player.interceptions, blocks: player.blocks, keyPasses: player.keyPasses, bigMisses: player.bigMisses,
      rating: ratingOf(player),
      energy: energyOf(player.playerId),
      focus: focusOf(player.playerId),
      inPossession: summarizePhase(player.phases.inPossession),
      outOfPossession: summarizePhase(player.phases.outOfPossession),
    }));
    const partnerships = [...partnershipData].map(([key, samples]) => {
      const [side, playerAId, playerBId] = key.split(':');
      const minutesTogether = Math.round(samples * gameMinutesPerSample * 10) / 10;
      return { side, playerAId, playerBId, adjacentMinutes: minutesTogether };
    });
    return {
      zoneColumns: ZONE_COLUMNS,
      zoneRows: ZONE_ROWS,
      sampleIntervalTicks: DATA_SAMPLE_TICKS,
      players,
      passing: [...passingData.values()],
      losses: [...losses],
      keyEvents: events.filter((event) => ['GOAL', 'GOAL_DISALLOWED', 'ASSIST', 'SAVE', 'PENALTY_AWARDED', 'YELLOW_CARD', 'RED_CARD', 'SUBSTITUTION', 'INJURY'].includes(event.type))
        .slice(-80),
      partnerships,
      teamStats: Object.fromEntries(SIDES.map((side) => [side, { ...S.stats[side], corners: events.filter((e) => e.type === 'CORNER_AWARDED' && e.side === side).length,
        bigChances: shotLog.filter((x) => x.side === side && x.quality >= config.match.xg.big).length }])),
      momentum: [...momentum.values()],
      shots: shotLog.map((x) => ({ ...x })),
    };
  }

  function summarizePhase(phase) {
    return {
      samples: phase.samples,
      averagePosition: phase.samples
        ? { x: round(phase.sumX / phase.samples), y: round(phase.sumY / phase.samples) }
        : null,
      zones: [...phase.zones],
    };
  }

  const possessionSide = () => S.owner?.side ?? S.pass?.side ?? S.dead?.side ?? S.shot?.side ?? null;
  const hasOppositionInstruction = (side, player, instructionId) => (
    (teams[side].marks.size > 0 && !!teams[side].marks.get(player.id)?.has(instructionId)) || teams[side].oppositionInstructions.some((item) => item.targetPosition === player.position
      && item.instructionId === instructionId)
  );
  // A one-tap order for a single player, active for a short spell
  // What his role changes while his side has the ball (ip) or not (oop)
  const workOf = (p, phase) => roleEffect[phase === 'ip' ? p.roleIp : p.roleOop] ?? NO_WORK;
  const NO_ORDER = { tackleRange: 1, tackle: 1, foul: 1, fatigue: 1, shot: 1, dribble: 1, forward: 0, passing: 0 };
  const orderOf = (p) => (p.order && S.tick < p.order.until ? config.match.playerOrders.effects[p.order.name] : NO_ORDER);
  const captainOf = (team) => team.captainPriority
    .map((id) => team.pitch.find((player) => player.id === id))
    .find(Boolean)
    ?? team.pitch.reduce((best, p) => {
      const more = best ? (p.attrs.leadership ?? p.ovr) - (best.attrs.leadership ?? best.ovr) : 1;
      return more > 0 || (more === 0 && String(p.id).localeCompare(String(best.id)) < 0) ? p : best;
    }, null);
  const mods = (side) => {
    const t = teams[side], s = TUNE.strategies[t.strategy], w = t.tweak ? TUNE.tweaks[t.tweak.name] : null;
    const mentality = TUNE.mentalities[t.mentality];
    const adherence = t.instructionAdherence, breaking = counterPower(side);
    const attacking = possessionSide() === side;
    const ip = t.instructions.inPossession, oop = t.instructions.outOfPossession;
    const target = S.owner?.side === other(side) ? S.owner
      : S.pass?.to?.side === other(side) ? S.pass.to : null;
    const targetedPress = target && hasOppositionInstruction(side, target, 'ALWAYS_PRESS') ? 1.2 : 1;
    const targetedTackle = target && hasOppositionInstruction(side, target, 'TACKLE_HARDER') ? 1.25 : 1;
    const passing = {
      SHORT: { range: 0.8, forward: -0.04 },
      MIXED: { range: 1, forward: 0 },
      DIRECT: { range: 1.18, forward: 0.16 },
      LONG: { range: 1.4, forward: 0.3 },
    }[ip.passingStyle];
    const defensiveLine = { DEEP: -8, BALANCED: 0, HIGH: 8 }[oop.defensiveLine] * adherence;
    const engagement = 1 + ({ SIT_BACK: 0.9, OWN_HALF: 1, ALL_OVER: 1.1 }[oop.lineEngagement] - 1) * adherence;
    const tackling = 1 + ({ CAUTIOUS: 0.72, NORMAL: 1, COMMITTED: 1.3 }[oop.tackling] - 1) * adherence;
    const timeWasting = (oop.timeWasting || w?.timeWasting) && S.score[side] >= S.score[other(side)] && minute() >= 65;
    return {
      attack: s.attack * t.style.attack * (w?.attack ?? 1) * (1 + TUNE.counter.attack * breaking),
      // Sitting back keeps the team compact; chasing everywhere stretches it
      defence: s.defence * t.style.defence * (w?.defence ?? 1)
        * (1 + ({ SIT_BACK: 0.07, ALL_OVER: -0.07 }[oop.lineEngagement] ?? 0) * adherence),
      lineShift: s.lineShift + t.style.lineShift + (w?.lineShift ?? 0)
        + (!attacking ? (defensiveLine + (oop.offsideTrap ? 3 * adherence : 0)) * mentality.pressingHeight : 0),
      press: t.style.press * engagement * (w?.press ?? 1) * targetedPress,
      fatigue: t.style.fatigue * (w?.fatigue ?? 1),
      passRange: t.style.passRange * (1 + (passing.range - 1) * adherence)
        * (timeWasting ? 1 - 0.1 * adherence : 1),
      forwardBias: t.style.forwardBias + passing.forward * adherence + (timeWasting ? -0.12 * adherence : 0)
        + (w?.buildFromBack ? -0.08 : 0) + TUNE.counter.forward * breaking,
      flankBias: t.style.flankBias,
      tempo: mentality.tempo * (w?.tempo ?? 1) * (1 + TUNE.counter.tempo * breaking),
      forwardRuns: mentality.forwardRuns * (w?.forwardRuns ?? 1),
      throughBallRisk: mentality.throughBallRisk,
      width: (w?.width ?? 1) * (attacking ? 1 + (PLAY.width[ip.width ?? 'BALANCED'] - 1) * adherence : t.short ? PLAY.tenMen.narrow : 1),
      swapWings: !!w?.swapWings,
      buildFromBack: !!w?.buildFromBack,
      boxAttackFocus: w?.boxAttackFocus ?? null,
      passingFocus: ip.passingFocus,
      finalThird: ip.finalThird,
      gkDistribution: ip.gkDistribution,
      adherence,
      tackling: tackling * targetedTackle,
      offsideTrap: oop.offsideTrap,
      timeWasting,
      foul: w?.foul ?? 1, keeper: w?.keeper ?? 1,
    };
  };

  // LoC Cup only, from minute 60: underdog gets a lift
  const giantKiller = (side) => {
    if (competition !== 'LOC_CUP' || minute() < 60) return false;
    const avg = (s) => teams[s].pitch.reduce((a, p) => a + p.ovr, 0) / teams[s].pitch.length;
    return teams[side].division > teams[other(side)].division || avg(other(side)) - avg(side) >= 12;
  };

  const homeEdge = clamp(setup.homeEdge ?? 0, 0, 1); // a full ground behind the home side, from 0 to 1
  const everyone = SIDES.flatMap((s) => teams[s].pitch);
  const level = everyone.reduce((sum, p) => sum + p.ovr, 0) / everyone.length;
  // How far a man is past the point where his legs begin to go: 0 above it, 1 when nothing is left
  const worn = (p, below) => clamp((below / 100 - (1 - p.fatigue)) / (below / 100), 0, 1);
  const skill = (p, ...names) => {
    const phase = possessionSide() === p.side ? 'ip' : 'oop';
    const penalty = p.familiarityPenaltyPct[phase] ?? 0;
    const roleFit = p.roleSuitability[phase] ?? 100;
    const footPressure = possessionSide() === p.side
      && hasOppositionInstruction(other(p.side), p, 'SHOW_WEAKER_FOOT') ? 0.94 : 1;
    // Differences count for a little less than their face value, so a weaker side always has a chance
    const value = names.reduce((a, n) => a + (p.attrs[n] ?? p.ovr), 0) / names.length;
    return (level + (value - level) * TUNE.abilityWeight) * p.form * (1 + p.focus * FOCUS.skill)
      * (1 - 0.15 * p.fatigue - PLAY.tired.skill * worn(p, PLAY.tired.poorBelow)) * (1 - penalty / 100)
      * (p.knock ? PLAY.knock.skill : 1) * (S.tick < p.freshUntil ? PLAY.fresh.skill : 1)
      * (p.side === 'home' && homeEdge ? 1 + PLAY.home.skill * homeEdge * (minute() >= 80 ? PLAY.home.late : 1) : 1)
    * (0.9 + roleFit / 1000) * teams[p.side].preparationModifier * footPressure;
  };

  const keeperOf = (side) => teams[side].pitch.find((p) => p.position === 'GK') ?? teams[side].pitch[0];
  const archetypeScore = (player, archetype) => {
    const a = player.attrs;
    const value = (key) => a[key] ?? player.ovr;
    const scores = {
      AERIAL_THREAT: value('aerial') * 0.6 + value('strength') * 0.25 + value('positioning') * 0.15,
      CREATOR: value('passing') * 0.35 + value('creativity') * 0.35 + value('crossing') * 0.2 + value('technique') * 0.1,
      EDGE_OF_BOX: value('shooting') * 0.4 + value('technique') * 0.3 + value('decisions') * 0.2 + value('strength') * 0.1,
      STAY_BACK: value('tackling') * 0.35 + value('positioning') * 0.3 + value('pace') * 0.2 + value('decisions') * 0.15,
    };
    return scores[archetype];
  };
  const bestArchetype = (side, archetype, excluded = []) => teams[side].pitch
    .filter((player) => player.position !== 'GK' && !excluded.includes(player))
    .sort((a, b) => archetypeScore(b, archetype) - archetypeScore(a, archetype)
      || String(a.id).localeCompare(String(b.id)))[0] ?? null;
  // Plans saved before these settings existed play with the neutral ones
  const setPieceDefaults = config.tactics.setPieces.defaults;
  const cornerPlan = (side) => ({ ...setPieceDefaults.corner, ...teams[side].setPiecePlan.corner });
  const cornerDefence = (side) => ({ ...setPieceDefaults.cornerDefence, ...teams[side].setPiecePlan.cornerDefence });
  const chosenTaker = (side, kind) => teams[side].pitch.find((p) => p.id === teams[side].setPiecePlan.takers?.[kind] && p.position !== 'GK') ?? null;
  const nearest = (side, point, not) =>
    teams[side].pitch.filter((p) => p !== not).reduce((best, p) => (!best || dist(p, point) < dist(best, point) ? p : best), null);

  // Men short of a back four, the holding midfielder counted as one
  const thin = (side) => Math.max(0, 4 - teams[side].pitch.filter((p) => ['CB', 'FB', 'DM'].includes(p.slotPositionOop)).length);
  const up = (p) => S.tick >= p.downUntil; // on his feet
  const nearestUp = (side, point) => teams[side].pitch.filter(up).reduce((best, p) => (!best || dist(p, point) < dist(best, point) ? p : best), null);

  function giveBall(player, delay = 12) {
    S.owner = player; S.pass = null; S.shot = null; S.dead = null;
    Object.assign(S.ball, { x: player.x, y: player.y, z: 0 });
    S.decideAt = S.tick + delay;
  }

  // --- offside --------------------------------------------------------------
  // As the attacking side sees the pitch: how far up each man is
  const upfieldOf = (side, x) => (side === 'home' ? x : 105 - x);
  // The last defender but one (the keeper counts), and the line a man must not be past when the ball is played
  function offsideLine(side, ballX = S.ball.x) {
    let deepest = null, last = null, far = -Infinity, x = -Infinity; // the last man, and the one before him
    for (const p of teams[other(side)].pitch) {
      const at = upfieldOf(side, p.x);
      if (at > far) { last = deepest; x = far; deepest = p; far = at; } else if (at > x) { last = p; x = at; }
    }
    return { x: Math.max(52.5, upfieldOf(side, ballX), last ? x : 0), defender: last };
  }
  // Attackers wait on the line; a man who reads the game well times it better, and a trap makes it harder
  const holdBack = new Map();
  function lean(p, trap) {
    if (!holdBack.has(p.id)) holdBack.set(p.id, stream(seed, matchId, 'timing', String(p.id)).range(0, 6.28));
    const O = TUNE.offside, sure = clamp((skill(p, 'movement', 'decisions') - 40) / 60, 0, 1) + (p.traits.includes('BEATS_OFFSIDE_TRAP') ? 0.3 : 0);
    return -O.wait + Math.sin(S.tick * 0.021 + holdBack.get(p.id)) * O.early * (1.5 - sure) * (trap ? O.trap : 1);
  }

  // Winning the ball while many opponents are upfield opens a counter-attack: the more of them caught
  // in your half, the better. A team that defends deep is set up to use it.
  function winBall(player) {
    // The side that was fouled has lost the ball after all, so the referee goes back to the foul
    const back = S.advantage;
    if (back && player.side !== back.side && S.tick < back.until) {
      S.advantage = null;
      emit('ADVANTAGE_OVER', back.side, null);
      return setPiece('FREE_KICK', back.side, back.spot);
    }
    S.lostAt[other(player.side)] = S.tick;
    S.missed = S.tight = null;
    const { from, full, seconds, ready } = TUNE.counter;
    const side = player.side;
    const caught = teams[other(side)].pitch.filter((p) => p.position !== 'GK' && (side === 'home' ? p.x : 105 - p.x) < 52.5).length;
    const power = clamp((caught - from) / (full - from), 0, 1) * ready[teams[side].instructions.outOfPossession.defensiveLine];
    S.counter = power > 0 ? { side, power, until: S.tick + seconds * HZ } : null;
    return giveBall(player);
  }
  // A ball nobody has: the nearer man of the two sides usually gets there first
  function scramble(spot, favour, share) {
    const [a, b] = [nearest(favour, spot), nearest(other(favour), spot)].map((p) => (p?.position === 'GK' ? nearest(p.side, spot, p) : p));
    if (!a || !b) return giveBall(a ?? b);
    const near = (dist(b, spot) + 1) / (dist(a, spot) + dist(b, spot) + 2);
    const winner = rng.chance(clamp(share * near * 2, 0.05, 0.95)) ? a : b;
    Object.assign(winner, { x: clamp(spot.x, 1, 104), y: clamp(spot.y, 1, 67) });
    return winner.side === S.shot?.side ? giveBall(winner, 6) : winBall(winner);
  }
  const counterPower = (side) => (S.counter?.side === side && S.tick < S.counter.until && possessionSide() === side ? S.counter.power : 0);

  // The clock waits while the ball is fetched, a man gets up or the referee writes a name down
  function stopClock(why) { S.pause = CFG.stopTicks[why] ?? 0; }
  // As the side with the ball sees it
  const seenBy = (side, o) => ({ u: upfieldOf(side, o.x), v: side === 'home' ? o.y : 68 - o.y });
  const closeKick = (side, spot) => Math.hypot(goalX(side) - spot.x, spot.y - 34) < 32;
  const WALKS = new Set(['THROW_IN', 'GOAL_KICK', 'CORNER', 'FREE_KICK', 'INDIRECT', 'PENALTY', 'DROP_BALL']);
  // Everyone gets his place for the restart
  function setUp(d) {
    const { kind, side, spot } = d, foes = other(side), ip = teams[side].instructions.inPossession, against = cornerDefence(foes);
    if (!d.taker || !teams[side].pitch.includes(d.taker)) d.taker = takerOf(d);
    const plan = kind === 'CORNER' ? { commitment: cornerPlan(side).commitment, posts: against.posts, counter: against.commitment === 'COUNTER', keeperUp: minute() >= DRAMA.keeperUpFrom && S.score[side] - S.score[foes] === -1 } : { distribution: ip.gkDistribution, press: teams[foes].instructions.outOfPossession.lineEngagement === 'ALL_OVER' };
    const wall = kind === 'FREE_KICK' && closeKick(side, spot) ? wallSize(Math.hypot(goalX(side) - spot.x, spot.y - 34)) : 0;
    const to = places({ kind, ball: seenBy(side, spot), taker: d.taker, mine: teams[side].pitch, theirs: teams[foes].pitch, at: (p) => seenBy(side, p), wall, plan });
    d.to = new Map([...to].map(([p, o]) => [p.id, toPitch(side, o.u, o.v)]));
    d.of = SIDES.map((s) => [...teams[s].pitch]);
  }
  // A first look at what happened, then a walk or a run to the new place, and there they stand and wait
  function takePlaces() {
    const d = S.dead, left = d.at - S.tick + S.pause;
    if (!d.to || d.of.some((list, i) => list.length !== teams[SIDES[i]].pitch.length || list.some((p, k) => p !== teams[SIDES[i]].pitch[k]))) setUp(d);
    const { side, spot } = d, step = P.DT;
    // Nobody starts without him: they wait until the taker is there
    if (left <= 14 && playing() && up(d.taker) && dist(d.taker, spot) > 3.6 && S.tick - d.from < 260) d.at = Math.max(d.at, S.tick + 14);
    // Nor does anyone take a penalty while another man is still walking out of the box
    if (left <= 14 && d.kind === 'PENALTY' && playing() && S.tick - d.from < 340 && SIDES.some((s) => teams[s].pitch.some((p) => p !== d.taker && p.position !== 'GK' && dist(p, spot) < 9.5))) d.at = Math.max(d.at, S.tick + 20);
    // He stands behind the ball, and runs up to it at the very end
    const ready = d.kind === 'THROW_IN' || left <= 9 ? spot : { x: clamp(spot.x - dir(side) * (d.kind === 'CORNER' ? 1.4 : 2.8), -1.5, 106.5), y: d.kind === 'CORNER' ? (spot.y < 34 ? -1.2 : 69.2) : spot.y + (d.kind === 'PENALTY' || d.kind === 'SHOOTOUT' ? 0.8 : 1.2) };
    for (const s of SIDES) for (const p of teams[s].pitch) {
      if (!up(p)) continue;
      const to = p === d.taker ? ready : d.to.get(p.id);
      if (!to) continue;
      const far = dist(p, to);
      if (far < 0.05) continue;
      const start = S.tick - d.from, speed = start < 14 && p !== d.taker ? 1.2 : p === d.taker && left <= 9 ? 7 : clamp(far / Math.max(0.4, (left - (p === d.taker ? 44 : 26)) / HZ), 2.4, p === d.taker ? 9.4 : 8.2);
      const go = Math.min(far, speed * step);
      p.x += (to.x - p.x) / far * go; p.y += (to.y - p.y) / far * go;
    }
  }

  function setPiece(kind, side, spot, delay = 30) {
    S.missed = S.tight = null;
    S.counter = null;
    S.owner = null; S.pass = null; S.shot = null; S.advantage = null; S.throwIn = null;
    Object.assign(S.ball, { x: spot.x, y: spot.y, z: 0 });
    // A side that is ahead late on takes its time. The referee warns, and then he shows a card.
    let slow = 0, tooLong = false;
    if (['THROW_IN', 'GOAL_KICK', 'FREE_KICK'].includes(kind) && playing() && mods(side).timeWasting) {
      slow = PLAY.waste.ticks;
      S.stops += CFG.stoppage.waste;
      const t = teams[side];
      t.delays = (t.delays ?? 0) + 1;
      if (t.delays === PLAY.waste.warnings && kind !== 'FREE_KICK' && rng.chance(PLAY.waste.countdown)) tooLong = true;
      else if (t.delays === PLAY.waste.warnings) S.toBook.push([kind === 'GOAL_KICK' ? keeperOf(side) : nearest(side, spot), 'TIME_WASTING']);
    }
    S.dead = { kind, side, spot, at: S.tick + delay + slow, from: S.tick };
    S.dead.taker = takerOf(S.dead);
    if (tooLong) { S.dead.tooLong = true; emit('COUNTDOWN', side, S.dead.taker, { kind }); }
    if (playing() || S.phase === 'VAR_CHECK') stopClock(kind === 'FREE_KICK' && closeKick(side, spot) ? 'WALL' : kind);
  }
  // Everyone in his own half
  const lineUp = (side) => {
    for (const s of SIDES) for (const p of teams[s].pitch) {
      const base = s === side ? p.baseIp : p.baseOop, at = { x: Math.min(base.x, 51), y: base.y }, far = Math.hypot(at.x - 52.5, at.y - 34);
      // The other side waits outside the circle
      if (s !== side && far < 10) { const turn = Math.atan2(at.y - 34, Math.min(-1, at.x - 52.5)); at.x = 52.5 + Math.cos(turn) * 10.2; at.y = 34 + Math.sin(turn) * 10.2; }
      Object.assign(p, toPitch(s, at.x, at.y));
    }
  };
  const kickOff = (side) => {
    lineUp(side);
    setPiece('KICK_OFF', side, { x: 52.5, y: 34 }, 30);
  };

  // --- VAR ----------------------------------------------------------------
  // `way` is how it is settled: FACT when the VAR simply tells the referee (a line, a place, a name),
  // MONITOR when it is a matter of judgement and the referee looks for himself.
  const MISSED = config.var.missed;
  const REASONS = { penalty: ['CONTACT', 'NO_CONTACT'], straightRed: ['SERIOUS', 'NOT_SERIOUS'], secondYellow: ['BOOKABLE', 'NOT_BOOKABLE'] };
  const canCheck = () => S.phase !== 'VAR_CHECK' && S.reviews < config.var.maxReviewsPerMatch;
  // A goal is judged on what happened: where the scorer's side stood when the ball was played
  function reviewGoal(side, kind) {
    const missed = S.missed?.side === side ? S.missed : null, tight = S.tight?.side === side && S.tight.metres < TUNE.offside.close ? S.tight : null;
    // Something the referee did not see on the way to the goal. While the VAR has no more checks he sees everything.
    if (!missed && canCheck() && kind !== 'PENALTY') {
      const roll = rng.range(0, 1), { handball, foulBefore, ballOut } = MISSED;
      const what = roll < handball ? 'HANDBALL' : roll < handball + foulBefore ? 'FOUL_BEFORE' : roll < handball + foulBefore + ballOut ? 'BALL_OUT' : null;
      if (what) return check('goal', true, { reason: what, way: what === 'BALL_OUT' ? 'FACT' : 'MONITOR' });
    }
    const look = missed || rng.chance(config.var.triggers.goal[tight ? 'close' : 'review']);
    if (!look || S.reviews >= config.var.maxReviewsPerMatch) return false;
    const seen = missed ?? tight;
    return check('goal', !!missed, seen ? { reason: missed ? 'OFFSIDE' : 'ONSIDE', metres: seen.metres, playerId: seen.playerId, defenderId: seen.defenderId, way: 'FACT' } : { reason: 'NO_FOUL', way: 'MONITOR' });
  }

  function review(kind) {
    const t = config.var.triggers[kind];
    if (!canCheck() || !rng.chance(t.review)) return false;
    const overturned = rng.chance(t.overturn);
    return check(kind, overturned, { reason: REASONS[kind][overturned ? 1 : 0], way: 'MONITOR' });
  }
  function check(kind, overturned, why) {
    S.reviews += 1;
    S.stops += CFG.stoppage.var;
    S.resume = S.phase; S.phase = 'VAR_CHECK';
    // the tick that raised the check counts as part of it
    S.varTicks = Math.round(rng.range(...config.var.durationSeconds) * HZ) - 1;
    emit('VAR_CHECK', null, null, { kind, overturned, way: why.way, ticks: S.varTicks });
    emit('VAR_DECISION', null, null, { kind, overturned, ...why });
    return overturned;
  }

  // --- shooting -----------------------------------------------------------
  function shoot(player, kind, how = {}) {
    const side = player.side, gx = goalX(side);
    const from = { x: S.ball.x, y: S.ball.y, z: 0 };
    const range = Math.hypot(gx - from.x, P.GOAL.centreY - from.y);
    const keeper = keeperOf(other(side));
    let spinRpm = rng.range(-200, 200), speed = 21 + player.attrs.strength / 12, style = 'DRIVE';
    if (kind === 'FREE_KICK') {
      const inward = from.y < 34 ? -1 : 1;
      const roll = rng();
      if (range > 25 && roll < 0.35) { style = 'KNUCKLEBALL'; spinRpm = rng.range(0, CFG.knuckleballMaxRpm - 1); }
      else {
        style = roll > 0.8 ? 'TRIVELA' : 'CURL';
        spinRpm = inward * dir(side) * rng.range(350, 600) * (style === 'TRIVELA' ? -1 : 1);
        speed = Math.min(speed, 16 + range / 4);
      }
    } else if (kind === 'PENALTY') { spinRpm = rng.range(-100, 100); speed = 24; }

    const km = rng.range(...CFG.magnusKm), phase = rng.range(0, 6.28);
    const accuracy = skill(player, 'shooting', 'technique') * (giantKiller(other(side)) ? 0.9 : 1);
    // The weaker foot, a header, and the kick that decides a shootout are all harder
    const weak = kind === 'OPEN' && !how.header && (player.preferredFoot === 'LEFT') === ((from.y - 34) * dir(side) > 6);
    const nerves = S.phase === 'PENALTIES' && S.pens.taken[side] >= SHOOTOUT.kicks - 1 ? 1.12 - ((player.attrs.decisions ?? player.ovr) - 60) / 500 : 1;
    if (how.header) speed = 15 + (player.attrs.aerial ?? player.ovr) / 14;
    const spread = (kind === 'PENALTY' ? TUNE.penaltySpread : TUNE.shotSpread + range / 9) * (1.6 - accuracy / 100) * (weak ? 1.12 : 1) * (how.header ? 1.1 : 1) * nerves;
    const bell = () => (rng() + rng() + rng() - 1.5) * 2;
    const target = {
      x: gx,
      y: 34 + (rng.chance(0.5) ? 1 : -1) * rng.range(1, 3) + bell() * spread,
      z: clamp(rng.range(0.2, 1.9) + bell() * spread * 0.4, 0.1, 4),
    };
    const velocity = P.aimAt({ from, target, speed, spinRpm, km, wobble: 0, phase });
    Object.assign(S.ball, P.launch({ from, velocity, spinRpm, km, phase }));
    if (S.phase !== 'PENALTIES') S.stats[side].shots += 1;
    const playerMatchData = playerData.get(player.id);
    if (playerMatchData) playerMatchData.shots += 1;
    if (kind === 'FREE_KICK') S.stats[side].freeKickShots += 1;
    S.owner = null; S.dead = null; S.advantage = null;
    // Alone in front of goal, the keeper comes out to make it smaller
    const alone = kind === 'OPEN' && range < 20 && !teams[other(side)].pitch.some((p) => p.position !== 'GK' && upfieldOf(side, p.x) > upfieldOf(side, from.x) - 0.5 && Math.abs(p.y - from.y) < 8);
    S.shot = { side, shooter: player, keeper, kind, style, wall: null, log: null, alone, passed: new Set(), header: !!how.header };
    if (kind === 'OPEN' && S.lastPass?.toId === player.id) tally(teams[side].pitch.find((p) => p.id === S.lastPass.fromId), 'keyPasses');
    if (S.phase !== 'PENALTIES') {
      const quality = xgOf(side, from, range, kind, alone);
      const local = side === 'home' ? from : { x: 105 - from.x, y: 68 - from.y };
      S.shot.log = { tick: S.tick, minute: minute(), side, playerId: player.id, x: round(local.x), y: round(local.y), quality: Math.round(quality * 100) / 100, result: 'MISS', kind, keeperId: keeper?.id ?? null, hitY: null, hitZ: null };
      shotLog.push(S.shot.log);
      pressure(side, 4);
    }
    if (kind === 'FREE_KICK' && range < 32) {
      const d = 9.15 / range;
      S.shot.wall = { x: from.x + (gx - from.x) * d, y: from.y + (34 - from.y) * d, half: wallSize(range) * 0.28, done: false };
    }
    emit('SHOT', side, player, { kind, style });
  }

  // Expected goals: how much of the goal he sees, how far away it is, and who stands in between
  function xgOf(side, from, range, kind, alone) {
    const X = config.match.xg;
    if (kind === 'PENALTY') return X.penalty;
    const gx = goalX(side), wide = Math.abs(Math.atan2(P.GOAL.centreY + P.GOAL.halfWidth - from.y, Math.abs(gx - from.x)) - Math.atan2(P.GOAL.centreY - P.GOAL.halfWidth - from.y, Math.abs(gx - from.x)));
    const blockers = inTheWay(teams[other(side)].pitch.filter((p) => p.position !== 'GK'), from, { x: gx, y: 34 }, false).length;
    let value = Math.min(X.most, wide / X.angle * Math.exp(-range / X.falloff));
    if (alone && range < 12) value = clamp(value, ...X.alone);
    value = range > 25 ? clamp(value, ...X.far) : value - blockers * X.blocker;
    return clamp(value, 0.01, 0.9);
  }

  // A defender close to the path gets something on it: it stops, goes behind, or only changes direction
  function block(sh, b) {
    for (const p of teams[other(sh.side)].pitch) {
      if (p.position === 'GK' || sh.passed.has(p.id) || dist(p, b) > PLAY.block.reach) continue;
      sh.passed.add(p.id);
      if (!rng.chance(clamp(PLAY.block.chance + (skill(p, 'positioning', 'tackling') - 60) / 250, 0.05, 0.6))) continue;
      if (!sh.turned && rng.chance(PLAY.block.deflect)) { sh.turned = true; b.vy += rng.range(-5, 5); return undefined; }
      if (sh.log) sh.log.result = 'BLOCKED';
      tally(p, 'blocks');
      emit('BLOCK', p.side, p);
      S.moment = { type: 'BLOCK', tick: S.tick, playerId: p.id };
      S.lastPass = null;
      if (upfieldOf(sh.side, b.x) > 84 && rng.chance(PLAY.block.corner)) {
        emit('CORNER_AWARDED', sh.side, sh.shooter);
        return setPiece('CORNER', sh.side, { x: goalX(sh.side), y: b.y < 34 ? 0 : 68 });
      }
      return scramble({ x: b.x - dir(sh.side) * rng.range(2, 7), y: b.y + rng.range(-6, 6) }, p.side, 0.6);
    }
    return undefined;
  }

  // Over the goal line off an attacker: the defenders start again with a goal kick
  function behind(side) {
    if (S.phase === 'PENALTIES') return undefined;
    emit('GOAL_KICK', side, keeperOf(side));
    setPiece('GOAL_KICK', side, toPitch(side, 6, S.ball.y < 34 ? 27 : 41));
    stopClock('BEHIND');
    return true;
  }

  const DRAMA = PLAY.drama;
  // The goalkeeper is beaten, and a man on the line does the only thing left to him: he uses his hands.
  // Sent off, and a penalty. Sometimes it is worth it.
  function handOnTheLine(sh, hit) {
    const side = other(sh.side), line = { x: goalX(sh.side), y: hit.y }, man = teams[side].pitch.filter((p) => p.position !== 'GK' && up(p)).reduce((best, p) => (!best || dist(p, line) < dist(best, line) ? p : best), null);
    if (!man || dist(man, line) > DRAMA.lineReach || S.phase === 'VAR_CHECK') return false;
    const lead = S.score[side] - S.score[sh.side], matters = minute() >= 85 && (lead === 0 || lead === 1);
    if (!rng.chance((matters ? DRAMA.lineHandLate : DRAMA.lineHand) * (0.5 + (man.attrs.aggression ?? 50) / 100))) return false;
    Object.assign(man, { x: line.x - dir(sh.side) * 0.6, y: clamp(line.y, 30.6, 37.4) });
    if (sh.log) Object.assign(sh.log, { result: 'BLOCKED', hitY: null, hitZ: null });
    emit('HANDBALL', side, man, { late: matters, x: cm(man.x), y: cm(man.y) });
    S.stats[side].fouls += 1;
    sendOff(man, 'GOAL_HAND');
    emit('PENALTY_AWARDED', sh.side, sh.shooter, { hand: true });
    announceTaker(sh.side, penaltyTaker(sh.side));
    setPiece('PENALTY', sh.side, { x: goalX(sh.side) - 11 * dir(sh.side), y: 34 }, PENALTY_WAIT);
    S.pause = Math.max(S.pause, 150);
    return true;
  }

  function flyShot() {
    const sh = S.shot, b = S.ball, px = b.x, py = b.y, pz = b.z, gx = goalX(sh.side);
    P.stepBall(b);
    if (sh.wall && !sh.wall.done && (px - sh.wall.x) * (b.x - sh.wall.x) <= 0) {
      sh.wall.done = true;
      if (Math.abs(b.y - sh.wall.y) < sh.wall.half && b.z < 2 && rng.chance(0.8)) {
        if (sh.log) sh.log.result = 'BLOCKED';
        emit('WALL_BLOCK', other(sh.side), null);
        return giveBall(nearest(other(sh.side), b));
      }
    }
    if ((px - gx) * (b.x - gx) > 0 && b.t < 4) { // still in flight
      return sh.kind === 'OPEN' && b.z < PLAY.block.height && Math.abs(b.x - gx) > 1 ? block(sh, b) : undefined;
    }
    const f = b.x === px ? 0 : clamp((gx - px) / (b.x - px), 0, 1);
    const hit = { y: py + (b.y - py) * f, z: pz + (b.z - pz) * f };
    // As the shooter sees the goal: metres right of the middle, and height
    if (sh.log && b.t < 4) Object.assign(sh.log, { hitY: cm(sh.side === 'home' ? hit.y - 34 : 34 - hit.y), hitZ: cm(Math.max(0, hit.z)) });
    const defending = other(sh.side);
    const inShootout = S.phase === 'PENALTIES';
    const restart = () => (inShootout ? shootoutKick(sh.side, false) : setPiece('GOAL_KICK', defending, toPitch(defending, 6, 34), 70)); // he holds it until they are all back in their places
    // The frame of the goal: a miss by the width of a hand comes back off it
    const [beside, above] = DRAMA.post, wide = Math.abs(hit.y - 34) - P.GOAL.halfWidth, over = hit.z - P.GOAL.height;
    if (b.t < 4 && !inShootout && !P.onTarget(hit) && wide < beside && over < above) {
      if (sh.log) sh.log.result = 'POST';
      emit('WOODWORK', sh.side, sh.shooter, { bar: over > 0 });
      S.lastPass = null;
      if (rng.chance(DRAMA.postRebound)) return scramble({ x: goalX(sh.side) - dir(sh.side) * rng.range(5, 11), y: clamp(hit.y + rng.range(-7, 7), 20, 48) }, sh.side, 0.45);
      return behind(defending) ?? restart();
    }
    if (b.t >= 4 || !P.onTarget(hit)) { if (sh.log?.quality > 0.2 && sh.kind === 'OPEN') tally(sh.shooter, 'bigMisses'); emit('MISS', sh.side, sh.shooter); return behind(defending) ?? restart(); }
    if (!inShootout) { S.stats[sh.side].onTarget += 1; tally(sh.shooter, 'onTarget'); }

    // Harder to save: corners, pace and movement. Keeper skill and tweaks matter.
    const corner = Math.abs(hit.y - 34) / P.GOAL.halfWidth * 0.3 + hit.z / P.GOAL.height * 0.12;
    const pace = (Math.hypot(b.vx, b.vy) - 20) / 100;
    const odd = sh.style === 'KNUCKLEBALL' ? 0.08 : sh.style === 'TRIVELA' ? 0.05 : 0;
    let save = TUNE.saveBase + weather.saving - corner - pace - odd + (sh.kind === 'FREE_KICK' ? 0.12 : 0) + (skill(sh.keeper, 'reflexes', 'handling') - 55) / 150;
    if (sh.kind === 'PENALTY') save -= TUNE.penaltySaveReduction;
    if (sh.alone) save += PLAY.sweep.oneOnOne;
    if (dist(sh.keeper, { x: gx, y: 34 }) > 25) save = 0; // he went up for a corner, and the goal is empty
    if (sh.turned) save -= 0.15; // it changed direction on the way
    if (rng.chance(clamp(save * mods(defending).keeper, 0.05, 0.95))) {
      if (sh.log) { sh.log.result = 'SAVED'; tally(sh.keeper, 'saves'); }
      emit('SAVE', defending, sh.keeper);
      S.moment = { type: 'SAVE', tick: S.tick, playerId: sh.keeper.id };
      if (sh.kind === 'PENALTY' && !inShootout && canCheck() && rng.chance(MISSED.keeperOffLine)) {
        check('retake', true, { reason: 'KEEPER_OFF_LINE', way: 'FACT', playerId: sh.keeper.id });
        announceTaker(sh.side, penaltyTaker(sh.side));
        return setPiece('PENALTY', sh.side, { x: goalX(sh.side) - 11 * dir(sh.side), y: 34 }, PENALTY_WAIT);
      }
      if (!inShootout && rng.chance(TUNE.cornerRate)) {
        const spot = { x: goalX(sh.side), y: hit.y < 34 ? 0 : 68 };
        emit('CORNER_AWARDED', sh.side, sh.shooter);
        return setPiece('CORNER', sh.side, spot);
      }
      // A hard or wet ball is not always held, and somebody has to get to it first
      if (!inShootout && sh.kind === 'OPEN' && rng.chance(clamp(PLAY.spill.base + weather.spill + mud('spill') + pace * 0.5 - (skill(sh.keeper, 'handling') - 60) / 500, 0.02, 0.3))) {
        emit('REBOUND', sh.side, null);
        const wide = clamp((skill(sh.keeper, 'handling', 'reflexes') - 50) / 40, 0, 1); // a good keeper pushes it to the side, not back in front of goal
        const spot = { x: goalX(sh.side) - dir(sh.side) * rng.range(3, 7), y: clamp(hit.y + rng.range(-5, 5) + Math.sign(hit.y - 34) * wide * 8, 16, 52) };
        S.lastPass = null;
        return scramble(spot, sh.side, PLAY.spill.attacker - wide * 0.15);
      }
      return restart();
    }
    if (inShootout) return shootoutKick(sh.side, true);
    if (sh.kind !== 'PENALTY' && handOnTheLine(sh, hit)) return undefined;
    S.stops += CFG.stoppage.goal;
    // A goal at the very end that wins it or saves it is celebrated by the whole team
    const lead = S.score[sh.side] - S.score[defending], late = minute() >= 85 ? { 0: 'WINNER', [-1]: 'EQUALISER' }[lead] : undefined;
    emit('GOAL', sh.side, sh.shooter, { kind: sh.kind, style: sh.style, ...(late && { late }), ...(sh.header && { header: true }), ...(sh.turned && { deflected: true }) });
    const bare = !sh.shooter.yellow && rng.chance(late ? DRAMA.shirtOffLate : DRAMA.shirtOff);
    S.score[sh.side] += 1;
    if (sh.kind === 'FREE_KICK') S.stats[sh.side].freeKickGoals += 1;
    if (reviewGoal(sh.side, sh.kind)) {
      S.score[sh.side] -= 1;
      if (sh.kind === 'FREE_KICK') S.stats[sh.side].freeKickGoals -= 1;
      emit('GOAL_DISALLOWED', sh.side, sh.shooter);
      return restart();
    }
    sh.log.result = 'GOAL';
    tally(sh.shooter, 'goals');
    for (const p of teams[defending].pitch) tally(p, 'conceded');
    // The man who gave the ball away near his own goal a few seconds before
    const gift = losses.findLast((x) => x.side === defending && S.tick - x.tick < 8 * HZ && x.x < 45 && x.reason !== 'OFFSIDE');
    if (gift && sh.kind === 'OPEN') tally(teams[defending].pitch.find((p) => p.id === gift.playerId), 'errors');
    for (const p of teams[sh.side].pitch) shift(p, FOCUS.events.teamGoal);
    if (S.lastPass?.toId === sh.shooter.id && sh.kind === 'OPEN') {
      const maker = teams[sh.side].pitch.find((p) => p.id === S.lastPass.fromId);
      if (maker) { tally(maker, 'assists'); emit('ASSIST', sh.side, maker, { goalBy: sh.shooter.id }); }
    }
    kickOff(defending);
    S.pause = (late ? CFG.lateGoalPauseSeconds : CFG.goalPauseSeconds) * HZ;
    if (bare) { events.findLast((e) => e.type === 'GOAL').detail.bare = true; book(sh.shooter, 'SHIRT_OFF'); } // the clock waits while they celebrate and walk back
    return undefined;
  }

  // --- shootout ------------------------------------------------------------
  function startShootout() {
    S.phase = 'PENALTIES';
    S.minuteMark = setup.penaltiesOnly ? 0 : 120;
    const first = init.chance(0.5) ? 'home' : 'away';
    S.pens = { home: 0, away: 0, taken: { home: 0, away: 0 }, next: first, winner: null };
    emit('PENALTIES', null, null, { first });
    nextKick();
  }

  function nextKick() {
    const side = S.pens.next;
    announceTaker(side, shootoutTaker(side));
    setPiece('SHOOTOUT', side, { x: goalX(side) - 11 * dir(side), y: 34 }, SHOOTOUT.secondsPerKick * HZ);
  }

  function shootoutKick(side, scored) {
    const p = S.pens;
    p.taken[side] += 1;
    if (scored) p[side] += 1;
    emit(scored ? 'SHOOTOUT_GOAL' : 'SHOOTOUT_MISS', side, S.shot.shooter, { home: p.home, away: p.away });
    S.shot = null;
    const left = (s) => Math.max(0, SHOOTOUT.kicks - p.taken[s]);
    const level = p.taken.home === p.taken.away;
    if (p.home > p.away + left('away') && (left('away') > 0 || level)) p.winner = 'home';
    else if (p.away > p.home + left('home') && (left('home') > 0 || level)) p.winner = 'away';
    if (p.winner) return finish();
    p.next = other(side);
    return nextKick();
  }

  function finish() {
    S.phase = 'FULL_TIME';
    S.dead = null; S.shot = null; S.owner = null; S.pass = null;
    emit('FULL_TIME', null, null);
  }

  // --- open play ----------------------------------------------------------
  function sendOff(player, reason) {
    const t = teams[player.side];
    t.pitch = t.pitch.filter((p) => p !== player);
    S.stats[player.side].reds += 1;
    tally(player, 'reds');
    S.stops += CFG.stoppage.card;
    for (const p of t.pitch) shift(p, FOCUS.events.teamRed);
    emit('RED_CARD', player.side, player, { reason });
    coverGap(player);
  }

  // Ten men leave no hole. A midfielder drops in for a defender; for anyone else the others close up in the middle.
  function coverGap(gone) {
    const t = teams[gone.side], out = gone.slotPositionOop;
    t.short = true;
    if (gone.position === 'GK' || !['CB', 'FB'].includes(out)) {
      const mids = t.pitch.filter((p) => ['DM', 'CM', 'AM', 'W'].includes(p.slotPositionOop)).sort((a, b) => a.baseOop.y - b.baseOop.y || String(a.id).localeCompare(String(b.id)));
      if (gone.position !== 'GK') mids.forEach((p, i) => { p.baseOop = { x: Math.min(p.baseOop.x, 45), y: 34 + ((i + 1) / (mids.length + 1) - 0.5) * 52 }; });
      return;
    }
    const near = (p) => Math.abs(p.baseOop.y - gone.baseOop.y);
    const cover = ['DM', 'CM', 'AM', 'W'].map((place) => t.pitch.filter((p) => p.slotPositionOop === place).sort((a, b) => near(a) - near(b) || String(a.id).localeCompare(String(b.id)))[0]).find(Boolean);
    if (!cover) return;
    takePlace(cover, { ...placeOf(gone), individualInstructions: [] });
    emit('COVER', gone.side, cover, { out: gone.id, place: out });
  }

  function book(player, reason) {
    if (player.yellow) return review('secondYellow') ? undefined : sendOff(player, 'SECOND_YELLOW');
    player.yellow = true;
    S.stops += CFG.stoppage.card;
    S.stats[player.side].yellows += 1;
    tally(player, 'yellows');
    return emit('YELLOW_CARD', player.side, player, { reason });
  }

  // Pushing and shouting around the place of the foul. The two hottest heads see a yellow card, if they have none yet.
  function scuffle(tackler, victim) {
    const near = (side) => teams[side].pitch.filter((p) => p !== tackler && p !== victim && p.position !== 'GK').sort((a, b) => dist(a, victim) - dist(b, victim) || String(a.id).localeCompare(String(b.id))).slice(0, 4);
    const groups = { home: near('home').map((p) => p.id), away: near('away').map((p) => p.id) };
    emit('SCUFFLE', victim.side, victim, { groups, x: cm(victim.x), y: cm(victim.y) });
    for (const side of SIDES) {
      const hot = near(side).filter((p) => !p.yellow).sort((a, b) => (b.attrs.aggression ?? 50) - (a.attrs.aggression ?? 50))[0];
      if (hot) book(hot, 'SCUFFLE');
    }
    return PLAY.drama.scuffleTicks;
  }

  // The referee showed it to the wrong man, and the VAR tells him who it was
  function mistaken(player) {
    if (!canCheck() || !rng.chance(MISSED.wrongPlayer)) return;
    const wrong = teams[player.side].pitch.filter((p) => p !== player && p.position !== 'GK').sort((a, b) => dist(a, player) - dist(b, player) || String(a.id).localeCompare(String(b.id)))[0];
    if (wrong) check('identity', true, { reason: 'WRONG_PLAYER', way: 'FACT', playerId: player.id, wrongId: wrong.id });
  }

  function foul(tackler, victim) {
    const side = victim.side, spot = { x: victim.x, y: victim.y };
    const deep = 16.5 - Math.abs(goalX(side) - spot.x), inBox = deep > 0 && Math.abs(spot.y - 34) < 20.16; // metres inside the box
    const edge = Math.abs(deep) < MISSED.boxEdgeMetres && Math.abs(spot.y - 34) < 20.16;
    // Close to the line he may give the wrong one of the two, and in the crowded box he may see nothing at all
    const ahead = teams[tackler.side].pitch.filter((p) => p.position !== 'GK' && upfieldOf(side, p.x) > upfieldOf(side, victim.x)).length;
    // He lets it go on when the side with the ball is on its way to goal, and shows the card at the next stop
    if (!inBox && upfieldOf(side, victim.x) > PLAY.advantage.from && ahead <= 5 && !S.advantage && tackler.position !== 'GK' && rng.chance(PLAY.advantage.chance)) {
      S.stats[tackler.side].fouls += 1;
      tally(tackler, 'fouls');
      tackler.foulCount = (tackler.foulCount ?? 0) + 1;
      S.advantage = { side, spot, until: S.tick + PLAY.advantage.seconds * HZ };
      emit('ADVANTAGE', side, victim, { foulBy: tackler.id });
      if (rng.chance(0.11) || ahead < 2) S.toBook.push([tackler, tackler.foulCount >= 3 ? 'REPEATED' : 'TACTICAL']);
      return hurt(victim, PLAY.knock.foul);
    }
    const wrongSpot = edge && canCheck() && rng.chance(MISSED.boxEdge), unseen = inBox && !wrongSpot && canCheck() && rng.chance(MISSED.boxFoul);
    S.stats[tackler.side].fouls += 1;
    tally(tackler, 'fouls');
    tackler.foulCount = (tackler.foulCount ?? 0) + 1;
    if (unseen) check('penalty', true, { reason: 'FOUL_MISSED', way: 'MONITOR', given: true });
    // How it was done: it decides how the other one falls
    const elbow = !!tackler.position && tackler.position !== 'GK' && rng.chance(DRAMA.elbow * (0.4 + (tackler.attrs.aggression ?? 50) / 80) * (S.score[tackler.side] < S.score[side] ? 1.5 : 1));
    const how = elbow ? 'ELBOW' : ['TRIP', 'SLIDE', 'SHIRT', 'PUSH', 'KNEE'][Math.floor(rng.range(0, 5))];
    emit('FOUL', tackler.side, tackler, { victimId: victim.id, how, down: 24 });
    S.stops += CFG.stoppage.foul;
    const told = events.at(-1), lead = S.score[side] - S.score[tackler.side];
    // How long he stays down: a push is nothing, a hard tackle hurts, and a side protecting a lead is in no hurry
    const lies = (hard) => {
      const slow = lead > 0 && (mods(side).timeWasting || (lead === 1 && minute() >= 82)) ? CFG.down.wasting : 1;
      if (brawl) S.pause = Math.max(S.pause, brawl);
      told.detail.down = Math.round(downTicks(hard ? CFG.down.hard : CFG.down.light, victim, victim.fatigue) * slow);
      victim.downUntil = S.tick + told.detail.down;
      tackler.downUntil = S.tick + 15;
      S.pause = Math.max(S.pause, told.detail.down + 40);
    };
    const hard = elbow || rng.chance(0.15), carded = () => hard || events.some((e) => e.seq > told.seq && /_CARD$/.test(e.type));
    // The last man, in front of goal: sent off, or only booked if he tried for the ball in the box and gave a penalty
    const up = (p) => (side === 'home' ? p.x : 105 - p.x), clear = 105 - up(victim) < 28 && Math.abs(victim.y - 34) < 14
      && !teams[tackler.side].pitch.some((p) => p !== tackler && p.position !== 'GK' && up(p) > up(victim) - 0.5);
    // Keepers are never sent off in this prototype
    if (tackler.position !== 'GK') {
      const serious = !elbow && rng.chance(0.005);
      if (elbow) sendOff(tackler, 'ELBOW');
      else {
      // Stopping a fast attack with nobody behind him is always a card
      const stopped = up(victim) > 50 && ahead < 2, booked = rng.chance(0.11 * (tackler.side === 'home' ? 1 - (1 - PLAY.home.cards) * homeEdge : 1)) || stopped;
      if (serious) { if (review('straightRed')) book(tackler, 'RECKLESS'); else sendOff(tackler, 'SERIOUS'); }
      else if (clear && !inBox) { mistaken(tackler); sendOff(tackler, 'LAST_MAN'); }
      else if (clear || booked) { mistaken(tackler); book(tackler, clear ? 'LAST_MAN' : !stopped && tackler.foulCount >= 3 ? 'REPEATED' : ahead <= 4 ? 'TACTICAL' : 'RECKLESS'); }
      }
    }
    // Tempers: both sides run together, and one of each is booked
    const brawl = S.phase !== 'VAR_CHECK' && rng.chance(carded() && hard ? DRAMA.scuffle : DRAMA.scuffleFoul) ? scuffle(tackler, victim) : 0;
    if (inBox) {
      if (wrongSpot && S.phase !== 'VAR_CHECK') check('penalty', true, { reason: 'INSIDE_BOX', way: 'FACT', given: true });
      emit('PENALTY_AWARDED', side, victim);
      // Only one check can run at a time
      if (review('penalty')) {
        emit('PENALTY_OVERTURNED', side, victim);
        return setPiece('GOAL_KICK', tackler.side, toPitch(tackler.side, 6, 34));
      }
      announceTaker(side, penaltyTaker(side));
      setPiece('PENALTY', side, { x: goalX(side) - 11 * dir(side), y: 34 }, PENALTY_WAIT);
      return lies(carded());
    }
    if (wrongSpot && canCheck()) {
      emit('PENALTY_AWARDED', side, victim);
      check('penalty', true, { reason: 'OUTSIDE_BOX', way: 'FACT' });
      emit('PENALTY_OVERTURNED', side, victim);
    }
    setPiece('FREE_KICK', side, spot);
    lies(carded());
    if (carded() && !hard) S.pause = Math.max(S.pause, CFG.stopTicks.CARD);
    return hurt(victim, PLAY.knock.foul);
  }

  // A knock: he plays on, slower. A bad one: the match stops, and he has to come off.
  function hurt(p, chance) {
    if (p.position === 'GK' || p.knock || S.hurt || !rng.chance(chance * (p.fatigue > 0.6 ? PLAY.knock.tired : 1))) return;
    if (!rng.chance(PLAY.knock.bad)) { p.knock = true; emit('KNOCK', p.side, p); return; }
    p.knock = true;
    S.stops += CFG.stoppage.injury;
    emit('INJURY', p.side, p);
    if (!S.dead) setPiece('DROP_BALL', p.side, { x: clamp(p.x, 3, 102), y: clamp(p.y, 3, 65) });
    S.dead.at = Math.max(S.dead.at, S.tick + PLAY.knock.waitSeconds * HZ);
    S.hurt = { id: p.id, side: p.side, until: S.dead.at - 10 };
  }
  // The manager has a few seconds to choose who comes on. After that the best man for the place does.
  function treat() {
    const { id, side, until } = S.hurt, t = teams[side], p = t.pitch.find((x) => x.id === id);
    if (!p) { S.hurt = null; return; }
    if (S.tick < until) return;
    S.hurt = null;
    const worth = (q) => q.ovr * (1 - familiarity(q.position, p.slotPositionIp).penaltyPercent / 100);
    const on = t.subsUsed < CFG.maxSubs ? t.bench.filter((q) => q.position !== 'GK').sort((a, b) => worth(b) - worth(a) || String(a.id).localeCompare(String(b.id)))[0] : null;
    if (on) { apply({ side, command: { type: 'SUB', out: p.id, in: on.id } }); return; }
    t.pitch = t.pitch.filter((x) => x !== p);
    emit('OFF_HURT', side, p);
    coverGap(p);
  }

  const PENALTY_WAIT = 4 * HZ; // time to place the ball, and for the managers to see the taker's record
  const strongest = (side, ...n) => teams[side].pitch.filter((p) => p.position !== 'GK').reduce((a, p) => (!a || skill(p, ...n) > skill(a, ...n) ? p : a), null);
  const penaltyTaker = (side) => chosenTaker(side, 'penalty') ?? bestArchetype(side, teams[side].setPiecePlan.penaltyTaker) ?? strongest(side, 'shooting', 'decisions');
  const announceTaker = (side, taker) => { if (taker) emit('PENALTY_READY', side, taker, { keeperId: keeperOf(other(side))?.id ?? null }); };
  function shootoutTaker(side) {
    const squad = teams[side].pitch;
    const preferred = chosenTaker(side, 'penalty') ?? bestArchetype(side, teams[side].setPiecePlan.penaltyTaker);
    const order = [...squad].sort((a, b) => {
      const keeper = Number(a.position === 'GK') - Number(b.position === 'GK');
      if (keeper) return keeper;
      if (a === b) return 0;
      if (a === preferred) return -1;
      if (b === preferred) return 1;
      return skill(b, 'shooting', 'decisions') - skill(a, 'shooting', 'decisions')
        || String(a.id).localeCompare(String(b.id));
    });
    return order[S.pens.taken[side] % order.length];
  }

  // Who will take it, so he can walk to the ball before the kick
  function takerOf({ kind, side, spot }) {
    if (kind === 'SHOOTOUT') return shootoutTaker(side);
    if (kind === 'CORNER') return chosenTaker(side, 'corner') ?? bestArchetype(side, teams[side].setPiecePlan.cornerTaker) ?? nearest(side, spot);
    if (kind === 'PENALTY') return penaltyTaker(side);
    if (kind === 'GOAL_KICK') return keeperOf(side);
    if (kind === 'FREE_KICK') return chosenTaker(side, 'freeKick') ?? bestArchetype(side, teams[side].setPiecePlan.freeKickTaker) ?? strongest(side, 'shooting', 'technique');
    return nearest(side, spot);
  }

  function takeSetPiece() {
    const { kind, side, spot } = S.dead;
    if (S.dead.tooLong) { // five seconds are over: the ball goes to the other side
      emit('COUNTDOWN_OVER', other(side), null, { kind });
      if (kind === 'THROW_IN') return setPiece('THROW_IN', other(side), spot, 24);
      emit('CORNER_AWARDED', other(side), null);
      return setPiece('CORNER', other(side), { x: goalX(other(side)), y: spot.y < 34 ? 0 : 68 });
    }
    const squad = teams[side].pitch;
    const best = (...n) => squad.filter((p) => p.position !== 'GK').reduce((a, p) => (!a || skill(p, ...n) > skill(a, ...n) ? p : a), null);
    let taker;
    if (kind === 'SHOOTOUT') {
      taker = shootoutTaker(side);
      Object.assign(taker, spot);
      return shoot(taker, 'PENALTY');
    }
    if (kind === 'CORNER') {
      const attackers = teams[side].pitch.filter((p) => upfieldOf(side, p.x) > 75), defenders = teams[other(side)].pitch.filter((p) => upfieldOf(side, p.x) > 75);
      taker = chosenTaker(side, 'corner') ?? bestArchetype(side, teams[side].setPiecePlan.cornerTaker);
      const plan = cornerPlan(side), against = cornerDefence(other(side));
      const focus = mods(side).boxAttackFocus ?? plan.aim; // a touchline shout overrides the plan
      const aimedAtPost = focus === 'NEAR_POST' || focus === 'FAR_POST';
      const targetArchetype = focus === 'LATE_RUNS' ? 'EDGE_OF_BOX' : 'AERIAL_THREAT';
      const target = bestArchetype(side, targetArchetype, [taker]);
      if (!taker || !target) return giveBall(nearest(side, spot));
      Object.assign(taker, spot);
      const localY = side === 'home' ? spot.y : 68 - spot.y;
      const targetY = focus === 'CENTRAL' ? 34
        : focus === 'NEAR_POST' ? (localY < 34 ? 27 : 41)
          : focus === 'FAR_POST' ? (localY < 34 ? 41 : 27) : (localY < 34 ? 27 : 41);
      const drop = toPitch(side, targetArchetype === 'EDGE_OF_BOX' ? 86 : 95, targetY);
      // The ball is in the air for a good second. What comes of it is decided now and seen when it arrives.
      const swing = (receiver, then) => {
        S.dead = null; S.owner = null;
        const ticks = 24;
        S.pass = { side, fromPlayerId: taker.id, targetPlayerId: receiver.id, to: receiver, out: null, length: dist(spot, drop), ticks, left: ticks, from: { ...spot }, drop, then };
      };
      const defensiveTarget = bestArchetype(other(side), 'AERIAL_THREAT');
      // Winning the ball: outswingers and extra bodies help; zones guard the middle, player marking guards the posts
      const winning = (plan.delivery === 'OUTSWINGER' ? 0.05 : 0)
        + ({ STAY_HIGH: 0.05, DEFEND_TRANSITION: -0.05 }[plan.commitment] ?? 0)
        + ({ ZONAL: aimedAtPost ? 0.04 : -0.06, PLAYER: aimedAtPost ? -0.04 : 0.06 }[against.marking] ?? 0)
        + ({ DEFEND_BOX: -0.06, COUNTER: 0.05 }[against.commitment] ?? 0)
        + ({ NEAR: 0.015, BOTH: 0.03 }[against.posts] ?? 0);
      // Then hitting the target: men on the posts take shots off the line
      const guarded = against.posts === 'BOTH' ? aimedAtPost : against.posts === 'NEAR' && focus === 'NEAR_POST';
      const finishing = (plan.delivery === 'OUTSWINGER' ? 0.9 : 1) * (guarded ? 0.8 : 1);
      const keeper = keeperOf(other(side)), brave = keeper.roleOop === 'GK_SWEEPER' ? 0.05 : 0;
      if (targetArchetype !== 'EDGE_OF_BOX' && rng.chance(clamp(PLAY.claim + brave + (skill(keeper, 'handling', 'positioning') - 60) / 250, 0.03, 0.35))) {
        const held = rng.chance(0.7);
        emit('CORNER_TAKEN', side, taker, { targetId: keeper.id, targetArchetype, assignedAttackers: attackers.length, assignedDefenders: defenders.length });
        emit('CLAIM', keeper.side, keeper, { held });
        const away = toPitch(side, rng.range(76, 84), 34 + rng.range(-16, 16));
        return swing(keeper, () => {
          S.moment = { type: held ? 'CLAIM' : 'PUNCH', tick: S.tick, playerId: keeper.id };
          return held ? giveBall(keeper, 24) : scramble(away, keeper.side, 0.6);
        });
      }
      const success = clamp(0.58 + winning + (skill(taker, 'crossing', 'passing') - skill(defensiveTarget ?? target, 'aerial', 'strength')) / 300, 0.25, 0.82);
      const attackerWins = rng.chance(success);
      // With two men left up, half the clearances find one of them
      const clearance = against.commitment === 'COUNTER' && rng.chance(0.5) ? nearest(other(side), toPitch(other(side), 50, 34)) : nearest(other(side), target);
      const header = attackerWins && rng.chance(TUNE.cornerHeaderChance * finishing);
      const receiver = header ? target : clearance;
      emit('CORNER_TAKEN', side, taker, {
        targetId: receiver.id,
        targetArchetype,
        assignedAttackers: attackers.length,
        assignedDefenders: defenders.length,
      });
      return swing(receiver, () => {
        S.moment = { type: 'HEADER', tick: S.tick, playerId: receiver.id };
        if (!header) return giveBall(clearance, 6);
        Object.assign(S.ball, { x: target.x, y: target.y, z: 0 });
        return shoot(target, 'OPEN', { header: true });
      });
    }
    if (kind === 'PENALTY') taker = penaltyTaker(side);
    else if (kind === 'GOAL_KICK') taker = keeperOf(side);
    else if (kind === 'FREE_KICK') taker = chosenTaker(side, 'freeKick') ?? bestArchetype(side, teams[side].setPiecePlan.freeKickTaker) ?? best('shooting', 'technique');
    else taker = S.dead.taker && squad.includes(S.dead.taker) ? S.dead.taker : nearest(side, spot);
    Object.assign(taker, spot);
    S.fromGoalKick = kind === 'GOAL_KICK';
    S.throwIn = kind === 'THROW_IN' ? taker : null;
    const range = Math.hypot(goalX(side) - spot.x, spot.y - 34);
    if (kind === 'PENALTY' || (kind === 'FREE_KICK' && range < 32)) return shoot(taker, kind);
    const thrown = S.throwIn;
    giveBall(taker, 4);
    S.throwIn = thrown;
    return undefined;
  }

  const SENSE = PLAY.sense, SPACING = PLAY.shape;
  // What he sees when he looks up at the goal: how good the chance is, and whether anyone stands in the way
  function sight(p) {
    const side = p.side, gx = goalX(side), range = Math.hypot(gx - p.x, p.y - 34), angle = Math.abs(p.y - 34) / Math.max(range, 1), X = config.match.chanceQuality;
    let inWay = 0, pressed = false;
    if (range < 34) for (const f of teams[other(side)].pitch) {
      if (f.position === 'GK' || !up(f)) continue;
      const ahead = (f.x - p.x) * dir(side), far = dist(f, p);
      if (far < SENSE.pressed) pressed = true;
      if (ahead > 0 && far < range && Math.abs((f.y - p.y) - (34 - p.y) * (f.x - p.x) / ((gx - p.x) || 1)) < SENSE.lane) inWay += 1;
    }
    return { range, inWay, pressed, clear: !inWay && !pressed && angle < 0.8, value: X.close * Math.exp(-range / X.falloff) * (1 - X.angle * angle) * (inWay ? 0.5 / inWay : 1) * (pressed ? 0.75 : 1) };
  }
  // Clear in front of goal he shoots, unless a friend has an even better place and he is good enough to see him
  function takeChance(p) {
    const see = sight(p);
    // The goalkeeper is on his way out: now or never
    const keeper = keeperOf(other(p.side)), rushed = keeper && keeper.rush >= S.tick - 1 && dist(keeper, p) < 7;
    if (rushed && see.range < 30 && !see.inWay && rng.chance(SENSE.beforeKeeper)) { shoot(p, 'OPEN'); return true; }
    if (!see.clear || see.range > SENSE.farRange) return false;
    if (see.range > SENSE.clearRange) return S.tick >= S.decideAt && rng.chance(SENSE.farShot) ? (shoot(p, 'OPEN'), true) : false;
    if (S.decideAt > S.tick + 3) S.decideAt = S.tick + 3; // no time to think
    if (S.tick < S.decideAt) return false;
    const line = offsideLine(p.side, p.x).x;
    const friend = teams[p.side].pitch.filter((q) => q !== p && q.position !== 'GK' && dist(p, q) < 22 && dist(p, q) > 3 && upfieldOf(p.side, q.x) <= line).map((q) => ({ q, s: sight(q) })).filter((x) => x.s.clear && x.s.value > see.value * SENSE.square).sort((a, b) => b.s.value - a.s.value)[0];
    if (friend && !inTheWay(teams[other(p.side)].pitch.filter((f) => f.position !== 'GK' && up(f)), p, friend.q, false).length && rng.chance(SENSE.squareChance * skill(p, 'decisions') / 70)) { passBall(p, friend.q); return true; }
    if (rng.chance(SENSE.clearShot)) { shoot(p, 'OPEN'); return true; }
    return false;
  }

  function passBall(from, chosen = null) {
    const side = from.side, foes = teams[other(side)].pitch, m = mods(side);
    const traits = new Set(from.traits);
    const ip = teams[side].instructions.inPossession;
    const isKeeperDistribution = from.position === 'GK';
    const gkRange = m.buildFromBack || ip.gkDistribution === 'SHORT' ? 24
      : ip.gkDistribution === 'LONG' ? 68 : 45;
    const thrown = S.throwIn === from, longThrow = thrown && upfieldOf(side, from.x) > 75 && (from.attrs.strength ?? from.ovr) >= 72;
    S.throwIn = null;
    // The keeper looks up first: a defender with an opponent close by is no use to him, and with none free it goes long
    const free = (p) => !foes.some((f) => f.position !== 'GK' && dist(f, p) < SENSE.goalKickSpace);
    // A defender in trouble near his own goal does not play about with it either
    const chased = !isKeeperDistribution && !thrown && upfieldOf(side, from.x) < SENSE.ownThird && foes.some((f) => f.position !== 'GK' && up(f) && dist(f, from) < SENSE.danger);
    const noShort = (isKeeperDistribution || chased) && !teams[side].pitch.some((p) => ['CB', 'FB', 'DM'].includes(p.slotPositionIp) && p !== from && dist(p, from) < 34 && free(p) && !inTheWay(foes.filter((f) => f.position !== 'GK' && up(f)), from, p, dist(p, from) >= 24).length);
    const maxRange = thrown ? (longThrow ? 32 : 15) : noShort ? 68 : isKeeperDistribution ? gkRange : 45 * m.passRange * (from.individualInstructions.includes('PASS_SHORTER') ? 1 - 0.2 * m.adherence : 1);
    let candidates = teams[side].pitch.filter((p) => p !== from && dist(p, from) < maxRange);
    if (!candidates.length && thrown) candidates = [nearest(side, from, from)];
    const localY = (p) => side === 'home' ? p.y : 68 - p.y;
    const wideOrigin = Math.abs(localY(from) - 34) > 16;
    // Nobody is offside from a goal kick. The passer sees most men who are too far up, not all
    const line = thrown || (S.fromGoalKick && isKeeperDistribution) ? null : offsideLine(side, from.x);
    S.fromGoalKick = false;
    const past = (p) => (line ? upfieldOf(side, p.x) - line.x : -99);
    const between = foes.filter((f) => f.position !== 'GK' && up(f)), upHere = upfieldOf(side, from.x), alone = !between.some((f) => dist(f, from) < 5);
    const crosses = ip.finalThird.includes('WHIPPED_CROSSES') || ip.finalThird.includes('EARLY_CROSSES');
    const options = candidates.map((p) => {
      const forward = (p.x - from.x) * dir(side);
      const length = dist(from, p);
      const open = Math.min(...foes.map((f) => dist(f, p)));
      const lane = localY(p), wide = Math.abs(lane - 34) / 34;
      let focus = 1;
      if (m.passingFocus === 'LEFT') focus += (34 - lane) / 120 * m.adherence;
      if (m.passingFocus === 'RIGHT') focus += (lane - 34) / 120 * m.adherence;
      if (m.passingFocus === 'CENTRE') focus += (1 - wide) * 0.35 * m.adherence;
      if (m.passingFocus === 'BOTH_FLANKS') focus += wide * 0.45 * m.adherence;
      let finalThird = 1;
      const centralBox = (side === 'home' ? p.x : 105 - p.x) > 68 && lane > 18 && lane < 50;
      if (crosses && wideOrigin && centralBox) finalThird += (ip.finalThird.includes('WHIPPED_CROSSES') ? 1.25 : 0.8) * m.adherence;
      if (ip.finalThird.includes('LOOK_FOR_OVERLAP') && p.slotPositionIp === 'FB' && forward > 0) finalThird += 0.55 * m.adherence;
      if (ip.finalThird.includes('THROUGH_BALLS') && forward > 0) {
        finalThird += (p.attrs.movement ?? p.ovr) / 180 * m.adherence * m.throughBallRisk;
      }
      if (forward > 0 && traits.has('TRIES_KILLER_BALLS')) finalThird += 0.12 * m.adherence;
      if (forward > 0 && p.traits.includes('BEATS_OFFSIDE_TRAP')) finalThird += 0.08 * m.adherence;
      if (crosses && centralBox && m.boxAttackFocus) {
        const postSide = Math.sign(localY(from) - 34) || 1;
        if (m.boxAttackFocus === 'NEAR_POST' && Math.sign(lane - 34) === postSide) finalThird += 0.35;
        if (m.boxAttackFocus === 'FAR_POST' && Math.sign(lane - 34) !== postSide) finalThird += 0.35;
        if (m.boxAttackFocus === 'CENTRAL') finalThird += (1 - wide) * 0.5;
        if (m.boxAttackFocus === 'LATE_RUNS') finalThird += (p.attrs.movement ?? p.ovr) / 150;
      }
      // From the byline: a low ball back to a free man, or a high one if he can win it in the air
      const byline = wideOrigin && upfieldOf(side, from.x) > 84;
      if (byline && open > 2.5 && upfieldOf(side, p.x) > 80 && upfieldOf(side, p.x) < upfieldOf(side, from.x) && Math.abs(lane - 34) < 14) finalThird *= PLAY.cross.cutBack;
      else if (byline && centralBox) {
        const tall = Math.max(...foes.filter((f) => f.position === 'CB').map((f) => f.attrs.aerial ?? f.ovr), 0);
        if ((p.attrs.aerial ?? p.ovr) < tall) finalThird *= 0.75;
      }
      // Good sense: not to a marked man, not through a man, and not back or sideways when the way forward is open
      let sense = open < 2.5 ? SENSE.marked : 1;
      if (!thrown && !(crosses && centralBox) && inTheWay(between, from, p, length >= 24).length) sense *= isKeeperDistribution ? 0.05 : SENSE.lane1;
      if (upHere > 60 && forward < 2 && alone && !byline) sense *= SENSE.backwards;
      if (upHere > 68) { const s = sight(p); if (s.clear && s.range < 20) sense *= 2.2; }
      if (upfieldOf(side, p.x) < SENSE.ownThird && open < 7) sense *= 0.3; // nobody plays a friend into trouble in front of his own goal
      const distribution = !isKeeperDistribution && !noShort ? 1 : noShort ? (length < 34 && !free(p) ? 0.1 : 0.6 + (p.attrs.aerial ?? p.ovr) / 100) : !free(p) ? 0.08 : p.slotPositionIp === 'CB' ? 1.6 : ip.gkDistribution === 'SHORT' ? 1 + (1 - length / 68) * 0.8
        : ip.gkDistribution === 'LONG' ? 1 + (length / 68) * 0.8 : 1;
      return {
        p,
        w: Math.max(0.05, (1 + forward / 15 + forward / 15 * (m.forwardBias + orderOf(from).forward + workOf(from, 'ip').forward)
          + Math.min(open, 10) / 5 + wide * m.flankBias) * focus * finalThird * distribution * sense) * workOf(p, 'ip').ask * (past(p) <= 0 ? 1 : past(p) < TUNE.offside.close ? TUNE.offside.unsure : TUNE.offside.seen),
      };
    });
    if (!options.length) return;
    let roll = rng() * options.reduce((a, o) => a + o.w, 0);
    const to = chosen ?? (options.find((o) => (roll -= o.w) <= 0) ?? options[0]).p;
    const length = dist(from, to);
    const marker = nearestUp(other(side), to) ?? nearest(other(side), to);
    const attack = skill(from, 'passing', 'creativity') * m.attack;
    const defend = skill(marker, 'positioning', 'tackling') * mods(marker.side).defence;
    const beatsTrap = traits.has('BEATS_OFFSIDE_TRAP') || to.traits.includes('BEATS_OFFSIDE_TRAP');
    const trap = mods(marker.side).offsideTrap && (to.x - from.x) * dir(side) > 18 ? (beatsTrap ? 0.04 : 0.08) : 0;
    // Attackers standing close together are covered by the same defenders: two is normal, three is a crowd
    const upfield = (side === 'home' ? to.x : 105 - to.x) > TUNE.crowding.beyond;
    const crowd = !upfield ? 0 : teams[side].pitch.filter((p) => p !== to && p !== from && dist(p, to) < TUNE.crowding.radius).length;
    const partnershipKey = [from.id, to.id].sort().join(':');
    const chemistry = teams[side].partnerships.get(partnershipKey) ?? 0;
    const executionError = teams[side].executionErrorProbability;
    const errorReduction = Math.min(0.02, chemistry * 0.0002);
    const traitErrorReduction = traits.has('DICTATES_TEMPO') ? 0.015 : 0;
    // Bodies between the two, more or fewer men in midfield, a turn to play it backwards, and a team still finding its new shape
    const high = length >= 24, blockers = thrown ? [] : inTheWay(foes.filter((f) => f !== marker && f.position !== 'GK' && up(f)), from, to, high);
    const middle = (s) => teams[s].pitch.filter((p) => ['DM', 'CM', 'AM'].includes(p.slotPositionIp)).length;
    const more = Math.abs(upfieldOf(side, from.x) - 52.5) < 18 ? clamp(middle(side) - middle(other(side)), -3, 3) * PLAY.midfield : 0;
    // Few men at the back leave room everywhere behind them
    const gaps = upfieldOf(side, from.x) > 40 ? thin(other(side)) * PLAY.thin.pass : 0;
    const back = (to.x - from.x) * dir(side) < -4 ? -0.012 : 0, lost = S.tick < (teams[side].unsettledUntil ?? 0) ? PLAY.unsettled.passing * teams[side].changes : 0;
    // A high ball into the box is won or lost in the air
    const aerial = high && !thrown && wideOrigin && upfieldOf(side, to.x) > 84 && Math.abs(to.y - 34) < 14 && dist(marker, to) < 3;
    const inAir = aerial ? clamp(PLAY.cross.aerial + weather.air + (skill(to, 'aerial', 'strength') - skill(marker, 'aerial', 'strength')) / PLAY.cross.gap + (skill(from, 'crossing') - 60) / 300, 0.2, 0.8) : 1;
    const success = Math.min(inAir, clamp(0.84 + TUNE.passBase + weather.passing - mud('passing') + (high ? weather.air : 0) - Math.min(2, blockers.length) * PLAY.lane.loss * (1 - Math.min(1, counterPower(side))) + more + gaps + back - lost + (thrown ? 0.08 : 0) + (!thrown && !blockers.length && !high && upfieldOf(side, to.x) < 45 && dist(marker, to) > 6 ? SENSE.safePass : 0) + (attack - defend) / 120 - length / 220
      + Math.min(dist(marker, to), 8) / 60 - trap - executionError + errorReduction + traitErrorReduction + orderOf(from).passing
      + (from.individualInstructions.includes('PASS_SHORTER') ? 0.035 * m.adherence : 0)
      - crowd * crowd * TUNE.crowding.loss, 0.35, 0.97));
    // A ball played into the space behind a high defence: he starts level with them and runs on to it
    const behind = !!line && past(to) <= 0.01 && past(to) > -TUNE.behind.near && (to.x - from.x) * dir(side) > 0 && line.x < TUNE.behind.space;
    const ticks = Math.max(4, Math.round(length / (20 * m.tempo) * HZ * (behind ? TUNE.behind.slow : 1)));
    recordPass(from.id, to.id, null);
    S.owner = null;
    let good = rng.chance(success), end = good ? to : marker, out = null;
    if (!good) {
      // It goes wrong where it would on a pitch: into the man in the way, over the line, or to the marker
      const wide = Math.abs(to.y - 34) > 12;
      if (blockers.length && rng.chance(PLAY.lane.steal * (wide ? 0.6 : 1))) end = blockers[0].f;
      else if (wide && rng.chance(PLAY.lane.out)) { out = { x: clamp(to.x + rng.range(-3, 3), 2, 103), y: to.y < 34 ? 0 : 68 }; end = { ...out, id: null, side: other(side) }; }
      // Too long, or put behind by a defender
      else if (upfieldOf(side, to.x) > 84 && rng.chance(PLAY.lane.over)) { out = { x: goalX(side), y: to.y < 34 ? rng.range(8, 28) : rng.range(40, 60), over: true }; end = { ...out, id: null, side: other(side) }; }
      else if (upfieldOf(side, to.x) > 80 && rng.chance(PLAY.lane.corner)) { out = { x: goalX(side), y: to.y < 34 ? 0 : 68, corner: true }; end = { x: goalX(side), y: to.y < 34 ? rng.range(6, 26) : rng.range(42, 62), id: null, side }; }
    }
    // The keeper reads a ball into the space behind his defence, and gets there first if he can
    if (good && behind) {
      const keeper = keeperOf(other(side)), meet = { x: side === 'home' ? Math.min(98, to.x + ticks / HZ * 8) : Math.max(7, to.x - ticks / HZ * 8), y: to.y };
      const time = dist(keeper, meet) / (5.2 + (keeper.attrs.pace ?? keeper.ovr) / 40 + (keeper.roleOop === 'GK_SWEEPER' ? 0.8 : 0));
      if (upfieldOf(side, meet.x) > 105 - PLAY.sweep.claim && !covered(side, to, to) && time < ticks / HZ * PLAY.sweep.margin && rng.chance(PLAY.sweep.chance)) { good = false; end = keeper; Object.assign(keeper, meet); S.moment = { type: 'SWEEP', tick: S.tick, playerId: keeper.id }; }
    }
    S.pass = {
      side, fromPlayerId: from.id, targetPlayerId: to.id,
      to: end, out, header: good && aerial, cutBack: good && wideOrigin && !aerial && upfieldOf(side, from.x) > 84 && upfieldOf(side, to.x) > 80 && Math.abs(to.y - 34) < 14,
      chemistry, length, ticks, left: ticks, from: { x: from.x, y: from.y }, behind,
      stand: line && { side, metres: Math.round(Math.abs(past(to)) * 100) / 100, off: past(to) > 0.01, playerId: to.id, defenderId: line.defender?.id ?? null, line: cm(side === 'home' ? line.x : 105 - line.x), spot: { x: to.x, y: to.y } },
    };
  }

  // Is there still a defender between this attacker and the goal?
  const covered = (side, at, self) => teams[other(side)].pitch.some((f) => f !== self && f.position !== 'GK' && up(f) && upfieldOf(side, f.x) > upfieldOf(side, at.x) && Math.abs(f.y - at.y) < PLAY.sweep.corridor);
  // The attacker who is through on his own, near enough for the goalkeeper to come out to him
  const through1v1 = (side) => {
    const man = S.owner?.side === side ? S.owner : S.pass?.side === side && S.pass.behind && S.pass.to?.side === side && S.pass.to.id ? S.pass.to : null;
    return man && !S.dead && man.position !== 'GK' && upfieldOf(side, S.ball.x) > 105 - PLAY.sweep.from && upfieldOf(side, man.x) > 105 - PLAY.sweep.from && upfieldOf(side, man.x) < 103 && !covered(side, man, man) ? man : null;
  };

  function wentOut(ps) {
    recordPass(ps.fromPlayerId, ps.targetPlayerId, false);
    recordLoss(ps.fromPlayerId, ps.side, ps.from.x, ps.from.y, 'OUT');
    S.lastPass = null;
    if (ps.out.over) return behind(ps.to.side);
    if (ps.out.corner) { emit('CORNER_AWARDED', ps.side, null); return setPiece('CORNER', ps.side, ps.out); }
    emit('THROW_IN', ps.to.side, null);
    return setPiece('THROW_IN', ps.to.side, ps.out, 24);
  }
  // He has the ball, or it runs away from him and the nearest opponent may have it
  function receive(p, ps) {
    const foe = nearest(other(p.side), p), away = foe && foe.position !== 'GK' ? dist(foe, p) : 9;
    if (ps.header && rng.chance(PLAY.cross.firstTime)) { S.owner = p; Object.assign(S.ball, { x: p.x, y: p.y, z: 0 }); S.pass = null; return shoot(p, 'OPEN', { header: true }); }
    const loose = looseTouch({ control: skill(p, 'technique', 'decisions'), length: ps.length, pressure: away, weather: weather.touch + mud('touch'), tired: p.fatigue, chemistry: ps.chemistry });
    if (p.position !== 'GK' && rng.chance(loose)) {
      if (away < 5 && rng.chance(PLAY.touch.lost)) {
        recordLoss(p.id, p.side, p.x, p.y, 'TOUCH');
        S.lastPass = null;
        return winBall(foe);
      }
      return giveBall(p, 20); // he has to go and get it again
    }
    return giveBall(p, ps.cutBack ? 3 : 12);
  }

  // The assistant referee: he sees a clear one, and may miss a very close one. Then the VAR decides if it ends in a goal.
  function flagged(stand) {
    const O = TUNE.offside;
    if (S.reviews < config.var.maxReviewsPerMatch && rng.chance(stand.metres < 0.35 ? O.missClose : stand.metres < O.close ? O.missNear : O.missClear)) return false;
    return true;
  }
  function callOffside(stand) {
    const { side, metres, defenderId, line, spot, playerId } = stand;
    S.stats[side].offsides += 1;
    emit('OFFSIDE', side, teams[side].pitch.find((p) => p.id === playerId) ?? null, { metres, defenderId, line });
    return setPiece('INDIRECT', other(side), spot, 40);
  }

  function carry() {
    const p = S.owner, side = p.side, gx = goalX(side);
    S.stats[side].possessionTicks += 1;
    const m = mods(side), finalThird = m.finalThird;
    const traits = new Set(p.traits);
    const individual = p.individualInstructions;
    const holdUp = p.roleIp === 'TARGET_FORWARD' || individual.includes('HOLD_UP_BALL');
    const dribbleMore = individual.includes('DRIBBLE_MORE');
    const speed = (2.5 + (p.attrs.pace ?? p.ovr) / 40) * m.tempo
      * (traits.has('DICTATES_TEMPO') ? 0.96 : 1)
      * (finalThird.includes('RUN_AT_DEFENCE') ? 1 + 0.08 * m.adherence : 1)
      * (dribbleMore ? 1 + 0.08 * m.adherence : 1)
      * (holdUp ? 1 - 0.22 * m.adherence : 1) * P.DT;
    if (p.position !== 'GK') {
      // He looks where he runs: round a man in his way, and a defender near his own goal waits for a pass instead
      const ahead = teams[other(side)].pitch.reduce((best, f) => { const a = (f.x - p.x) * dir(side); return f.position !== 'GK' && up(f) && a > 0 && a < 9 && Math.abs(f.y - p.y) < 4 && (!best || a < best.a) ? { f, a } : best; }, null);
      const careful = ahead && upfieldOf(side, p.x) < 45 && !dribbleMore, away = ahead ? (Math.sign(p.y - ahead.f.y) || (p.y < 34 ? 1 : -1)) : 0;
      p.x = clamp(p.x + dir(side) * speed * (careful ? SENSE.hold : ahead ? 0.85 : 1), 1, 104);
      p.y = clamp(p.y + (34 - p.y) * (upfieldOf(side, p.x) > 70 ? 0.012 : 0.004) + away * speed * SENSE.steer * 0.6, 2, 66);
    }
    Object.assign(S.ball, { x: p.x, y: p.y, z: 0 });

    const foe = nearestUp(other(side), p) ?? nearest(other(side), p);
    const marker = foe.position === 'GK' ? null : foe;
    if (marker && dist(marker, p) < 2.5 * Math.sqrt(mods(marker.side).press) * orderOf(marker).tackleRange * (marker.individualInstructions.includes('CLOSE_DOWN_MORE') ? 1.12 : 1) && S.tick >= marker.tackleReady) {
      marker.tackleReady = S.tick + 25;
      const careful = Math.abs(goalX(side) - p.x) < 16.5 && Math.abs(p.y - 34) < 20.16 ? TUNE.boxFoulFactor : 1;
      const defensive = mods(marker.side);
      const bite = marker.individualInstructions.includes('TACKLE_HARDER') ? { tackle: 1.08, foul: 1.4 }
        : marker.individualInstructions.includes('EASE_OFF_TACKLES') ? { tackle: 0.94, foul: 0.55 } : { tackle: 1, foul: 1 };
      const risk = careful * (teams[marker.side].marks.get(p.id)?.has('TACKLE_HARDER') ? PLAY.marks.foul : 1) * defensive.tackling * (marker.yellow ? 0.4 : 1) * TUNE.foulRate * defensive.foul * orderOf(marker).foul * bite.foul * (S.tick < teams[marker.side].calmUntil ? FOCUS.calmFoul : 1)
        * (0.5 + (marker.attrs.aggression ?? 50) / 200 + marker.dirtiness / 200);
      if (rng.chance(risk)) return foul(marker, p);
      // Nobody touched him, but he goes down in the box and looks at the referee
      if (upfieldOf(side, p.x) > 89 && Math.abs(p.y - 34) < 20 && !p.yellow && rng.chance(PLAY.drama.dive * (0.5 + p.dirtiness / 100))) {
        emit('DIVE', side, p);
        p.downUntil = S.tick + 30;
        book(p, 'SIMULATION');
        return setPiece('INDIRECT', other(side), { x: p.x, y: p.y });
      }
      const def = skill(marker, 'tackling', 'strength') * defensive.defence * defensive.tackling * (giantKiller(marker.side) ? 1.15 : 1) * orderOf(marker).tackle * bite.tackle;
      // Pressed from behind, a strong man who reads the game shields it
      const shielded = dir(side) * (p.x - marker.x) > 0.6;
      const att = (shielded ? skill(p, 'dribbling', 'technique', 'strength', 'decisions') : skill(p, 'dribbling', 'technique')) * m.attack * orderOf(p).dribble * workOf(p, 'ip').dribble * (1 + thin(marker.side) * PLAY.thin.dribble);
      if (rng.chance(0.75 * def / (def + att))) {
        recordLoss(p.id, side, p.x, p.y, 'TACKLED');
        tally(marker, 'tackles');
        S.moment = { type: 'TACKLE', tick: S.tick, playerId: marker.id, otherId: p.id, slide: dir(side) * (p.x - marker.x) > 0.6 }; // from behind he has to slide
        S.lastPass = null;
        hurt(p, PLAY.knock.tackle);
        if (S.dead) return undefined;
        // Near the line the tackle often puts it out: a throw-in for the man who lost it
        if (Math.abs(p.y - 34) > 21 && rng.chance(PLAY.lane.tackledOut)) { const line = { x: clamp(p.x, 2, 103), y: p.y < 34 ? 0 : 68 }; emit('THROW_IN', side, null); return setPiece('THROW_IN', side, line, 24); }
        return winBall(marker);
      }
      // He missed. After a slide he is on the grass, and until he is up he is out of the match.
      const slide = shielded || rng.chance(0.3), down = downTicks(slide ? CFG.down.slide : CFG.down.standing, marker, marker.fatigue);
      marker.downUntil = S.tick + down;
      S.moment = { type: 'SKILL', tick: S.tick, playerId: p.id, otherId: marker.id, slide, down };
    }

    if (p.position !== 'GK' && upfieldOf(side, p.x) > 74 && takeChance(p)) return undefined;
    // Somebody is coming, close to his own goal: he gets rid of it now
    if (p.position !== 'GK' && upfieldOf(side, p.x) < SENSE.ownThird && marker && dist(marker, p) < SENSE.danger - 2 && S.decideAt - S.tick < 9) { S.decideAt = S.tick + 10; return passBall(p); }
    // The goalkeeper throws himself at his feet: he takes it, or the attacker is past him
    const keeper = keeperOf(other(side));
    if (keeper && keeper.rush >= S.tick - 1 && S.tick >= keeper.tackleReady && dist(keeper, p) < PLAY.sweep.reach) {
      keeper.tackleReady = S.tick + 80;
      if (rng.chance(clamp(PLAY.sweep.smother + (skill(keeper, 'reflexes', 'positioning') - skill(p, 'dribbling', 'technique')) / 120, 0.15, 0.85))) {
        recordLoss(p.id, side, p.x, p.y, 'KEEPER');
        S.lastPass = null;
        S.moment = { type: 'SWEEP', tick: S.tick, playerId: keeper.id };
        return winBall(keeper);
      }
      keeper.downUntil = S.tick + 26;
    }
    if (S.tick < S.decideAt) return undefined;
    S.decideAt = S.tick + Math.max(4, Math.round((m.timeWasting ? 14 + 8 * m.adherence : 14)
      / (m.tempo * (traits.has('DICTATES_TEMPO') ? 0.96 : 1))))
      + (holdUp ? 5 * m.adherence : 0);
    const range = Math.hypot(gx - p.x, p.y - 34);
    const shootOnSight = finalThird.includes('SHOOT_ON_SIGHT');
    const workIntoBox = finalThird.includes('WORK_INTO_BOX');
    const eager = individual.includes('SHOOT_MORE') ? m.adherence : 0;
    const shotRange = 30 + 3 * eager + (shootOnSight ? 9 * m.adherence : 0) - (workIntoBox ? 11 * m.adherence : 0);
    const shotBias = shootOnSight ? 1 + 0.3 * m.adherence : workIntoBox ? 1 - 0.42 * m.adherence : 1;
    // Goals come from the whole team: a striker looks for a better-placed friend, but not when he is up there alone
    const support = teams[side].pitch.filter((q) => q !== p && q.position !== 'GK' && Math.hypot(gx - q.x, q.y - 34) < 30).length;
    const share = (p.slotPositionIp ?? p.position) === 'ST' && support < TUNE.strikerSupport ? 1 : TUNE.shotByPosition[p.slotPositionIp ?? p.position] ?? 1;
    if (p.position !== 'GK' && range < shotRange
      && rng.chance(TUNE.shotRate * share * m.attack * shotBias * (1 + 0.12 * eager) * orderOf(p).shot * workOf(p, 'ip').shot * (1 - range / 36) * (sight(p).inWay ? SENSE.crowdedShot : 1))) return shoot(p, 'OPEN');
    // Nobody in front of him: he goes on, and does not turn back
    const road = upfieldOf(side, p.x) > 45 && !teams[other(side)].pitch.some((f) => f.position !== 'GK' && up(f) && (f.x - p.x) * dir(side) > -1 && (f.x - p.x) * dir(side) < 11 && Math.abs(f.y - p.y) < 6);
    const passChance = (road ? SENSE.road : range < 20 ? 0.45 : 0.7) + (traits.has('DICTATES_TEMPO') ? 0.04 : 0);
    if (rng.chance(passChance * (dribbleMore ? 1 - 0.35 * m.adherence : 1))) passBall(p);
    return undefined;
  }

  function closest(men, n) {
    let a = null, b = null, da = Infinity, db = Infinity;
    for (const p of men) {
      const d = dist(p, S.ball);
      if (d < da) { b = a; db = da; a = p; da = d; } else if (d < db) { b = p; db = d; }
    }
    return n > 1 && b && db < 14 ? [a, b] : a ? [a] : [];
  }

  // A corner in the air: the box holds its shape, and the man it is meant for and his marker go for the ball
  function meetCorner() {
    const { to, drop, left } = S.pass, foe = nearest(other(to.side), drop);
    for (const p of [to, foe]) if (p && (p === to || p.position !== 'GK')) {
      const aim = p === to ? drop : { x: drop.x + 0.9, y: drop.y + 0.7 }, far = dist(p, aim), go = Math.min(far, Math.max(5 * P.DT, far / Math.max(1, left)));
      if (far > 0.05) { p.x += (aim.x - p.x) / far * go; p.y += (aim.y - p.y) / far * go; }
    }
  }

  // The rules of positional play: not two men in one place, three stay behind the ball to stop the break,
  // and the man on the ball always has two friends near him to play it to.
  function keepShape(side, aims, ballX, ballY) {
    const men = aims.filter((a) => a.p.position !== 'GK').sort((a, b) => a.tx - b.tx || String(a.p.id).localeCompare(String(b.p.id)));
    if (ballX > SPACING.from) {
      let back = 0;
      for (const a of men) if (back < SPACING.rest && ['CB', 'DM', 'FB', 'CM'].includes(a.p.slotPositionIp)) { back += 1; a.tx = Math.min(a.tx, ballX - SPACING.restBehind); a.stay = true; }
    }
    // Two of the nearest who are free to go come within an easy pass
    const owner = S.owner?.side === side ? S.owner : null;
    if (owner && owner.position !== 'GK') {
      const far = (a) => Math.hypot(a.tx - ballX, a.ty - ballY), near = men.filter((a) => !a.stay && !['ST'].includes(a.p.slotPositionIp)).sort((a, b) => far(a) - far(b)).slice(0, SPACING.helpers);
      for (const a of near) {
        const d = far(a);
        if (d > SPACING.helpFar) { const f = (d - SPACING.helpFar) / d * 0.6; a.tx += (ballX - a.tx) * f; a.ty += (ballY - a.ty) * f; }
        else if (d < SPACING.helpNear && d > 0.1) { const f = SPACING.helpNear / d; a.tx = ballX + (a.tx - ballX) * f; a.ty = clamp(ballY + (a.ty - ballY) * f, 2, 66); }
      }
    }
    for (let i = 0; i < men.length; i++) for (let k = i + 1; k < men.length; k++) {
      const a = men[i], b = men[k], dy = b.ty - a.ty;
      if (Math.abs(b.tx - a.tx) > SPACING.gapX || Math.abs(dy) > SPACING.gapY) continue;
      const push = (SPACING.gapY - Math.abs(dy)) / 2 * (dy < 0 ? -1 : 1);
      a.ty = clamp(a.ty - push, 2, 66); b.ty = clamp(b.ty + push, 2, 66);
    }
  }

  // Tight marking: between his man and the goal, an arm's length away. In his own box every defender does it,
  // and anywhere else only on the men the manager has pointed out.
  function stickTo(side, aims, chasers, ballX) {
    const foes = teams[other(side)].pitch.filter((o) => o.position !== 'GK' && o !== S.owner).map((o) => ({ o, at: seenBy(side, o) }));
    const named = foes.filter((f) => teams[side].marks.get(f.o.id)?.has('TIGHT_MARKING')), inBox = ballX < 40 ? foes.filter((f) => f.at.u < PLAY.box.from && Math.abs(f.at.v - 34) < 20) : [];
    const free = new Set(aims.filter((a) => a.p.position !== 'GK' && !chasers.includes(a.p) && up(a.p)));
    for (const f of [...named, ...inBox.filter((x) => !named.includes(x)).sort((a, b) => a.at.u - b.at.u)]) {
      const tight = named.includes(f), reach = tight ? 30 : PLAY.box.reach;
      let best = null;
      for (const a of free) {
        if (tight && !['CB', 'FB', 'DM', 'CM'].includes(a.p.slotPositionOop)) continue;
        const d = dist(a.p, f.o);
        if (d < reach && (!best || d < best.d)) best = { a, d };
      }
      if (!best) continue;
      free.delete(best.a);
      const off = tight ? PLAY.marks.tight : PLAY.box.goalSide, long = Math.hypot(f.at.u, 34 - f.at.v) || 1;
      best.a.tx = f.at.u - f.at.u / long * off; best.a.ty = f.at.v + (34 - f.at.v) / long * off;
    }
  }

  function movePlayers() {
    if (S.pass?.then) return meetCorner();
    for (const side of SIDES) {
      const m = mods(side), team = teams[side], attacking = possessionSide() === side;
      const phase = attacking ? 'ip' : 'oop';
      const executionFailed = rng.chance(team.executionErrorProbability + (S.tick < (team.unsettledUntil ?? 0) ? PLAY.unsettled.error * team.changes : 0));
      const ballX = side === 'home' ? S.ball.x : 105 - S.ball.x;
      const ballY = side === 'home' ? S.ball.y : 68 - S.ball.y;
      // One man goes to the ball. A pressing side sends a second just after losing it; tired legs cannot keep that up.
      const outfield = teams[side].pitch.filter((p) => p.position !== 'GK'), ready = outfield.filter(up), oop = team.instructions.outOfPossession;
      const tired = outfield.reduce((sum, p) => sum + p.fatigue, 0) / (outfield.length || 1);
      const hunting = tired < 0.6 && (m.press > PLAY.press.second || oop.lineEngagement === 'ALL_OVER') && S.tick - S.lostAt[side] < PLAY.press.winBackSeconds * HZ ? 2 : 1;
      // A side that does not press high lets them have it at the back, and waits in its shape until they come
      const waits = !attacking && ballX > SPACING.wait && m.press <= PLAY.press.second && !['HIGH_PRESS', 'ALL_OVER', 'HIGH'].includes(oop.lineEngagement) && S.tick - S.lostAt[side] > PLAY.press.winBackSeconds * HZ && S.owner && S.score[side] >= S.score[other(side)];
      let chasers = attacking || executionFailed || waits ? [] : closest(ready, hunting);
      // A man the manager wants closed down is never left alone when he has the ball
      if (!attacking && S.owner && hasOppositionInstruction(side, S.owner, 'ALWAYS_PRESS')) chasers = [...new Set([...chasers, ...closest(ready, 1).filter((p) => dist(p, S.owner) < PLAY.marks.press)])];
      const chaser = chasers[0] ?? null;
      const backs = outfield.filter((p) => ['CB', 'FB'].includes(p.slotPositionOop)), backLine = backs.reduce((sum, p) => sum + p.baseOop.x, 0) / (backs.length || 1);
      const unsettled = S.tick < (team.unsettledUntil ?? 0);
      const captain = captainOf(team), onside = attacking ? offsideLine(side).x : 0, trapped = teams[other(side)].instructions.outOfPossession.offsideTrap;
      const captainBoost = captain ? 0.98 + (captain.attrs.leadership ?? captain.ovr) * 0.0004 : 1;
      const hasTargetedMarking = team.oppositionInstructions.some((item) => item.instructionId === 'TIGHT_MARKING' || item.instructionId === 'SHOW_WEAKER_FOOT');
      const aims = [];
      for (const p of teams[side].pitch) {
        const resist = giantKiller(side) ? 1.2 : 1;
        p.fatigue = clamp(p.fatigue + m.fatigue * weather.fatigue * orderOf(p).fatigue * workOf(p, phase).tire * (p.individualInstructions.includes('CLOSE_DOWN_MORE') || p.individualInstructions.includes('GET_FORWARD') ? 1.1
          : p.individualInstructions.includes('HOLD_POSITION') ? 0.85 : 1) * (1.3 - (p.attrs.stamina ?? p.ovr) / 100) * PLAY.tired.drain * (1 - PLAY.tired.share + PLAY.tired.share * (p.effort ?? 1)) / (lengths.FIRST_HALF * 2) / resist, 0, 1);
        if (p === S.owner) continue;
        let tx, ty;
        const base = phase === 'ip' ? p.baseIp : p.baseOop;
        if (p.position === 'GK') {
          // On his line when the ball is near, a few steps off it when it is far away, and never further than the small box
          tx = clamp(0.8 + ballX * 0.05, 0.8, p.roleOop === 'GK_SWEEPER' ? PLAY.sweep.six : PLAY.sweep.line);
          ty = 34 + clamp((ballY - 34) * 0.12, -3, 3);
          const lone = attacking || S.tick < p.tackleReady ? null : through1v1(other(side));
          if (lone) { const at = seenBy(side, lone); tx = at.u; ty = at.v; p.rush = S.tick; } // nobody else can stop him: out, and make the goal small
        }
        else {
          const overlap = attacking && m.finalThird.includes('LOOK_FOR_OVERLAP') && p.slotPositionIp === 'FB' ? 7 : 0;
          const runs = p.individualInstructions.includes('GET_FORWARD') ? 1 + 0.9 * m.adherence : p.individualInstructions.includes('HOLD_POSITION') ? 1 - 0.6 * m.adherence : 1;
          const forwardRuns = (p.traits.includes('STAYS_BACK') ? m.forwardRuns * 0.45 : m.forwardRuns) * runs;
          tx = clamp(base.x + (ballX - 45) * 0.6 + m.lineShift
            + (attacking ? 8 * forwardRuns + overlap : -4), 4, 100);
          ty = clamp(base.y + (ballY - base.y) * 0.25, 2, 66);
          const place = p.slotPositionIp, near = (ballY - 34) * (base.y - 34) > 0;
          if (attacking && place === 'FB') tx += near ? 4 : -3; // one goes, the other stays
          if (attacking && place === 'DM' && ballX > 60) tx = Math.min(tx, ballX - 6); // somebody guards the middle
          if (attacking && place === 'FB' && near && ballX > 65) { // outside a winger who comes in, inside one who stays wide
            const partner = outfield.find((q) => q.slotPositionIp === 'W' && (q.baseIp.y - 34) * (base.y - 34) > 0);
            if (partner) ty = 34 + (ty - 34) * (partner.roleIp === 'WINGER' || partner.individualInstructions.includes('STAY_WIDER') ? 0.6 : 1.15);
          }
          if (!attacking) {
            ty = 34 + (ty - 34) * 0.92 + (ballY - 34) * 0.05; // closer together, towards the ball
            if (backs.includes(p)) tx += (backLine - base.x) * (oop.offsideTrap ? 0.8 : 0.4); // the back line moves as one
          }
          const roleId = phase === 'ip' ? p.roleIp : p.roleOop;
          const adherence = m.adherence, work = workOf(p, phase);
          tx += work.up * adherence;
          if (attacking && m.swapWings && p.slotPositionIp === 'W') ty = 68 - ty;
          ty = clamp(34 + (ty - 34) * m.width * (1 - work.inside * adherence), 2, 66);
          if (attacking && roleId === 'INSIDE_FORWARD') {
            tx += 3 * adherence;
            ty = 34 + (ty - 34) * (1 - 0.45 * adherence);
          }
          if (attacking && p.traits.includes('CUTS_INSIDE') && p.slotPositionIp === 'W') {
            ty = 34 + (ty - 34) * 0.82;
          }
          if (!attacking && roleId === 'TRACKING_WINGER') tx -= 5 * adherence;
          if (attacking && (roleId === 'WINGER' || p.individualInstructions.includes('STAY_WIDER'))) {
            const wideY = 34 + Math.sign(base.y - 34 || (p.id.length % 2 ? -1 : 1)) * 18;
            ty += (wideY - ty) * 0.65 * adherence;
          }
          if (!attacking && (roleId === 'MAN_MARKER' || p.individualInstructions.includes('TIGHT_MARKING')
            || hasTargetedMarking)) {
            const opponents = teams[other(side)].pitch.filter((candidate) => candidate.position !== 'GK');
            const targeted = opponents.filter((candidate) => hasOppositionInstruction(side, candidate, 'TIGHT_MARKING')
              || hasOppositionInstruction(side, candidate, 'SHOW_WEAKER_FOOT'));
            const opponent = (targeted.length ? targeted : opponents)
              .reduce((best, candidate) => (!best || dist(p, candidate) < dist(p, best) ? candidate : best), null);
            if (opponent) {
              const target = side === 'home' ? opponent : { x: 105 - opponent.x, y: 68 - opponent.y };
              const showWeakFoot = hasOppositionInstruction(side, opponent, 'SHOW_WEAKER_FOOT');
              const weakFootY = target.y + (opponent.preferredFoot === 'LEFT' ? -4 : 4);
              tx += (target.x - tx) * (showWeakFoot ? 0.28 : 0.22) * adherence;
              ty += ((showWeakFoot ? weakFootY : target.y) - ty) * (showWeakFoot ? 0.28 : 0.22) * adherence;
            }
          }
        }
        aims.push({ p, tx, ty });
      }
      if (attacking && !S.dead) keepShape(side, aims, ballX, ballY);
      if (!attacking && !S.dead) stickTo(side, aims, chasers, ballX);
      // The seconds after the ball changes hands: forwards run into the space, and everyone else runs back
      const T = PLAY.transition, flip = S.tick - S.lostAt[attacking ? other(side) : side] < T.seconds * HZ;
      if (flip && attacking) for (const a of aims) if (['ST', 'W'].includes(a.p.slotPositionIp)) a.tx = Math.max(a.tx, Math.min(onside + T.beyond, 97));
      const hurry = (p, up, tx) => (p.position === 'GK' ? (p.rush !== S.tick && upfieldOf(side, p.x) > tx + 5 ? 1.4 : 1) : !flip ? 1 : up ? (['ST', 'W', 'AM'].includes(p.slotPositionIp) ? T.attack : 1) : upfieldOf(side, p.x) > tx + 2 ? T.defend : 1);
      for (const aim of aims) {
        const { p, ty } = aim;
        let { tx } = aim;
        // Nobody without the ball runs past the last defender before it is played
        if (attacking && p.position !== 'GK' && S.pass?.to !== p && !S.dead) tx = Math.min(tx, onside + lean(p, trapped));
        const through = S.pass?.behind && S.pass.to === p;
        if (through) tx = Math.min(98, upfieldOf(side, p.x) + 12);
        const to = chasers.includes(p) && !S.dead ? S.ball : toPitch(side, tx, ty);
        const d = dist(p, to);
        const workRate = 0.75 + ((p.attrs.stamina ?? p.ovr) + (p.attrs.teamwork ?? p.ovr)) / 800;
        const press = chasers.includes(p) ? m.press * workRate * team.workRateMultiplier * captainBoost : 1;
        const step = Math.min(d, (3 + (p.attrs.pace ?? p.ovr) / 20) * (1 - 0.05 * p.fatigue - PLAY.tired.speed * Math.min(1, worn(p, PLAY.tired.slowBelow) * 1.6))
          * (p.knock ? PLAY.knock.speed : 1) * (S.tick < p.freshUntil ? PLAY.fresh.speed : 1) * (up(p) ? 1 : 0) * (unsettled ? 0.88 : 1)
          * press * (through ? TUNE.behind.sprint : 1) * hurry(p, attacking, tx) * (p.rush === S.tick ? 1.15 : 1) * (executionFailed ? 0.6 : 1) * P.DT);
        if (d > 0.01) { p.x += (to.x - p.x) / d * step; p.y += (to.y - p.y) / d * step; }
        // Running flat out costs about three and a half times as much as jogging
        const pace = step / P.DT;
        p.effort = chasers.includes(p) || pace > 5.5 ? PLAY.tired.sprint : pace > 2 ? 1 : 0.5;
        p.aim = to;
      }
    }
  }

  // The same words land differently: it depends on the player, his match so far and the score
  function reaction(shout, p, lead) {
    if (shout === 'ENCOURAGE') return p.focus < -0.05 ? 0.4 : 0.05;
    if (shout === 'DEMAND_MORE') {
      if (lead > 0) return -0.1;
      const tough = ((p.attrs.aggression ?? p.ovr) + (p.attrs.leadership ?? p.ovr)) / 2 >= p.ovr - 1;
      return tough ? 0.35 : p.focus < -0.2 ? -0.2 : 0.1;
    }
    if (shout === 'PRAISE') {
      const rating = ratingOf(playerData.get(p.id)) ?? 6.5;
      return rating >= 6.7 ? 0.3 : rating < 6.3 ? -0.1 : 0.05;
    }
    return p.focus < 0 ? 0.2 : p.focus > 0.2 ? -0.1 : 0; // CALM_DOWN
  }

  // --- live inputs ----------------------------------------------------------
  // Strategy and mentality work at once. A new formation or a quick change waits: the team only takes it on when
  // the ball is out of play: a goal, foul, corner, goal kick, VAR check or break. One of each kind waits.
  const PLANS = ['TWEAK', 'FORMATION'];
  const stopped = () => !!S.dead || !playing();
  function takeOnPlans() {
    if (S.hurt && playing()) treat();
    if (!stopped()) return;
    // Cards the referee kept while he let play go on
    while (S.toBook.length && playing() && S.phase !== 'VAR_CHECK') {
      const [player, why] = S.toBook.shift();
      if (player && teams[player.side].pitch.includes(player)) book(player, why);
    }
    for (const side of SIDES) for (const kind of PLANS) {
      const command = teams[side].waiting[kind];
      if (!command) continue;
      delete teams[side].waiting[kind];
      apply({ side, command });
    }
  }

  // A place in the team: where it is, its position, role and jobs
  const placeOf = (p) => ({
    baseIp: p.baseIp, baseOop: p.baseOop, slotPositionIp: p.slotPositionIp, slotPositionOop: p.slotPositionOop,
    roleIp: p.roleIp ?? defaultRole('IP', p.slotPositionIp), roleOop: p.roleOop ?? defaultRole('OOP', p.slotPositionOop),
    individualInstructions: [...p.individualInstructions],
  });
  function takePlace(p, place) {
    Object.assign(p, place, {
      roleSuitability: {
        ip: roleSuitability(p, place.slotPositionIp, place.roleIp).rating,
        oop: roleSuitability(p, place.slotPositionOop, place.roleOop).rating,
      },
      familiarityPenaltyPct: {
        ip: familiarity(p.position, place.slotPositionIp).penaltyPercent,
        oop: familiarity(p.position, place.slotPositionOop).penaltyPercent,
      },
    });
  }

  // A new shape, with and without the ball. Players go where they know how to play, then to the nearest place.
  function reshape(side, id) {
    const { slots, name } = formation(id);
    const free = slots.filter(([, position]) => position !== 'GK'), waiting = teams[side].pitch.filter((p) => p.position !== 'GK');
    const cost = (p, slot) => familiarity(p.position, slot[1]).penaltyPercent * 10 + Math.hypot(p.baseIp.x - slot[2], p.baseIp.y - slot[3]);
    const pairs = waiting.flatMap((p, a) => free.map((slot, b) => ({ p, slot, a, b, cost: cost(p, slot) })))
      .sort((m, n) => m.cost - n.cost || m.a - n.a || m.b - n.b);
    const placed = new Map(), used = new Set();
    for (const { p, slot } of pairs) {
      if (placed.has(p) || used.has(slot)) continue;
      placed.set(p, slot); used.add(slot);
    }
    // The first choice leaves odd places for the last men, so let pairs swap while that suits the team better
    for (let better = true, round = 0; better && round < 20; round++) {
      better = false;
      for (const p of waiting) for (const q of waiting) {
        const a = placed.get(p), b = placed.get(q);
        if (cost(p, b) + cost(q, a) < cost(p, a) + cost(q, b) - 1e-6) { placed.set(p, b); placed.set(q, a); better = true; }
      }
    }
    const from = new Map(waiting.map((p) => [p, placeOf(p)])); // everyone moves at once
    for (const [p, slot] of placed) {
      const [, position, x, y] = slot;
      const same = p.slotPositionIp === position;
      takePlace(p, {
        baseIp: { x, y }, baseOop: { x, y }, slotPositionIp: position, slotPositionOop: position,
        roleIp: same ? from.get(p).roleIp : defaultRole('IP', position), roleOop: defaultRole('OOP', position),
        individualInstructions: same ? p.individualInstructions : [],
      });
    }
    teams[side].formation = id;
    return name;
  }

  const told = new Set(); // a plan the assistant sent is taken in twice: when it is sent, and when it starts
  function apply({ side, command }) {
    if (command.by === 'AI' && command.type !== 'PLAYER_ORDER' && !told.has(command)) { told.add(command); emit('ASSISTANT', side, null, { type: command.type, value: command.value ?? null }); }
    const t = teams[side], reject = (reason) => emit('INPUT_REJECTED', side, null, { reason });
    if (PLANS.includes(command.type) && !stopped()) {
      if (command.type === 'TWEAK' && S.tick < (t.tweakReady[command.value] ?? 0)) return reject('COOLDOWN');
      t.waiting[command.type] = command;
      return emit('PLAN_WAITING', side, null, { kind: command.type, value: command.value });
    }
    if (command.type === 'MENTALITY') {
      t.mentality = command.value;
      return emit('MENTALITY', side, null, { value: command.value });
    }
    if (command.type === 'STRATEGY') {
      t.strategy = command.value;
      return emit('STRATEGY', side, null, { value: command.value });
    }
    if (command.type === 'TWEAK') {
      if (S.tick < (t.tweakReady[command.value] ?? 0)) return reject('COOLDOWN');
      t.tweak = { name: command.value, until: S.tick + TUNE.tweaks[command.value].seconds * HZ };
      t.tweakReady[command.value] = S.tick + TUNE.tweakCooldownSeconds * HZ;
      return emit('TWEAK', side, null, { value: command.value });
    }
    if (command.type === 'SHOUT') {
      if (S.tick < t.shoutReady) return reject('COOLDOWN');
      t.shoutReady = S.tick + FOCUS.shoutCooldownSeconds * HZ;
      if (command.value === 'CALM_DOWN') t.calmUntil = S.tick + FOCUS.calmSeconds * HZ;
      const heard = { up: 0, down: 0, same: 0 };
      for (const p of t.pitch) {
        const change = reaction(command.value, p, S.score[side] - S.score[other(side)]);
        shift(p, change);
        heard[change >= 0.1 ? 'up' : change < 0 ? 'down' : 'same'] += 1;
      }
      return emit('SHOUT', side, null, { value: command.value, ...heard });
    }
    if (command.type === 'PLAYER_ORDER') {
      const player = t.pitch.find((p) => p.id === command.player);
      if (!player) return reject('PLAYER_NOT_AVAILABLE');
      const active = t.pitch.filter((p) => p !== player && p.order && S.tick < p.order.until).length;
      if (active >= config.match.playerOrders.maxActive) return reject('TOO_MANY_ORDERS');
      player.order = { name: command.value, until: S.tick + config.match.playerOrders.seconds * HZ };
      return emit('PLAYER_ORDER', side, player, { value: command.value, until: player.order.until });
    }
    if (command.type === 'ROLE') {
      const p = t.pitch.find((x) => x.id === command.player), item = roles.find((x) => x.id === command.value), ip = item.phase === 'IP';
      if (!p) return reject('PLAYER_NOT_AVAILABLE');
      if (!item.positions.includes(ip ? p.slotPositionIp : p.slotPositionOop)) return reject('ROLE_NOT_FOR_POSITION');
      const place = placeOf(p);
      takePlace(p, { ...place, [ip ? 'roleIp' : 'roleOop']: item.id });
      return emit('ROLE', side, p, { value: item.id });
    }
    if (command.type === 'JOB') {
      const p = t.pitch.find((x) => x.id === command.player), item = playerInstructions.find((x) => x.id === command.value);
      if (!p || p.position === 'GK') return reject('PLAYER_NOT_AVAILABLE');
      const on = !p.individualInstructions.includes(item.id);
      p.individualInstructions = on ? [...p.individualInstructions.filter((id) => !item.excludes?.includes(id)), item.id] : p.individualInstructions.filter((id) => id !== item.id);
      return emit('JOB', side, p, { value: item.id, on });
    }
    if (command.type === 'MARK') { // one of theirs to watch: at most three of them
      const foe = teams[other(side)].pitch.find((p) => p.id === command.player);
      if (!foe || foe.position === 'GK') return reject('PLAYER_NOT_AVAILABLE');
      const now = new Set(t.marks.get(foe.id) ?? []), on = !now.has(command.value);
      if (on && !t.marks.has(foe.id) && [...t.marks.keys()].filter((id) => teams[other(side)].pitch.some((p) => p.id === id)).length >= PLAY.marks.maximum) return reject('TOO_MANY_MARKS');
      if (on) now.add(command.value); else now.delete(command.value);
      if (now.size) t.marks.set(foe.id, now); else t.marks.delete(foe.id);
      return emit('MARK', side, foe, { value: command.value, on });
    }
    if (command.type === 'TEAM') {
      const { key, value } = command, phase = PHASE_OF[key], now = t.instructions[phase];
      t.instructions = { ...t.instructions, [phase]: { ...now, [key]: key !== 'finalThird' ? value : now.finalThird.includes(value) ? now.finalThird.filter((x) => x !== value) : [...now.finalThird, value] } };
      return emit('TEAM', side, null, { key, value });
    }
    if (command.type === 'FORMATION' && S.tick > 0 && playing()) { // the more often a team changes, the longer it is lost
      t.changes = Math.min(4, (t.changes ?? 0) + 1);
      t.unsettledUntil = S.tick + PLAY.unsettled.seconds * HZ;
    }
    if (command.type === 'FORMATION') return emit('FORMATION', side, null, { value: command.value, name: reshape(side, command.value) });
    if (command.type === 'MOVE') { // one man to another place on the pitch; whoever stands there changes with him
      const cells = cellsOf(t.pitch.map((p) => ({ id: p.id, position: p.slotPositionIp, ...p.baseIp })));
      const a = t.pitch.find((p) => p.id === command.player), from = cells.get(command.player), to = command.value;
      if (!a || !from || from === to) return reject('PLAYER_NOT_AVAILABLE');
      const b = t.pitch.find((p) => cells.get(p.id) === to), after = new Map(cells);
      after.set(a.id, to);
      if (b) after.set(b.id, from);
      else if ([...after.values()].filter(isBackCell).length < minimumDefenders) return reject('DEFENDERS_NEEDED');
      const [, position, x, y] = cellById.get(to), old = placeOf(a), same = old.slotPositionIp === position;
      if (b) { const his = placeOf(b); takePlace(b, old); takePlace(a, his); } else {
        takePlace(a, { baseIp: { x, y }, baseOop: { x, y }, slotPositionIp: position, slotPositionOop: position,
          roleIp: same ? old.roleIp : defaultRole('IP', position), roleOop: same ? old.roleOop : defaultRole('OOP', position), individualInstructions: same ? old.individualInstructions : [] });
      }
      if (after.size === 10) t.formation = gridFormationId([...after.values()]);
      return emit('MOVE', side, a, { with: b?.id ?? null, place: to });
    }
    if (command.type === 'SWAP') {
      const a = t.pitch.find((p) => p.id === command.out), b = t.pitch.find((p) => p.id === command.in);
      if (!a || !b || a === b) return reject('PLAYER_NOT_AVAILABLE');
      if (a.position === 'GK' || b.position === 'GK') return reject('KEEPER_MUST_REPLACE_KEEPER');
      const place = placeOf(a);
      takePlace(a, placeOf(b));
      takePlace(b, place);
      return emit('SWAP', side, a, { with: b.id });
    }
    const i = t.pitch.findIndex((p) => p.id === command.out), j = t.bench.findIndex((p) => p.id === command.in);
    if (t.subsUsed >= CFG.maxSubs) return reject('NO_SUBS_LEFT');
    if (i < 0 || j < 0) return reject('PLAYER_NOT_AVAILABLE');
    const out = t.pitch[i], on = t.bench[j];
    if ((out.position === 'GK') !== (on.position === 'GK')) return reject('KEEPER_MUST_REPLACE_KEEPER');
    Object.assign(on, { x: out.x, y: out.y });
    takePlace(on, placeOf(out));
    t.pitch[i] = on;
    if (S.phase === 'PRE_MATCH') { // before kick-off it is only a new eleven: nobody is used up
      t.bench[j] = out;
      return emit('LINEUP_CHANGE', side, on, { out: out.id });
    }
    t.bench.splice(j, 1);
    t.subsUsed += 1;
    S.stops += CFG.stoppage.sub;
    on.freshUntil = S.tick + PLAY.fresh.seconds * HZ;
    if (S.owner === out) S.owner = on;
    if (S.pass?.to === out) {
      S.pass.to = on;
      if (S.pass.targetPlayerId === out.id) S.pass.targetPlayerId = on.id;
    }
    return emit('SUBSTITUTION', side, on, { out: out.id });
  }

  const PHASE_OF = { passingStyle: 'inPossession', passingFocus: 'inPossession', finalThird: 'inPossession', gkDistribution: 'inPossession', width: 'inPossession',
    defensiveLine: 'outOfPossession', lineEngagement: 'outOfPossession', tackling: 'outOfPossession', offsideTrap: 'outOfPossession', timeWasting: 'outOfPossession' };
  const isTeamOrder = (c) => (['offsideTrap', 'timeWasting'].includes(c.key) ? typeof c.value === 'boolean' : Object.hasOwn(PHASE_OF, c.key ?? '') && tacticRules.instructionOptions[c.key].includes(c.value));
  const isFormation = (id) => { try { return !!formation(id); } catch { return false; } };
  function validate(side, c) {
    const ok = SIDES.includes(side) && c && (
      (c.type === 'MENTALITY' && Object.hasOwn(TUNE.mentalities, c.value)) ||
      (c.type === 'STRATEGY' && Object.hasOwn(TUNE.strategies, c.value)) ||
      (c.type === 'TWEAK' && Object.hasOwn(TUNE.tweaks, c.value)) ||
      (c.type === 'SHOUT' && FOCUS.shouts.includes(c.value)) ||
      (c.type === 'PLAYER_ORDER' && Object.hasOwn(config.match.playerOrders.effects, c.value) && c.player != null) ||
      (c.type === 'ROLE' && c.player != null && roles.some((x) => x.id === c.value)) ||
      (c.type === 'JOB' && c.player != null && playerInstructions.some((x) => x.id === c.value)) ||
      (c.type === 'TEAM' && isTeamOrder(c)) ||
      (c.type === 'MARK' && c.player != null && ['TIGHT_MARKING', 'ALWAYS_PRESS', 'TACKLE_HARDER'].includes(c.value)) ||
      (c.type === 'FORMATION' && typeof c.value === 'string' && isFormation(c.value)) ||
      (c.type === 'MOVE' && c.player != null && cellById.has(c.value)) ||
      ((c.type === 'SUB' || c.type === 'SWAP') && c.out != null && c.in != null));
    if (!ok) throw new Error('invalid command');
  }

  // --- loop -----------------------------------------------------------------
  let applied = 0;
  function nextPhase() {
    const ended = S.phase, mark = minute();
    const level = S.score.home === S.score.away;
    const to = (phase) => { S.phase = phase; S.phaseTick = 0; emit(phase, null, null); };
    if (ended === 'PRE_MATCH' && setup.penaltiesOnly) return startShootout();
    if (ended === 'PRE_MATCH') { kickOff(firstKick); return to('FIRST_HALF'); }
    S.minuteMark = mark;
    if (ended === 'FIRST_HALF') { lineUp(other(firstKick)); return to('HALF_TIME'); }
    if (ended === 'HALF_TIME') {
      for (const s of SIDES) for (const p of teams[s].pitch) p.fatigue *= 0.82 - (p.attrs.stamina ?? p.ovr) * 0.002; // the fittest recover most
      kickOff(other(firstKick));
      return to('SECOND_HALF');
    }
    if (ended === 'SECOND_HALF' && knockout && level) { lineUp('home'); return to('ET_BREAK'); }
    if (ended === 'ET_BREAK') { kickOff('home'); return to('ET_FIRST'); }
    if (ended === 'ET_FIRST') { kickOff('away'); return to('ET_SECOND'); }
    if (ended === 'ET_SECOND' && level) return startShootout();
    return finish();
  }

  // He never blows in the middle of an attack: a shot, a penalty or a corner is finished first
  function attackOn(over) {
    if (S.phase === 'PRE_MATCH' || S.phase === 'HALF_TIME' || S.phase === 'ET_BREAK') return false;
    if (S.shot || S.dead?.kind === 'PENALTY') return true;
    if (over > CFG.stoppage.waitSeconds * HZ) return false;
    const side = possessionSide();
    return S.dead ? S.dead.kind === 'CORNER' : !!side && upfieldOf(side, S.ball.x) > 75;
  }

  function step() {
    if (S.phase === 'FULL_TIME') return false;
    rng = stream(seed, matchId, S.tick);
    while (applied < inputs.length && inputs[applied].tick <= S.tick) apply(inputs[applied++]);
    takeOnPlans();
    if (S.tick === TOSS_TICK && S.phase === 'PRE_MATCH') emit('COIN_TOSS', toss.side, null, { face: toss.face, choice: toss.choice });

    if (S.advantage && playing()) {
      const { side, spot, until } = S.advantage, up = upfieldOf(side, S.ball.x);
      if (up > 88) S.advantage = null; // into the box: it was worth it
      else if (S.tick >= until) {
        S.advantage = null;
        // Nothing came of it: back to where he was brought down
        if (possessionSide() === side && !S.dead && !S.shot && up < upfieldOf(side, spot.x) + 2) { emit('ADVANTAGE_OVER', side, null); setPiece('FREE_KICK', side, spot); }
      }
    }

    if (S.phase === 'VAR_CHECK') {
      if (--S.varTicks <= 0) { S.phase = S.resume; S.resume = null; }
    } else if (S.pause > 0) {
      S.pause -= 1;
      S.waited += 1;
      S.dead.at = Math.max(S.dead.at, S.tick + 20);
      if (WALKS.has(S.dead.kind)) takePlaces();
    } else {
      if (S.phase === 'PENALTIES') {
        if (S.dead) { takePlaces(); if (S.tick >= S.dead.at) takeSetPiece(); }
        else if (S.shot) flyShot();
      } else if (playing()) {
        for (const s of SIDES) if (teams[s].tweak && S.tick >= teams[s].tweak.until) teams[s].tweak = null;
        if (S.dead && WALKS.has(S.dead.kind)) takePlaces();
        else if (S.dead?.kind !== 'KICK_OFF') movePlayers(); // at a kick-off everyone keeps his place until the whistle
        if (S.dead) { if (S.tick >= S.dead.at) takeSetPiece(); }
        else if (S.shot) flyShot();
        else if (S.pass?.then) {
          const ps = S.pass, f = 1 - --ps.left / ps.ticks;
          Object.assign(S.ball, { x: ps.from.x + (ps.drop.x - ps.from.x) * f, y: ps.from.y + (ps.drop.y - ps.from.y) * f, z: 0 });
          if (ps.left <= 0) { S.pass = null; if (teams[ps.to.side].pitch.includes(ps.to)) ps.then(); else giveBall(nearest(ps.to.side, S.ball)); }
        } else if (S.pass) {
          const ps = S.pass, f = 1 - --ps.left / ps.ticks;
          Object.assign(S.ball, { x: ps.from.x + (ps.to.x - ps.from.x) * f, y: ps.from.y + (ps.to.y - ps.from.y) * f, z: 0 });
          if (ps.left <= 0 && ps.out) wentOut(ps);
          else if (ps.left <= 0) {
            const receiver = teams[ps.to.side].pitch.includes(ps.to) ? ps.to : nearest(ps.to.side, S.ball);
            const completed = receiver.id === ps.targetPlayerId, off = completed && ps.stand?.off;
            const called = off && flagged(ps.stand);
            recordPass(ps.fromPlayerId, ps.targetPlayerId, completed && !called);
            S.lastPass = completed && !called ? { fromId: ps.fromPlayerId, toId: ps.targetPlayerId } : null;
            if (!completed && receiver.side !== ps.side) {
              recordLoss(ps.fromPlayerId, ps.side, ps.from.x, ps.from.y, 'INTERCEPTED');
              tally(receiver, 'interceptions');
              S.moment = { type: receiver.position === 'GK' ? 'SWEEP' : 'INTERCEPT', tick: S.tick, playerId: receiver.id };
            }
            if (called) {
              recordLoss(ps.fromPlayerId, ps.side, ps.from.x, ps.from.y, 'OFFSIDE');
              callOffside(ps.stand);
            } else if (receiver.side === ps.side) {
              S.tight = completed && ps.stand && !off ? ps.stand : null;
              if (off) S.missed = ps.stand;
              if (ps.behind || Math.hypot(ps.to.x - ps.from.x, ps.to.y - ps.from.y) > 28) S.moment = { type: ps.behind ? 'THROUGH' : 'LONG', tick: S.tick, playerId: ps.fromPlayerId };
              receive(receiver, ps);
            } else winBall(receiver);
          }
        } else if (S.owner && teams[S.owner.side].pitch.includes(S.owner)) carry();
        else giveBall(nearest('home', S.ball));
      }
      if (playing() && S.tick % DATA_SAMPLE_TICKS === 0) recordDataSample();
      // A VAR check raised this tick freezes the clock until it ends
      if (S.phase !== 'VAR_CHECK' && S.phase in lengths) {
        S.phaseTick += 1;
        if ((S.phase === 'FIRST_HALF' || S.phase === 'SECOND_HALF') && S.phaseTick === CFG.halfSeconds * HZ) {
          const minutes = addedMinutes(S.stops);
          S.stops = 0;
          lengths[S.phase] = (CFG.halfSeconds + minutes * CFG.addedSeconds) * HZ;
          emit('ADDED_TIME', null, null, { minutes });
        }
        if (S.phaseTick >= lengths[S.phase] && !attackOn(S.phaseTick - lengths[S.phase])) nextPhase();
      }
    }
    S.tick += 1;
    view?.step();
    return S.phase !== 'FULL_TIME';
  }
  if (!setup.penaltiesOnly) lineUp(firstKick); // legal places from the first picture on
  const view = wanted ? createView({ S, teams, events, takerOf, keeperOf, goalX }) : null;
  view?.step();

  return {
    step,
    // The server stamps the tick; clients never choose it.
    submit(side, command) {
      validate(side, command);
      if (S.phase === 'FULL_TIME') throw new Error('match is over');
      const entry = { seq: inputs.length, tick: S.tick, side, command: { ...command } };
      inputs.push(entry);
      return entry;
    },
    // Takes in what the managers chose before the match, without starting the clock
    settle() { if (S.tick === 0) { rng = stream(seed, matchId, 0); while (applied < inputs.length) apply(inputs[applied++]); takeOnPlans(); } },
    run() { while (step()); return this.result(); },
    eventsFrom: (seq) => events.slice(seq),
    // What a client may see: no attributes, hidden values or seed
    snapshot: () => ({
      dead: S.dead && S.phase !== 'VAR_CHECK' ? { kind: S.dead.kind, side: S.dead.side, takerId: S.dead.taker?.id ?? null, from: S.dead.from, left: S.dead.at - S.tick + S.pause, x: S.dead.spot.x, y: S.dead.spot.y } : null,
      moment: S.moment ?? null, // the last thing worth a word over the pitch; it changes nothing
      target: S.pass?.to?.side === S.pass?.side ? S.pass?.to?.id ?? null : null, // who the pass is meant for
      tick: S.tick, phase: S.phase, minute: minute(), score: { ...S.score },
      ball: view ? view.ball() : { x: S.ball.x, y: S.ball.y, z: S.ball.z },
      players: view?.players() ?? SIDES.flatMap((s) => teams[s].pitch.map((p) => ({ id: p.id, side: s, x: p.x, y: p.y }))),
    }),
    // All the assistant may know: what a manager can see on the screen
    situation(side) {
      const t = teams[side], o = teams[other(side)], mine = S.stats[side].possessionTicks, theirs = S.stats[other(side)].possessionTicks;
      const { LEFT, RIGHT } = S.wings[side], comes = LEFT + RIGHT;
      return {
        phase: S.phase, minute: minute(), lead: S.score[side] - S.score[other(side)], ball: Math.round(100 * mine / Math.max(1, mine + theirs)), overrun: comes >= 12 && LEFT > comes * 0.6 ? 'LEFT' : comes >= 12 && RIGHT > comes * 0.6 ? 'RIGHT' : null, ourReds: S.stats[side].reds, theirReds: S.stats[other(side)].reds,
        shape: t.formation, theirShape: o.formation, strategy: t.strategy, subsLeft: CFG.maxSubs - t.subsUsed,
        pitch: t.pitch.map((p) => ({ id: p.id, position: p.position, place: p.slotPositionIp, wing: p.baseOop.y < 34 ? 'LEFT' : 'RIGHT', jobs: [...p.individualInstructions], energy: Math.round((1 - p.fatigue) * 100), ordered: !!p.order && S.tick < p.order.until })),
        bench: t.bench.map((p) => ({ id: p.id, position: p.position, ovr: p.ovr })),
      };
    },
    // Where a side's players are meant to stand, for its own manager only
    shape: (side) => ({
      formation: teams[side].formation, instructions: teams[side].instructions, marks: Object.fromEntries([...teams[side].marks].map(([id, set]) => [id, [...set]])),
      places: teams[side].pitch.map((p) => ({ id: p.id, x: p.baseIp.x, y: p.baseIp.y, position: p.slotPositionIp, positionOop: p.slotPositionOop, roleIp: placeOf(p).roleIp, roleOop: placeOf(p).roleOop, jobs: [...p.individualInstructions] })),
    }),
    // Is there something worth watching? An attack near goal, a dangerous dead ball, a card, a check or a break.
    // Everything else is play in the middle, which a manager may choose to see as numbers only.
    highlight() {
      if (!playing()) return true;
      if (S.shot || S.hurt) return true;
      const last = events.findLast((e) => BIG.has(e.type));
      if (last && S.tick - last.tick < 5 * HZ) return true;
      const side = possessionSide();
      if (S.dead) return S.dead.kind === 'KICK_OFF' ? S.pause > 0 : ['CORNER', 'PENALTY'].includes(S.dead.kind) || (['FREE_KICK', 'INDIRECT'].includes(S.dead.kind) && dist(S.dead.spot, { x: goalX(side), y: 34 }) < 28);
      if (!side) return false;
      const up = upfieldOf(side, S.ball.x);
      if (up < 72) return false;
      return dist(S.ball, { x: goalX(side), y: 34 }) < 24 || teams[other(side)].pitch.filter((p) => p.position !== 'GK' && upfieldOf(side, p.x) > up).length <= 1;
    },
    // For the test account only: where the engine sends each man
    debug: () => SIDES.flatMap((s) => teams[s].pitch.map((p) => ({ id: p.id, side: s, x: cm(p.aim?.x ?? p.x), y: cm(p.aim?.y ?? p.y) }))),
    dataHub,
    result: () => ({
      engineVersion: CFG.engineVersion, ticks: S.tick, seconds: S.tick / HZ, phase: S.phase,
      score: { ...S.score }, waited: S.waited, reviews: S.reviews, stats: S.stats, dataHub: dataHub(), events, inputs,
      penalties: S.pens && { home: S.pens.home, away: S.pens.away },
      winner: S.score.home > S.score.away ? 'home' : S.score.away > S.score.home ? 'away' : S.pens?.winner ?? null,
    }),
  };
}

// Rebuilds a match from its setup and input log.
function replay(setup, log = []) {
  const match = createMatch(setup);
  let i = 0, tick = 0, more = true;
  while (more) {
    while (i < log.length && log[i].tick === tick) { match.submit(log[i].side, log[i].command); i++; }
    more = match.step();
    tick++;
  }
  return match.result();
}

module.exports = { createMatch, replay };
