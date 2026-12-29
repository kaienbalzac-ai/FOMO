// Pure live-match state, fed by the server's messages. No React, so it can be tested alone.
export const HZ = 20;
export const MAX_SUBS = 5;
export const TWEAK_COOLDOWN_SECONDS = 60;

export const initialLive = {
  joined: false, over: null, side: null, clubs: null, songs: null, ground: null, weather: 'CLEAR', shape: null, lobby: null, lineups: null, frame: null, phase: null, minute: 0,
  score: { home: 0, away: 0 }, events: [], dataHub: null, notice: null, connection: 'CONNECTING',
};

// Milliseconds left become clock times on this phone, so its clock need not agree with the server's
const withTimes = (lobby) => (lobby ? { ...lobby, setUntil: Date.now() + lobby.setMs, startsAt: Date.now() + lobby.startMs } : null);

function addEvents(state, events) {
  const seen = new Set(state.events.map((e) => e.seq));
  return { ...state, events: [...state.events, ...events.filter((e) => !seen.has(e.seq))] };
}

export function liveReducer(state, msg) {
  switch (msg.type) {
    case 'CONNECTION': return { ...state, connection: msg.value };
    case 'JOINED': return addEvents({
      ...state, joined: true, connection: 'OPEN', side: msg.yourSide, clubs: msg.clubs, songs: msg.songs ?? null, ground: msg.ground ?? null, weather: msg.weather ?? 'CLEAR', shape: msg.shape ?? null, lobby: withTimes(msg.lobby), lineups: msg.lineups,
      score: msg.score, frame: msg.frame ?? state.frame, dataHub: msg.dataHub ?? state.dataHub, events: [], notice: null,
    }, msg.events);
    case 'LOBBY': return { ...state, lobby: withTimes(msg.lobby) };
    case 'SHAPE': return { ...state, shape: msg.shape };
    case 'FRAME': return { ...state, frame: msg, dataHub: msg.dataHub ?? state.dataHub, phase: msg.phase, minute: msg.minute, score: msg.score };
    case 'EVENT': {
      const next = addEvents(state, [msg.event]);
      return msg.event.type === 'INPUT_REJECTED' ? { ...next, notice: msg.event.detail.reason } : next;
    }
    case 'ERROR':
      // the match finished while we were disconnected
      if (msg.code === 'NOT_LIVE' && state.joined) return { ...state, over: { score: state.score, rewards: null, penalties: null }, connection: 'OPEN' };
      return { ...state, notice: msg.code };
    case 'NOTICE_SEEN': return { ...state, notice: null };
    case 'FULL_TIME': return { ...state, over: msg, dataHub: msg.dataHub ?? state.dataHub, score: msg.score, phase: 'FULL_TIME' };
    default: return state;
  }
}

export const names = (lineups) => new Map(lineups ? [...lineups.home, ...lineups.away].map((p) => [p.id, p.name]) : []);

// Who is on the pitch and on the bench for one side, after substitutions and red cards
export function teamSheet(state, side) {
  const all = state.lineups?.[side] ?? [];
  const on = new Set(all.filter((p) => p.starter).map((p) => p.id));
  const used = new Set();
  let subs = 0;
  for (const e of state.events) {
    if (e.side !== side) continue;
    if (e.type === 'LINEUP_CHANGE') { on.delete(e.detail.out); on.add(e.playerId); }
    if (e.type === 'SUBSTITUTION') { on.delete(e.detail.out); used.add(e.detail.out); on.add(e.playerId); subs += 1; }
    if (e.type === 'RED_CARD') { on.delete(e.playerId); used.add(e.playerId); }
  }
  return { pitch: all.filter((p) => on.has(p.id)), bench: all.filter((p) => !on.has(p.id) && !used.has(p.id)), subs };
}

export function currentStrategy(state) {
  return state.events.filter((e) => e.type === 'STRATEGY' && e.side === state.side).at(-1)?.detail.value ?? 'BALANCED';
}

export function currentMentality(state) {
  return state.events.filter((e) => e.type === 'MENTALITY' && e.side === state.side).at(-1)?.detail.value ?? 'BALANCED';
}

// A plan the manager has chosen that the team will take on at the next stoppage
export function waitingPlan(state, kind) {
  const mine = state.events.filter((e) => e.side === state.side);
  const last = mine.filter((e) => e.type === 'PLAN_WAITING' && e.detail.kind === kind).at(-1);
  if (!last || mine.some((e) => e.type === kind && e.seq > last.seq)) return null;
  return last.detail.value;
}

export function cooldownLeft(state, tweak) {
  const last = state.events.filter((e) => e.type === 'TWEAK' && e.side === state.side && e.detail.value === tweak).at(-1);
  if (!last || !state.frame) return 0;
  return Math.max(0, Math.ceil(TWEAK_COOLDOWN_SECONDS - (state.frame.tick - last.tick) / HZ));
}

export const SHOUT_COOLDOWN_SECONDS = 40;
export function shoutLeft(state) {
  const last = state.events.filter((e) => e.type === 'SHOUT' && e.side === state.side).at(-1);
  return last && state.frame ? Math.max(0, Math.ceil(SHOUT_COOLDOWN_SECONDS - (state.frame.tick - last.tick) / HZ)) : 0;
}

export const focusWord = (focus) => (focus >= 15 ? 'Sharp' : focus > -15 ? 'Steady' : 'Nervous');

// The order a player is following now, and the seconds left
export function activeOrder(state, playerId) {
  const last = state.events.filter((e) => e.type === 'PLAYER_ORDER' && e.playerId === playerId).at(-1);
  const left = last && state.frame ? Math.ceil((last.detail.until - state.frame.tick) / HZ) : 0;
  return left > 0 ? { value: last.detail.value, left } : null;
}

const PHASES = { PRE_MATCH: 'Kick-off soon', HALF_TIME: 'Half time', ET_BREAK: 'Extra time next', PENALTIES: 'Penalties', FULL_TIME: 'Full time' };
export const clockText = (phase, minute) => PHASES[phase] ?? `${minute}'`;

const LABELS = {
  GOAL: 'GOAL', GOAL_DISALLOWED: 'Goal disallowed', SAVE: 'Save', MISS: 'Shot wide', WALL_BLOCK: 'Blocked by the wall',
  CORNER_AWARDED: 'Corner', OFFSIDE: 'Offside',
  YELLOW_CARD: 'Yellow card', RED_CARD: 'Red card', FOUL: 'Foul', PENALTY_AWARDED: 'Penalty', PENALTY_OVERTURNED: 'Penalty overturned',
  SHOOTOUT_GOAL: 'Penalty scored', SHOOTOUT_MISS: 'Penalty missed', SUBSTITUTION: 'Substitution',
};
export function latestLine(state) {
  const e = state.events.filter((x) => LABELS[x.type]).at(-1);
  if (!e) return null;
  const who = names(state.lineups).get(e.playerId);
  return `${e.minute}' ${LABELS[e.type]}${who ? `, ${who}` : ''}`;
}

// What the VAR found, shown for a few seconds after the check
const FOUND = {
  ONSIDE: 'Onside', NO_FOUL: 'No foul before the goal', OFFSIDE: 'Offside', FOUL_BEFORE: 'A foul before the goal', HANDBALL: 'Handball before the goal',
  NO_CONTACT: 'No contact: the attacker was not touched', OUTSIDE_BOX: 'The foul was outside the box', CONTACT: 'Clear contact in the box',
  NOT_SERIOUS: 'Not a serious foul', SERIOUS: 'A dangerous tackle',
};
const DECIDED = { goal: ['GOAL STANDS', 'NO GOAL'], penalty: ['PENALTY', 'NO PENALTY'], straightRed: ['RED CARD', 'NO RED CARD'] };
export function varResult(state) {
  const at = state.events.findLastIndex((e) => e.type === 'VAR_DECISION'), e = state.events[at];
  // Its tick is when the check began, so count from what the match has done since
  if (!e || state.phase === 'VAR_CHECK' || !state.frame || state.frame.tick - e.tick > 14 * HZ) return null;
  const { kind, overturned, reason, metres, playerId } = e.detail, who = names(state.lineups).get(playerId);
  return { title: DECIDED[kind][overturned ? 1 : 0], text: `${who ? `${who}: ` : ''}${FOUND[reason]}`, overturned, metres: metres ?? null, line: reason === 'OFFSIDE' || reason === 'ONSIDE' };
}

export function varText(state) {
  if (state.phase !== 'VAR_CHECK') return null;
  const kind = state.events.filter((e) => e.type === 'VAR_CHECK').at(-1)?.detail.kind;
  return `VAR CHECK${kind ? ` · Possible ${kind.replace(/([A-Z])/g, ' $1').replace(/_/g, ' ').toLowerCase()}` : ''}`;
}
