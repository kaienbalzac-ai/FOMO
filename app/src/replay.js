// A whole match played back. It builds the same state the live screen uses, so everything that reads a live
// match (commentary, sounds, the pitch) reads a replay too. No React, so it can be tested alone.
export function unpackFrames(packed) {
  let last = [];
  return packed.map(([whole, ...f]) => { last = whole ? f : f.map((v, i) => v + last[i]); return last; });
}

export function openReplay(data) {
  return { ...data, frames: unpackFrames(data.frames) };
}

// The ball is dead: what for, who takes it and how long it will still take
function deadAt(match, at, tick, phase) {
  const d = phase === 'VAR_CHECK' ? null : match.stops?.findLast((x) => x.at <= at);
  return d && at <= d.end ? { ...d, left: d.kick - tick } : null;
}

export function replayState(match, index) {
  const at = Math.min(Math.max(0, index), match.frames.length - 1);
  const [tick, phase, minute, bx, by, bz, ...spots] = match.frames[at];
  const cast = match.casts.filter((c) => c.from <= at).at(-1) ?? match.casts[0];
  const events = match.events.filter((e) => e.at <= at), score = { home: 0, away: 0 };
  for (const e of events) {
    if (e.type === 'GOAL') score[e.side] += 1;
    if (e.type === 'GOAL_DISALLOWED') score[e.side] -= 1;
  }
  return {
    joined: true, side: match.yourSide, clubs: match.clubs, songs: match.songs, weather: match.weather, lineups: match.lineups, events, score, dataHub: null, notice: null,
    phase: match.phases[phase], minute, over: at === match.frames.length - 1,
    frame: { dead: deadAt(match, at, tick, match.phases[phase]), moment: match.moments?.findLast((m) => m.at <= at) ?? null, tick, phase: match.phases[phase], ball: { x: bx / 10, y: by / 10, z: bz / 10 }, players: cast.players.map((p, i) => ({ ...p, x: spots[i * 2] / 10, y: spots[i * 2 + 1] / 10 })) },
  };
}

// The moments worth jumping to, a few seconds before they happen
const MARKS = { GOAL: '⚽', RED_CARD: '🟥', PENALTY_AWARDED: 'P', HALF_TIME: 'HT', ET_BREAK: 'ET', PENALTIES: 'PENS' };
export function moments(match) {
  return match.events.filter((e) => MARKS[e.type]).map((e) => (
    { key: e.seq, minute: e.minute, mark: MARKS[e.type], side: e.side, frame: Math.max(0, e.at - (e.type === 'GOAL' ? 6 : 1) * match.framesPerSecond) }));
}
