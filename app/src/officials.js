// The referee and his two assistants. They only follow the play; the decisions are the engine's. No React.
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const go = (from, to, most) => { const dx = to.x - from.x, dy = to.y - from.y, d = Math.hypot(dx, dy); return d <= most ? to : { x: from.x + dx / d * most, y: from.y + dy / d * most }; };

// Where the offside line is in one half: the last man but one, or the ball if it is nearer the goal
function lastLine(players, side, ballX) {
  const xs = players.filter((p) => p.side === side).map((p) => p.x).sort((a, b) => (side === 'home' ? a - b : b - a));
  const second = xs[1] ?? (side === 'home' ? 20 : 85);
  return side === 'home' ? clamp(Math.min(second, ballX), 1, 52.5) : clamp(Math.max(second, ballX), 52.5, 104);
}

// The flag just went up: where the line was, whose attack it was and by how much
export function offsideNow(events, frame) {
  const e = events?.findLast((x) => x.type === 'OFFSIDE');
  return e && frame && frame.tick >= e.tick && frame.tick - e.tick < 46 ? { side: e.side, playerId: e.playerId, line: e.detail.line, metres: e.detail.metres } : null;
}

// Which assistant shows a ball over the line, and where he points
export function flagNow(frame) {
  const d = frame?.dead;
  if (!d || !['THROW_IN', 'CORNER', 'GOAL_KICK'].includes(d.kind) || frame.tick - d.from > 46) return null;
  return { who: d.kind === 'THROW_IN' ? (d.y > 34 ? 'near' : 'far') : d.x < 52.5 ? 'near' : 'far', way: d.kind === 'THROW_IN' ? (d.side === 'home' ? 1 : -1) : d.x < 52.5 ? -1 : 1 };
}

const REST = { referee: { x: 52.5, y: 39 }, near: { x: 30, y: 69.4 }, far: { x: 75, y: -1.4 } };
export function moveOfficials(before, frame, at = null) {
  if (!frame) return REST;
  if (frame.phase === 'PRE_MATCH') return { ...REST, tick: frame.tick };
  const { ball, players, tick } = frame;
  const past = before?.tick === undefined || tick < before.tick || tick - before.tick > 60 ? null : before;
  // He keeps to a diagonal, about ten metres from the ball, and out of the way
  const play = { x: clamp(ball.x + (ball.x > 52.5 ? -9 : 9), 14, 91), y: clamp(ball.y + (ball.y > 34 ? -6 : 6), 8, 60) };
  // A foul: he runs to the place itself. A goal: he walks back to the middle and leaves them to it.
  const want = at?.spot ? { x: clamp(at.spot.x + (at.spot.x > 52.5 ? -3 : 3), 3, 102), y: clamp(at.spot.y + (at.spot.y > 34 ? -3 : 3), 3, 65) } : at?.away ? { x: 52.5, y: 38 } : play;
  const lines = { near: { x: lastLine(players, 'home', ball.x), y: 69.4 }, far: { x: lastLine(players, 'away', ball.x), y: -1.4 } };
  if (!past) return { tick, referee: want, ...lines };
  const most = (tick - past.tick) / 20;
  return { tick, referee: go(past.referee, want, most * (at?.away ? 3 : 6.5)), near: go(past.near, lines.near, most * 7), far: go(past.far, lines.far, most * 7) };
}
