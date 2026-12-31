// What the pitch shows on top of the positions: how each man stands, the word over his head, and the big
// pictures for a goal, a card or a flag. Everything comes from the match's own events. No React.
import { shownAt, VAR_RESULT_TICKS } from './liveState.js';

const HOLD = { FOUL: 30, GOAL: 44, YELLOW_CARD: 56, RED_CARD: 66, PENALTY_AWARDED: 44, OFFSIDE: 46, SUBSTITUTION: 46, INJURY: 60, ADDED_TIME: 44 };
const ALWAYS = new Set(['GOAL', 'RED_CARD', 'YELLOW_CARD']);

// The big picture to show now. They wait for each other, so a card and a penalty from one foul both get their turn.
export function pictureNow(state) {
  const tick = state.frame?.tick;
  if (tick === undefined || state.phase === 'VAR_CHECK' || state.over) return null;
  let free = 0;
  for (const e of state.events) {
    if (e.type === 'VAR_DECISION') { free = Math.max(free, shownAt(state.events, e) + VAR_RESULT_TICKS); continue; }
    if (!HOLD[e.type] || tick - e.tick > 500) continue;
    // A goal or a penalty that went to the VAR has had its picture already, before the check
    const checked = state.events.some((x) => x.type === 'VAR_CHECK' && x.tick === e.tick && x.seq > e.seq);
    if (checked && (e.type === 'GOAL' || e.type === 'PENALTY_AWARDED')) continue;
    const from = Math.max(free, shownAt(state.events, e));
    if (!ALWAYS.has(e.type) && from - e.tick > 160) continue;
    free = from + HOLD[e.type];
    if (tick >= from && tick < free) return { ...e, from };
  }
  return null;
}

// Every goal, penalty and red card is looked at. When nothing is wrong the match goes on, and a small sign says so.
export function silentCheck(state) {
  const tick = state.frame?.tick, e = state.events.findLast((x) => ['GOAL', 'PENALTY_AWARDED', 'RED_CARD'].includes(x.type));
  if (!e || tick === undefined || state.over || state.phase === 'VAR_CHECK' || state.events.some((x) => x.type === 'VAR_CHECK' && x.tick === e.tick)) return null;
  const since = tick - e.tick - HOLD[e.type];
  return since >= 0 && since < 40 ? { GOAL: 'Goal', PENALTY_AWARDED: 'Penalty', RED_CARD: 'Red card' }[e.type] : null;
}

const NOTES = { ADVANTAGE: ['ADVANTAGE', 'Play on!'], ADVANTAGE_OVER: ['FREE KICK', 'Back to the foul'], GOAL_KICK: ['GOAL KICK', 'The ball went behind'], CORNER_AWARDED: ['CORNER', 'A defender touched it last'], THROW_IN: ['THROW-IN', 'Over the line'], KNOCK: ['HURT', 'He plays on, but slower'], REBOUND: ['LOOSE BALL', 'The goalkeeper cannot hold it'] };
// A small sign at the top of the pitch for things that do not stop the match
export function noteNow(state) {
  const tick = state.frame?.tick, e = state.events.findLast((x) => NOTES[x.type]);
  if (!e || tick === undefined || state.over || state.phase === 'VAR_CHECK' || tick < e.tick || tick - e.tick > 40) return null;
  return { seq: e.seq, title: NOTES[e.type][0], text: NOTES[e.type][1], playerId: e.type === 'KNOCK' ? e.playerId : null };
}

// Everyone who plays on with a knock
export const hurtOnes = (events) => new Set((events ?? []).filter((e) => e.type === 'KNOCK' || e.type === 'INJURY').map((e) => e.playerId));

const CELEBRATE = 78, LATE = 138; // ticks, as in engine/view.js
const between = (n, from, to) => n >= from && n < to;
const LOOK = { CHEER: 'HAPPY', JUMP: 'HAPPY', KNEES: 'HAPPY', HEAD: 'SAD', SORRY: 'SAD', PROTEST: 'ANGRY', DOWN: 'PAIN', RISE: 'PAIN', STUMBLE: 'PAIN' };
export const lookOf = (pose) => LOOK[pose] ?? null;
const near = (players, side, spot, count, not) => players.filter((p) => p.side === side && p.id !== not)
  .map((p) => ({ id: p.id, far: Math.hypot(p.x - spot.x, p.y - spot.y) })).sort((a, b) => a.far - b.far).slice(0, count).filter((p) => p.far < 14).map((p) => p.id);

// Map of player id to the way he stands: SLIDE, LUNGE, STUMBLE, DOWN, RISE, DIVE, CHEER, JUMP, KNEES, HEAD, SORRY, PROTEST or WAIT
export function poses(frame, events) {
  const found = new Map();
  if (!frame) return found;
  const { tick, moment, players } = frame, since = moment ? tick - moment.tick : 99;
  if (frame.phase === 'VAR_CHECK') { // nobody knows yet: hands on hips, hands on heads
    players.forEach((p, i) => found.set(p.id, i % 4 === 1 ? 'HEAD' : 'WAIT'));
    return found;
  }
  const goal = events?.findLast((e) => e.type === 'GOAL' || e.type === 'SHOOTOUT_GOAL');
  if (goal) {
    const no = events.some((e) => e.type === 'GOAL_DISALLOWED' && e.seq > goal.seq), at = tick - shownAt(events, events.find((e) => e.type === 'VAR_DECISION' && e.tick === goal.tick && e.seq > goal.seq) ?? goal);
    const late = !!goal.detail?.late, lasts = late ? LATE : CELEBRATE, slides = !late && goal.type === 'GOAL' && goal.seq % 3 !== 0;
    if (no && between(at, 0, 56)) players.forEach((p, i) => { if (p.side === goal.side) found.set(p.id, 'HEAD'); else if (i % 3 === 0) found.set(p.id, 'CHEER'); });
    if (!no && between(at, 0, lasts)) {
      players.forEach((p, i) => {
        if (p.side === goal.side) found.set(p.id, late && at > 50 ? 'JUMP' : 'CHEER');
        else found.set(p.id, late && i % 3 === 0 ? 'DOWN' : 'HEAD'); // beaten at the very end, some just drop to the grass
      });
      if (slides && at > 34 && found.has(goal.playerId)) found.set(goal.playerId, 'KNEES');
    }
  }
  if (since >= 0 && since < 13) {
    if (moment.type === 'TACKLE') { found.set(moment.playerId, moment.slide ? 'SLIDE' : 'LUNGE'); found.set(moment.otherId, 'STUMBLE'); }
    if (moment.type === 'SKILL' && !moment.slide) found.set(moment.otherId, 'LUNGE');
    if (moment.type === 'BLOCK') found.set(moment.playerId, 'SLIDE');
    if (['SAVE', 'SWEEP', 'PUNCH'].includes(moment.type)) found.set(moment.playerId, 'DIVE');
  } else if (moment?.type === 'TACKLE' && moment.slide && between(since, 13, 22)) found.set(moment.playerId, 'RISE');
  else if (moment?.type === 'SAVE' && between(since, 13, 22)) found.set(moment.playerId, 'RISE');
  // He slid in and missed: on the grass, then slowly up again
  if (moment?.type === 'SKILL' && moment.slide && between(since, 0, moment.down)) found.set(moment.otherId, since < 12 ? 'SLIDE' : since < moment.down - 9 ? 'DOWN' : 'RISE');
  const miss = events?.findLast((e) => e.type === 'MISS');
  if (miss && between(tick - miss.tick, 6, 40)) found.set(miss.playerId, 'HEAD');
  const injury = events?.findLast((e) => e.type === 'INJURY');
  if (injury && between(tick - shownAt(events, injury), 0, 90)) found.set(injury.playerId, 'DOWN');
  const foul = events?.findLast((e) => e.type === 'FOUL');
  if (foul) {
    const at = tick - shownAt(events, foul), victim = foul.detail?.victimId, spot = players.find((p) => p.id === victim), down = foul.detail?.down ?? 40;
    const given = events.some((e) => e.tick === foul.tick && e.seq > foul.seq && /_CARD$|^PENALTY_AWARDED$/.test(e.type));
    if (between(at, 0, down) && victim) found.set(victim, 'DOWN');
    if (between(at, down, down + 14) && victim) found.set(victim, 'RISE');
    if (between(at, 0, 14)) found.set(foul.playerId, 'SLIDE');
    if (between(at, 14, 22)) found.set(foul.playerId, 'RISE');
    if (between(at, 22, given ? 62 : 46)) found.set(foul.playerId, given ? 'PROTEST' : 'SORRY');
    if (given && spot && between(at, 16, 62)) for (const id of near(players, foul.side, spot, 2, foul.playerId)) found.set(id, 'PROTEST');
  }
  return found;
}

// What the referee does with his arms and his whistle
export function refereeNow(frame, events) {
  if (!frame) return null;
  if (frame.phase === 'VAR_CHECK') return { pose: 'EAR' };
  const e = events?.findLast((x) => ['FOUL', 'OFFSIDE', 'PENALTY_AWARDED', 'ADVANTAGE', 'GOAL', 'CORNER_AWARDED', 'GOAL_KICK', 'INJURY', 'HALF_TIME', 'FULL_TIME', 'ADVANTAGE_OVER'].includes(x.type));
  if (!e) return null;
  const at = frame.tick - shownAt(events, e), blows = ['FOUL', 'OFFSIDE', 'INJURY', 'HALF_TIME', 'FULL_TIME', 'ADVANTAGE_OVER', 'PENALTY_AWARDED'].includes(e.type);
  if (blows && between(at, 0, 18)) return { pose: 'WHISTLE', whistle: true, seq: e.seq };
  if (e.type === 'ADVANTAGE' && between(at, 0, 34)) return { pose: 'PLAY_ON' };
  return between(at, blows ? 18 : 6, 46) && !/_TIME$|INJURY/.test(e.type) ? { pose: 'POINT' } : null;
}

// Two men with a bag run on when a player cannot go on
export function medicsNow(frame, events) {
  const e = events?.findLast((x) => x.type === 'INJURY'), at = e && frame ? frame.tick - shownAt(events, e) : -1, who = frame?.players.find((p) => p.id === e?.playerId);
  if (!who || !between(at, 8, 96)) return null;
  const edge = who.y < 34 ? -2 : 70, run = Math.min(1, (at - 8) / 34);
  return [-2.4, 2.4].map((x, i) => ({ id: `medic${i}`, x: who.x + x, y: edge + (who.y - 0.6 - edge) * run }));
}

// Who or what the camera looks at. Usually the ball; after a goal the man who scored it.
export function focusOf(frame, events) {
  const goal = events?.findLast((e) => e.type === 'GOAL');
  if (goal && frame.phase !== 'VAR_CHECK' && !events.some((e) => e.type === 'GOAL_DISALLOWED' && e.seq > goal.seq)) {
    const at = frame.tick - shownAt(events, events.find((e) => e.type === 'VAR_DECISION' && e.tick === goal.tick && e.seq > goal.seq) ?? goal), who = frame.players.find((p) => p.id === goal.playerId);
    if (who && between(at, 12, goal.detail?.late ? LATE : CELEBRATE)) return { x: who.x, y: who.y, close: true };
  }
  return frame.ball;
}

const WORDS = { TACKLE: 'TACKLE', SKILL: 'GOOD SKILL', INTERCEPT: 'INTERCEPTED', THROUGH: 'THROUGH BALL', LONG: 'LONG BALL', SAVE: 'SAVE', BLOCK: 'BLOCKED', SWEEP: 'KEEPER OUT', CLAIM: 'CAUGHT', PUNCH: 'PUNCHED' };
const REST = { SAVE: 0, BLOCK: 0, SWEEP: 0, CLAIM: 0, PUNCH: 0, TACKLE: 34, INTERCEPT: 50, THROUGH: 50, SKILL: 60, LONG: 120 }; // ticks of quiet each one needs before it
export const WORD_TICKS = 24;
// The word over a player. `last` is the one shown before, so the pitch never fills with them.
export function wordNow(frame, last) {
  const m = frame?.moment;
  if (!m || frame.tick - m.tick >= WORD_TICKS || frame.tick < m.tick) return null;
  if (last?.tick === m.tick) return last;
  if (last && m.tick > last.tick && m.tick - last.tick < WORD_TICKS + REST[m.type]) return null;
  return { tick: m.tick, playerId: m.playerId, type: m.type, text: m.slide ? 'SLIDE TACKLE' : WORDS[m.type] };
}

// Numbers that look thrown at random but are the same every time
export const scatter = (n, salt = 1) => { const v = Math.sin(n * 127.1 + salt * 311.7) * 43758.5453; return v - Math.floor(v); };
