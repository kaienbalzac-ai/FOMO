// Decides what should be heard, from the same events and positions the pitch shows. No React and no audio,
// so it can be tested alone; sound.js makes the noise.
const EVENTS = {
  FIRST_HALF: ['whistle'], SECOND_HALF: ['whistle'], ET_FIRST: ['whistle'], ET_SECOND: ['whistle'],
  HALF_TIME: ['whistle2'], ET_BREAK: ['whistle2'], FULL_TIME: ['whistle3'],
  FOUL: ['foul'], OFFSIDE: ['foul'], PENALTY_AWARDED: ['penalty', 'gasp'], SHOT: ['shot'], SAVE: ['gasp'], MISS: ['groan'],
  WALL_BLOCK: ['gasp'], GOAL: ['net', 'goal'], COIN_TOSS: ['coin'], GOAL_DISALLOWED: ['whistle', 'groan'], RED_CARD: ['gasp'],
  BLOCK: ['gasp'], REBOUND: ['gasp'], CLAIM: ['shot'], INJURY: ['foul'], ADVANTAGE_OVER: ['foul'],
  WOODWORK: ['shot', 'gasp'], HANDBALL: ['gasp'], SCUFFLE: ['foul', 'gasp'], DIVE: ['foul'], COUNTDOWN: ['foul'],
  SHOOTOUT_GOAL: ['goal'], SHOOTOUT_MISS: ['groan'],
};
const FRESH_TICKS = 60; // after joining late or reconnecting, old events stay silent

export function newSounds(events, lastSeq, tick) {
  const fresh = events.filter((e) => e.seq > lastSeq && EVENTS[e.type] && tick - e.tick < FRESH_TICKS);
  return { sounds: [...new Set(fresh.flatMap((e) => EVENTS[e.type]))], lastSeq: events.reduce((n, e) => Math.max(n, e.seq), lastSeq) };
}

// A pass or a clearance: the ball suddenly speeds up, or turns while moving
export function ballKicked(a, b, c) {
  if (!a || !b || !c || c.tick <= b.tick || b.tick <= a.tick) return false;
  const speed = (p, q) => ({ x: (q.ball.x - p.ball.x) / (q.tick - p.tick) * 20, y: (q.ball.y - p.ball.y) / (q.tick - p.tick) * 20 });
  const before = speed(a, b), after = speed(b, c);
  const was = Math.hypot(before.x, before.y), now = Math.hypot(after.x, after.y);
  if (now < 9 || now > 60) return false; // slower is a dribble; faster is the ball being placed for a restart
  return was < now * 0.55 || (before.x * after.x + before.y * after.y) / (was * now) < 0.7;
}

// The crowd gets louder as the ball nears a goal
export function crowdLevel(frame) {
  if (!frame) return 0.25;
  if (['PRE_MATCH', 'HALF_TIME', 'ET_BREAK', 'FULL_TIME', 'VAR_CHECK'].includes(frame.phase)) return 0.3;
  return 0.3 + 0.7 * Math.max(0, Math.abs(frame.ball.x - 52.5) / 52.5 - 0.35);
}
