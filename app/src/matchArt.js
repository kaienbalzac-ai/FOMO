// What the pitch shows on top of the positions: how each man stands, the word over his head, and the big
// pictures for a goal, a card or a flag. Everything comes from the match's own events. No React.
import { shownAt, VAR_RESULT_TICKS } from './liveState.js';

const HOLD = { GOAL: 62, YELLOW_CARD: 56, RED_CARD: 66, PENALTY_AWARDED: 44, OFFSIDE: 46, SUBSTITUTION: 46, INJURY: 60, ADDED_TIME: 44 };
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

const NOTES = { ADVANTAGE: ['ADVANTAGE', 'Play on!'], ADVANTAGE_OVER: ['FREE KICK', 'Back to the foul'], KNOCK: ['HURT', 'He plays on, but slower'], REBOUND: ['LOOSE BALL', 'The goalkeeper cannot hold it'] };
// A small sign at the top of the pitch for things that do not stop the match
export function noteNow(state) {
  const tick = state.frame?.tick, e = state.events.findLast((x) => NOTES[x.type]);
  if (!e || tick === undefined || state.over || state.phase === 'VAR_CHECK' || tick < e.tick || tick - e.tick > 40) return null;
  return { seq: e.seq, title: NOTES[e.type][0], text: NOTES[e.type][1], playerId: e.type === 'KNOCK' ? e.playerId : null };
}

// Everyone who plays on with a knock
export const hurtOnes = (events) => new Set((events ?? []).filter((e) => e.type === 'KNOCK' || e.type === 'INJURY').map((e) => e.playerId));

// Map of player id to the way he stands: SLIDE, LUNGE, STUMBLE, DOWN, DIVE or CHEER
export function poses(frame, events) {
  const found = new Map();
  if (!frame) return found;
  const { tick, moment } = frame, since = moment ? tick - moment.tick : 99;
  const goal = events?.findLast((e) => e.type === 'GOAL' || e.type === 'SHOOTOUT_GOAL');
  if (goal) {
    const taken = events.some((e) => e.type === 'GOAL_DISALLOWED' && e.seq > goal.seq), start = events.find((e) => e.type === 'VAR_CHECK' && e.tick === goal.tick && e.seq > goal.seq);
    const at = tick - goal.tick - (start?.detail.ticks ?? 0);
    if (!taken && at >= 0 && at < 80) for (const p of frame.players) if (p.side === goal.side) found.set(p.id, 'CHEER');
  }
  if (since >= 0 && since < 13) {
    if (moment.type === 'TACKLE') { found.set(moment.playerId, moment.slide ? 'SLIDE' : 'LUNGE'); found.set(moment.otherId, 'STUMBLE'); }
    if (moment.type === 'SKILL') found.set(moment.otherId, 'LUNGE');
    if (moment.type === 'BLOCK') found.set(moment.playerId, 'SLIDE');
    if (['SAVE', 'SWEEP', 'PUNCH'].includes(moment.type)) found.set(moment.playerId, 'DIVE');
  }
  const injury = events?.findLast((e) => e.type === 'INJURY');
  if (injury && tick >= injury.tick && tick - injury.tick < 90) found.set(injury.playerId, 'DOWN');
  const foul = events?.findLast((e) => e.type === 'FOUL');
  if (foul) {
    const at = tick - shownAt(events, foul);
    if (at >= 0 && at < 36 && foul.detail?.victimId) found.set(foul.detail.victimId, 'DOWN');
    if (at >= 0 && at < 14) found.set(foul.playerId, 'SLIDE');
  }
  return found;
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
