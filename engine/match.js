'use strict';
// Deterministic 20Hz match. No clock, database or unseeded randomness: same setup + inputs = same match.
const { config } = require('../shared/rules');
const { stream } = require('./rng');
const P = require('./physics');
const { moraleModifier } = require('./morale');
const { SHAPE } = require('./lineup');

const CFG = config.match;
const TUNE = CFG.tuning;
const ET = CFG.extraTime;
const SHOOTOUT = CFG.shootout;
// match minute at which each timed phase starts, and how many minutes it covers
const CLOCK = { FIRST_HALF: [0, 45], SECOND_HALF: [45, 45], ET_FIRST: [90, 15], ET_SECOND: [105, 15] };
const HZ = CFG.tickHz;
const SIDES = ['home', 'away'];
const other = (s) => (s === 'home' ? 'away' : 'home');
const dir = (s) => (s === 'home' ? 1 : -1);
const goalX = (s) => (s === 'home' ? 105 : 0); // goal that side s attacks
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const toPitch = (side, x, y) => (side === 'home' ? { x, y } : { x: 105 - x, y: 68 - y });

function createMatch(setup) {
  const { matchId, seed, competition = 'LEAGUE', knockout = false } = setup;
  if (!matchId || !seed) throw new Error('matchId and seed are required');
  const init = stream(seed, matchId, 'setup');
  const secs = ([a, b]) => Math.round(init.range(a, b) * HZ);
  const lengths = {
    PRE_MATCH: secs(CFG.preMatchSeconds),
    FIRST_HALF: CFG.halfSeconds * HZ,
    HALF_TIME: secs(CFG.halfTimeSeconds),
    SECOND_HALF: CFG.halfSeconds * HZ + secs([0, CFG.maxStoppageSeconds]),
    ET_BREAK: ET.breakSeconds * HZ,
    ET_FIRST: ET.halfSeconds * HZ,
    ET_SECOND: ET.halfSeconds * HZ,
  };

  const teams = {}, inputs = [], events = [];
  for (const side of SIDES) {
    const t = setup[side];
    const make = (p, slot) => {
      const [, sx, sy] = SHAPE[slot] ?? SHAPE[6];
      const consistency = p.hidden?.consistency ?? 50;
      return {
        id: p.id, side, position: p.position, ovr: p.ovr, attrs: p.attributes,
        dirtiness: p.hidden?.dirtiness ?? 50,
        form: moraleModifier(p.morale ?? config.morale.neutral) * (1 + init.range(-1, 1) * (100 - consistency) / 2000),
        base: { x: sx, y: sy }, ...toPitch(side, Math.min(sx, 50), sy), fatigue: 0, yellow: false, tackleReady: 0,
      };
    };
    teams[side] = {
      division: t.divisionTier, strategy: t.strategy ?? 'BALANCED', tweak: null, tweakReady: {}, subsUsed: 0,
      pitch: t.starters.map(make), bench: t.bench.map((p, i) => make(p, 11 + i)),
    };
  }

  const S = {
    tick: 0, phase: 'PRE_MATCH', phaseTick: 0, resume: null, varTicks: 0, reviews: 0,
    score: { home: 0, away: 0 }, ball: { x: 52.5, y: 34, z: 0 },
    owner: null, pass: null, shot: null, dead: null, decideAt: 0,
    stats: { home: blank(), away: blank() }, pens: null, minuteMark: 0,
  };
  function blank() { return { shots: 0, onTarget: 0, fouls: 0, yellows: 0, reds: 0, freeKickShots: 0, freeKickGoals: 0, possessionTicks: 0 }; }

  let rng; // stream for the current tick
  const playing = () => S.phase in CLOCK;
  const minute = () => {
    const phase = S.resume ?? S.phase;
    if (!(phase in CLOCK)) return S.minuteMark;
    const [from, span] = CLOCK[phase];
    const full = (phase.startsWith('ET') ? ET.halfSeconds : CFG.halfSeconds) * HZ;
    return Math.floor(from + S.phaseTick / full * span);
  };
  const emit = (type, side, player, detail) =>
    events.push({ seq: events.length, tick: S.tick, minute: minute(), type, side, playerId: player?.id ?? null, ...(detail && { detail }) });

  const mods = (side) => {
    const t = teams[side], s = TUNE.strategies[t.strategy], w = t.tweak ? TUNE.tweaks[t.tweak.name] : null;
    return {
      attack: s.attack * (w?.attack ?? 1), defence: s.defence * (w?.defence ?? 1), lineShift: s.lineShift,
      fatigue: w?.fatigue ?? 1, foul: w?.foul ?? 1, keeper: w?.keeper ?? 1,
    };
  };

  // LoC Cup only, from minute 60: underdog gets a lift
  const giantKiller = (side) => {
    if (competition !== 'LOC_CUP' || minute() < 60) return false;
    const avg = (s) => teams[s].pitch.reduce((a, p) => a + p.ovr, 0) / teams[s].pitch.length;
    return teams[side].division > teams[other(side)].division || avg(other(side)) - avg(side) >= 12;
  };

  const skill = (p, ...names) =>
    names.reduce((a, n) => a + (p.attrs[n] ?? p.ovr), 0) / names.length * p.form * (1 - 0.15 * p.fatigue);

  const keeperOf = (side) => teams[side].pitch.find((p) => p.position === 'GK') ?? teams[side].pitch[0];
  const nearest = (side, point, not) =>
    teams[side].pitch.filter((p) => p !== not).reduce((best, p) => (!best || dist(p, point) < dist(best, point) ? p : best), null);

  function giveBall(player, delay = 12) {
    S.owner = player; S.pass = null; S.shot = null; S.dead = null;
    Object.assign(S.ball, { x: player.x, y: player.y, z: 0 });
    S.decideAt = S.tick + delay;
  }

  function setPiece(kind, side, spot, delay = 30) {
    S.owner = null; S.pass = null; S.shot = null;
    Object.assign(S.ball, { x: spot.x, y: spot.y, z: 0 });
    S.dead = { kind, side, spot, at: S.tick + delay };
  }
  const kickOff = (side) => {
    for (const s of SIDES) for (const p of teams[s].pitch) Object.assign(p, toPitch(s, Math.min(p.base.x, 50), p.base.y));
    setPiece('KICK_OFF', side, { x: 52.5, y: 34 }, 20);
  };

  // --- VAR ----------------------------------------------------------------
  function review(kind) {
    const t = config.var.triggers[kind];
    if (S.reviews >= config.var.maxReviewsPerMatch || !rng.chance(t.review)) return false;
    S.reviews += 1;
    const overturned = rng.chance(t.overturn);
    S.resume = S.phase; S.phase = 'VAR_CHECK';
    // the tick that raised the check counts as part of it
    S.varTicks = Math.round(rng.range(...config.var.durationSeconds) * HZ) - 1;
    emit('VAR_CHECK', null, null, { kind, overturned });
    return overturned;
  }

  // --- shooting -----------------------------------------------------------
  function shoot(player, kind) {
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
    const spread = (kind === 'PENALTY' ? TUNE.penaltySpread : TUNE.shotSpread + range / 9) * (1.6 - accuracy / 100);
    const bell = () => (rng() + rng() + rng() - 1.5) * 2;
    const target = {
      x: gx,
      y: 34 + (rng.chance(0.5) ? 1 : -1) * rng.range(1, 3) + bell() * spread,
      z: clamp(rng.range(0.2, 1.9) + bell() * spread * 0.4, 0.1, 4),
    };
    const velocity = P.aimAt({ from, target, speed, spinRpm, km, wobble: 0, phase });
    Object.assign(S.ball, P.launch({ from, velocity, spinRpm, km, phase }));
    if (S.phase !== 'PENALTIES') S.stats[side].shots += 1;
    if (kind === 'FREE_KICK') S.stats[side].freeKickShots += 1;
    S.owner = null; S.dead = null;
    S.shot = { side, shooter: player, keeper, kind, style, wall: null };
    if (kind === 'FREE_KICK' && range < 32) {
      const d = 9.15 / range;
      S.shot.wall = { x: from.x + (gx - from.x) * d, y: from.y + (34 - from.y) * d, done: false };
    }
    emit('SHOT', side, player, { kind, style });
  }

  function flyShot() {
    const sh = S.shot, b = S.ball, px = b.x, py = b.y, pz = b.z, gx = goalX(sh.side);
    P.stepBall(b);
    if (sh.wall && !sh.wall.done && (px - sh.wall.x) * (b.x - sh.wall.x) <= 0) {
      sh.wall.done = true;
      if (Math.abs(b.y - sh.wall.y) < 1.3 && b.z < 1.9 && rng.chance(0.8)) {
        emit('WALL_BLOCK', other(sh.side), null);
        return giveBall(nearest(other(sh.side), b));
      }
    }
    if ((px - gx) * (b.x - gx) > 0 && b.t < 4) return undefined; // still in flight
    const f = b.x === px ? 0 : clamp((gx - px) / (b.x - px), 0, 1);
    const hit = { y: py + (b.y - py) * f, z: pz + (b.z - pz) * f };
    const defending = other(sh.side);
    const inShootout = S.phase === 'PENALTIES';
    const restart = () => (inShootout ? shootoutKick(sh.side, false) : setPiece('GOAL_KICK', defending, toPitch(defending, 6, 34)));
    if (b.t >= 4 || !P.onTarget(hit)) { emit('MISS', sh.side, sh.shooter); return restart(); }
    if (!inShootout) S.stats[sh.side].onTarget += 1;

    // Harder to save: corners, pace and movement. Keeper skill and tweaks matter.
    const corner = Math.abs(hit.y - 34) / P.GOAL.halfWidth * 0.3 + hit.z / P.GOAL.height * 0.12;
    const pace = (Math.hypot(b.vx, b.vy) - 20) / 100;
    const odd = sh.style === 'KNUCKLEBALL' ? 0.08 : sh.style === 'TRIVELA' ? 0.05 : 0;
    let save = TUNE.saveBase - corner - pace - odd + (sh.kind === 'FREE_KICK' ? 0.12 : 0) + (skill(sh.keeper, 'reflexes', 'handling') - 55) / 150;
    if (sh.kind === 'PENALTY') save -= TUNE.penaltySaveReduction;
    if (rng.chance(clamp(save * mods(defending).keeper, 0.05, 0.95))) {
      emit('SAVE', defending, sh.keeper);
      return restart();
    }
    if (inShootout) return shootoutKick(sh.side, true);
    emit('GOAL', sh.side, sh.shooter, { kind: sh.kind, style: sh.style });
    S.score[sh.side] += 1;
    if (sh.kind === 'FREE_KICK') S.stats[sh.side].freeKickGoals += 1;
    if (review('goal')) {
      S.score[sh.side] -= 1;
      if (sh.kind === 'FREE_KICK') S.stats[sh.side].freeKickGoals -= 1;
      emit('GOAL_DISALLOWED', sh.side, sh.shooter);
      return restart();
    }
    return kickOff(defending);
  }

  // --- shootout ------------------------------------------------------------
  function startShootout() {
    S.phase = 'PENALTIES';
    S.minuteMark = 120;
    const first = init.chance(0.5) ? 'home' : 'away';
    S.pens = { home: 0, away: 0, taken: { home: 0, away: 0 }, next: first, winner: null };
    emit('PENALTIES', null, null, { first });
    nextKick();
  }

  function nextKick() {
    const side = S.pens.next;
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
  function sendOff(player) {
    const t = teams[player.side];
    t.pitch = t.pitch.filter((p) => p !== player);
    S.stats[player.side].reds += 1;
    emit('RED_CARD', player.side, player);
  }

  function book(player) {
    if (player.yellow) return sendOff(player);
    player.yellow = true;
    S.stats[player.side].yellows += 1;
    return emit('YELLOW_CARD', player.side, player);
  }

  function foul(tackler, victim) {
    const side = victim.side, spot = { x: victim.x, y: victim.y };
    S.stats[tackler.side].fouls += 1;
    emit('FOUL', tackler.side, tackler);
    const inBox = Math.abs(goalX(side) - spot.x) < 16.5 && Math.abs(spot.y - 34) < 20.16;
    // Keepers are never sent off in this prototype
    if (tackler.position !== 'GK' && rng.chance(0.005)) {
      if (review('straightRed')) book(tackler); else sendOff(tackler);
    } else if (rng.chance(0.11)) book(tackler);
    if (inBox) {
      emit('PENALTY_AWARDED', side, victim);
      // Only one check can run at a time
      if (S.phase !== 'VAR_CHECK' && review('penalty')) {
        emit('PENALTY_OVERTURNED', side, victim);
        return setPiece('GOAL_KICK', tackler.side, toPitch(tackler.side, 6, 34));
      }
      return setPiece('PENALTY', side, { x: goalX(side) - 11 * dir(side), y: 34 });
    }
    return setPiece('FREE_KICK', side, spot);
  }

  function takeSetPiece() {
    const { kind, side, spot } = S.dead;
    const squad = teams[side].pitch;
    const best = (...n) => squad.filter((p) => p.position !== 'GK').reduce((a, p) => (!a || skill(p, ...n) > skill(a, ...n) ? p : a), null);
    let taker;
    if (kind === 'SHOOTOUT') {
      const order = [...squad].sort((a, b) => (a.position === 'GK') - (b.position === 'GK') ||
        skill(b, 'shooting', 'decisions') - skill(a, 'shooting', 'decisions'));
      taker = order[S.pens.taken[side] % order.length];
      Object.assign(taker, spot);
      return shoot(taker, 'PENALTY');
    }
    if (kind === 'PENALTY') taker = best('shooting', 'decisions');
    else if (kind === 'GOAL_KICK') taker = keeperOf(side);
    else if (kind === 'FREE_KICK' && Math.abs(goalX(side) - spot.x) < 30) taker = best('shooting', 'technique');
    else taker = nearest(side, spot);
    Object.assign(taker, spot);
    const range = Math.hypot(goalX(side) - spot.x, spot.y - 34);
    if (kind === 'PENALTY' || (kind === 'FREE_KICK' && range < 32)) return shoot(taker, kind);
    giveBall(taker, 4);
    return undefined;
  }

  function passBall(from) {
    const side = from.side, foes = teams[other(side)].pitch;
    const options = teams[side].pitch.filter((p) => p !== from && dist(p, from) < 45).map((p) => {
      const forward = (p.x - from.x) * dir(side);
      const open = Math.min(...foes.map((f) => dist(f, p)));
      return { p, w: Math.max(0.05, 1 + forward / 15 + Math.min(open, 10) / 5) };
    });
    if (!options.length) return;
    let roll = rng() * options.reduce((a, o) => a + o.w, 0);
    const to = (options.find((o) => (roll -= o.w) <= 0) ?? options[0]).p;
    const length = dist(from, to);
    const marker = nearest(other(side), to);
    const attack = skill(from, 'passing', 'creativity') * mods(side).attack;
    const defend = skill(marker, 'positioning', 'tackling') * mods(marker.side).defence;
    const success = clamp(0.84 + (attack - defend) / 120 - length / 220 + Math.min(dist(marker, to), 8) / 60, 0.35, 0.97);
    const ticks = Math.max(4, Math.round(length / 20 * HZ));
    S.owner = null;
    S.pass = { to: rng.chance(success) ? to : marker, ticks, left: ticks, from: { x: from.x, y: from.y } };
  }

  function carry() {
    const p = S.owner, side = p.side, gx = goalX(side);
    S.stats[side].possessionTicks += 1;
    const speed = (2.5 + (p.attrs.pace ?? p.ovr) / 40) * P.DT;
    if (p.position !== 'GK') {
      p.x = clamp(p.x + dir(side) * speed, 1, 104);
      p.y = clamp(p.y + (34 - p.y) * 0.004, 1, 67);
    }
    Object.assign(S.ball, { x: p.x, y: p.y, z: 0 });
    const closing = lengths[S.phase] - S.phaseTick <= 4 * HZ; // no shots or tackles at the whistle

    const foe = nearest(other(side), p);
    const marker = foe.position === 'GK' ? null : foe;
    if (!closing && marker && dist(marker, p) < 2.5 && S.tick >= marker.tackleReady) {
      marker.tackleReady = S.tick + 25;
      const careful = Math.abs(goalX(side) - p.x) < 16.5 && Math.abs(p.y - 34) < 20.16 ? TUNE.boxFoulFactor : 1;
      const risk = careful * (marker.yellow ? 0.4 : 1) * TUNE.foulRate * mods(marker.side).foul * (0.5 + (marker.attrs.aggression ?? 50) / 200 + marker.dirtiness / 200);
      if (rng.chance(risk)) return foul(marker, p);
      const def = skill(marker, 'tackling', 'strength') * mods(marker.side).defence * (giantKiller(marker.side) ? 1.15 : 1);
      const att = skill(p, 'dribbling', 'technique') * mods(side).attack;
      if (rng.chance(0.75 * def / (def + att))) return giveBall(marker);
    }

    if (S.tick < S.decideAt) return undefined;
    S.decideAt = S.tick + 14;
    const range = Math.hypot(gx - p.x, p.y - 34);
    if (!closing && p.position !== 'GK' && range < 30 && rng.chance(TUNE.shotRate * mods(side).attack * (1 - range / 36))) return shoot(p, 'OPEN');
    if (rng.chance(range < 20 ? 0.45 : 0.7)) passBall(p);
    return undefined;
  }

  function movePlayers() {
    for (const side of SIDES) {
      const m = mods(side), attacking = (S.owner?.side ?? S.dead?.side ?? S.shot?.side) === side;
      const ballX = side === 'home' ? S.ball.x : 105 - S.ball.x;
      const ballY = side === 'home' ? S.ball.y : 68 - S.ball.y;
      const chaser = attacking ? null : teams[side].pitch.filter((p) => p.position !== 'GK')
        .reduce((a, p) => (!a || dist(p, S.ball) < dist(a, S.ball) ? p : a), null);
      for (const p of teams[side].pitch) {
        const resist = giantKiller(side) ? 1.2 : 1;
        p.fatigue = clamp(p.fatigue + m.fatigue * (1.3 - (p.attrs.stamina ?? p.ovr) / 100) / (lengths.FIRST_HALF * 2) / resist, 0, 1);
        if (p === S.owner) continue;
        let tx, ty;
        if (p.position === 'GK') { tx = 4; ty = 34 + (ballY - 34) * 0.15; }
        else {
          tx = clamp(p.base.x + (ballX - 45) * 0.6 + m.lineShift + (attacking ? 8 : -4), 4, 100);
          ty = clamp(p.base.y + (ballY - p.base.y) * 0.25, 2, 66);
        }
        const to = p === chaser && !S.dead ? S.ball : toPitch(side, tx, ty);
        const d = dist(p, to);
        const step = Math.min(d, (3 + (p.attrs.pace ?? p.ovr) / 20) * (1 - 0.2 * p.fatigue) * P.DT);
        if (d > 0.01) { p.x += (to.x - p.x) / d * step; p.y += (to.y - p.y) / d * step; }
      }
    }
  }

  // --- live inputs ----------------------------------------------------------
  function apply({ side, command }) {
    const t = teams[side], reject = (reason) => emit('INPUT_REJECTED', side, null, { reason });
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
    const i = t.pitch.findIndex((p) => p.id === command.out), j = t.bench.findIndex((p) => p.id === command.in);
    if (t.subsUsed >= CFG.maxSubs) return reject('NO_SUBS_LEFT');
    if (i < 0 || j < 0) return reject('PLAYER_NOT_AVAILABLE');
    const out = t.pitch[i], on = t.bench[j];
    if ((out.position === 'GK') !== (on.position === 'GK')) return reject('KEEPER_MUST_REPLACE_KEEPER');
    Object.assign(on, { x: out.x, y: out.y, base: out.base });
    t.pitch[i] = on;
    t.bench.splice(j, 1);
    t.subsUsed += 1;
    if (S.owner === out) S.owner = on;
    if (S.pass?.to === out) S.pass.to = on;
    return emit('SUBSTITUTION', side, on, { out: out.id });
  }

  function validate(side, c) {
    const ok = SIDES.includes(side) && c && (
      (c.type === 'STRATEGY' && Object.hasOwn(TUNE.strategies, c.value)) ||
      (c.type === 'TWEAK' && Object.hasOwn(TUNE.tweaks, c.value)) ||
      (c.type === 'SUB' && c.out != null && c.in != null));
    if (!ok) throw new Error('invalid command');
  }

  // --- loop -----------------------------------------------------------------
  let applied = 0;
  function nextPhase() {
    const ended = S.phase, mark = minute();
    const level = S.score.home === S.score.away;
    const to = (phase) => { S.phase = phase; S.phaseTick = 0; emit(phase, null, null); };
    if (ended === 'PRE_MATCH') { kickOff('home'); return to('FIRST_HALF'); }
    S.minuteMark = mark;
    if (ended === 'FIRST_HALF') return to('HALF_TIME');
    if (ended === 'HALF_TIME') {
      for (const s of SIDES) for (const p of teams[s].pitch) p.fatigue *= 0.7;
      kickOff('away');
      return to('SECOND_HALF');
    }
    if (ended === 'SECOND_HALF' && knockout && level) return to('ET_BREAK');
    if (ended === 'ET_BREAK') { kickOff('home'); return to('ET_FIRST'); }
    if (ended === 'ET_FIRST') { kickOff('away'); return to('ET_SECOND'); }
    if (ended === 'ET_SECOND' && level) return startShootout();
    return finish();
  }

  function step() {
    if (S.phase === 'FULL_TIME') return false;
    rng = stream(seed, matchId, S.tick);
    while (applied < inputs.length && inputs[applied].tick <= S.tick) apply(inputs[applied++]);

    if (S.phase === 'VAR_CHECK') {
      if (--S.varTicks <= 0) { S.phase = S.resume; S.resume = null; }
    } else {
      if (S.phase === 'PENALTIES') {
        if (S.dead) { if (S.tick >= S.dead.at) takeSetPiece(); }
        else if (S.shot) flyShot();
      } else if (playing()) {
        for (const s of SIDES) if (teams[s].tweak && S.tick >= teams[s].tweak.until) teams[s].tweak = null;
        movePlayers();
        if (S.dead) { if (S.tick >= S.dead.at) takeSetPiece(); }
        else if (S.shot) flyShot();
        else if (S.pass) {
          const ps = S.pass, f = 1 - --ps.left / ps.ticks;
          Object.assign(S.ball, { x: ps.from.x + (ps.to.x - ps.from.x) * f, y: ps.from.y + (ps.to.y - ps.from.y) * f, z: 0 });
          if (ps.left <= 0) giveBall(teams[ps.to.side].pitch.includes(ps.to) ? ps.to : nearest(ps.to.side, S.ball));
        } else if (S.owner && teams[S.owner.side].pitch.includes(S.owner)) carry();
        else giveBall(nearest('home', S.ball));
      }
      // A VAR check raised this tick freezes the clock until it ends
      if (S.phase !== 'VAR_CHECK' && S.phase in lengths) {
        S.phaseTick += 1;
        if (S.phaseTick >= lengths[S.phase]) nextPhase();
      }
    }
    S.tick += 1;
    return S.phase !== 'FULL_TIME';
  }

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
    run() { while (step()); return this.result(); },
    eventsFrom: (seq) => events.slice(seq),
    // What a client may see: no attributes, hidden values or seed
    snapshot: () => ({
      tick: S.tick, phase: S.phase, minute: minute(), score: { ...S.score },
      ball: { x: S.ball.x, y: S.ball.y, z: S.ball.z },
      players: SIDES.flatMap((s) => teams[s].pitch.map((p) => ({ id: p.id, side: s, x: p.x, y: p.y }))),
    }),
    result: () => ({
      engineVersion: CFG.engineVersion, ticks: S.tick, seconds: S.tick / HZ, phase: S.phase,
      score: { ...S.score }, reviews: S.reviews, stats: S.stats, events, inputs,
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
