// What the plain match view needs to know, without React so it can be tested alone.
export const PITCH = { width: 105, height: 68 };
export const DISC = 2.4; // metres across
const SMALLEST = 12; // pixels: below this nobody can read a shirt number

// The teams change ends at half time. The engine keeps one direction, so the picture is turned round instead.
const HALVES = ['FIRST_HALF', 'SECOND_HALF', 'ET_BREAK', 'ET_FIRST', 'ET_SECOND', 'PENALTIES'];
export function endsSwapped(events) {
  const last = events?.findLast((e) => HALVES.includes(e.type))?.type;
  return last === 'SECOND_HALF' || last === 'ET_SECOND';
}
export const turn = (p, swapped) => (swapped ? { ...p, x: PITCH.width - p.x, y: PITCH.height - p.y } : p);

// The whole pitch always fits, in its real proportions
export function fitPitch(width, height = Infinity) {
  const scale = Math.min(width / PITCH.width, height / PITCH.height);
  return { scale, width: PITCH.width * scale, height: PITCH.height * scale };
}
export const discSize = (scale) => Math.max(SMALLEST, DISC * scale);
// The ball grows a little as it rises, and its shadow stays on the grass
export const ballScale = (z) => 1 + Math.min(Math.max(0, z) * 0.08, 0.35);

// The man on the ball: the nearest one, when it is at his feet
export function carrierOf(frame) {
  if (!frame || frame.ball.z > 1.2 || frame.dead) return null;
  const best = frame.players.reduce((a, p) => { const far = Math.hypot(p.x - frame.ball.x, p.y - frame.ball.y); return !a || far < a.far ? { id: p.id, far } : a; }, null);
  return best && best.far < 2 ? best.id : null;
}
export const shortName = (name) => (name ?? '').split(' ').at(-1);

// Who is on top: the last five minutes of pressure, 0 to 100 for the home side
export function momentumNow(hub, minute) {
  let home = 0, away = 0;
  for (const b of hub?.momentum ?? []) {
    const overlap = Math.max(0, Math.min(b.minute + 5, minute + 1) - Math.max(b.minute, minute - 4)) / Math.max(1, Math.min(5, minute + 1 - b.minute));
    home += b.home * Math.min(1, overlap); away += b.away * Math.min(1, overlap);
  }
  return home + away ? Math.round(home / (home + away) * 100) : 50;
}

const MARKS = { GOAL: '⚽', YELLOW_CARD: '🟨', RED_CARD: '🟥', VAR_CHECK: 'VAR', INJURY: '✚' };
// Small marks over the line of the match, from kick-off to the end
export function timelineMarks(events, minute) {
  const end = Math.max(90, minute, ...events.filter((e) => MARKS[e.type]).map((e) => e.minute));
  return events.filter((e) => MARKS[e.type] && !(e.type === 'GOAL' && events.some((x) => x.type === 'GOAL_DISALLOWED' && x.tick === e.tick)))
    .map((e) => ({ seq: e.seq, minute: e.minute, mark: MARKS[e.type], side: e.side, at: Math.round(e.minute / end * 1000) / 10 }));
}

// The numbers a manager reads while the quiet part runs
export function liveNumbers(hub) {
  const t = hub?.teamStats;
  if (!t) return [];
  const ball = t.home.possessionTicks + t.away.possessionTicks, share = ball ? Math.round(t.home.possessionTicks / ball * 100) : 50;
  const xg = (side) => hub.shots.filter((x) => x.side === side).reduce((n, x) => n + x.quality, 0).toFixed(2);
  const rating = (side) => { const r = hub.players.filter((p) => p.side === side && typeof p.rating === 'number').map((p) => p.rating); return r.length ? (r.reduce((a, b) => a + b, 0) / r.length).toFixed(1) : '–'; };
  return [['Possession', `${share}%`, `${100 - share}%`], ['Shots (on target)', `${t.home.shots} (${t.home.onTarget})`, `${t.away.shots} (${t.away.onTarget})`], ['Big chances', t.home.bigChances ?? 0, t.away.bigChances ?? 0],
    ['Expected goals', xg('home'), xg('away')], ['Corners', t.home.corners ?? 0, t.away.corners ?? 0], ['Team rating', rating('home'), rating('away')]];
}

// One button row for how brave the team is. Each step sets the approach and the risk together.
export const MINDSETS = [
  ['CONTAIN', 'Contain', 'DEFENSIVE', 'VERY_DEFENSIVE'], ['DEFENSIVE', 'Defend', 'DEFENSIVE', 'DEFENSIVE'], ['BALANCED', 'Balanced', 'BALANCED', 'BALANCED'],
  ['ATTACKING', 'Attack', 'ATTACKING', 'ATTACKING'], ['OVERLOAD', 'Overload', 'OVERLOAD', 'VERY_ATTACKING'],
];
export const mindsetOf = (strategy, mentality) => MINDSETS.find(([, , s, m]) => s === strategy && m === mentality)?.[0] ?? null;

export const energyColor = (value) => (value > 75 ? '#4ADE80' : value >= 50 ? '#FACC15' : '#F87171');

// The line of the last defender but one, as the test layer draws it
export function lastLine(players, side) {
  const xs = players.filter((p) => p.side !== side).map((p) => p.x).sort((a, b) => (side === 'home' ? b - a : a - b));
  return xs[1] ?? null;
}
