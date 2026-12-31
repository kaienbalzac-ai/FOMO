'use strict';
// A whole finished match as it was seen, ready to play back: positions ten times a second, and each event at
// the moment it was shown. Nothing is shown early: a VAR decision waits for the referee here too.
const { config } = require('../shared/rules');
const { createMatch } = require('./match');

const FPS = config.live.framesPerSecond;
const EVERY = config.match.tickHz / FPS;
const PHASES = ['PRE_MATCH', 'FIRST_HALF', 'HALF_TIME', 'SECOND_HALF', 'ET_BREAK', 'ET_FIRST', 'ET_SECOND', 'PENALTIES', 'VAR_CHECK', 'FULL_TIME'];
const dm = (v) => Math.round(v * 10); // whole decimetres

function buildReplay(setup, inputs) {
  const match = createMatch(setup, { view: true });
  const frames = [], events = [], casts = [], moments = [], stops = [];
  let i = 0, tick = 0, more = true, shown = 0, cast = '';
  while (more) {
    while (i < inputs.length && inputs[i].tick === tick) { match.submit(inputs[i].side, inputs[i].command); i++; }
    more = match.step();
    tick++;
    const snap = tick % EVERY === 0 || !more ? match.snapshot() : null;
    const all = match.eventsFrom(shown);
    if (!snap) continue;
    const reviewing = snap.phase === 'VAR_CHECK';
    const held = reviewing ? match.eventsFrom(0).findLastIndex((e) => e.type === 'VAR_CHECK') + 1 : Infinity;
    for (const e of all) {
      if (e.seq >= held) break;
      events.push({ ...e, at: frames.length, ...(e.type === 'VAR_CHECK' && { detail: { kind: e.detail.kind, way: e.detail.way, ticks: e.detail.ticks } }) });
      shown += 1;
    }
    const ids = snap.players.map((p) => p.id).join();
    if (ids !== cast) { cast = ids; casts.push({ from: frames.length, players: snap.players.map(({ id, side }) => ({ id, side })) }); }
    if (snap.moment && !reviewing && snap.moment.tick !== moments.at(-1)?.tick) moments.push({ at: frames.length, ...snap.moment });
    // One entry for every dead ball, with the tick of the kick once it is known
    if (snap.dead) {
      const { left, ...rest } = snap.dead;
      if (stops.at(-1)?.from !== rest.from) stops.push({ at: frames.length, ...rest, x: dm(rest.x) / 10, y: dm(rest.y) / 10 });
      Object.assign(stops.at(-1), { takerId: rest.takerId, kick: snap.tick + left, end: frames.length });
    }
    const last = [dm(snap.ball.x), dm(snap.ball.y), dm(snap.ball.z), ...snap.players.flatMap((p) => [dm(p.x), dm(p.y)])];
    frames.push([snap.tick, PHASES.indexOf(snap.phase), snap.minute, ...last]);
  }
  // Each number is the change since the frame before, which makes the file far smaller
  let before = [];
  const packed = frames.map((f) => { const d = f.map((v, k) => (before.length === f.length ? v - before[k] : v)); const whole = before.length !== f.length; before = f; return whole ? [1, ...d] : [0, ...d]; });
  return { framesPerSecond: FPS, phases: PHASES, casts, moments, stops, frames: packed, events, score: match.result().score, penalties: match.result().penalties };
}

module.exports = { buildReplay };
