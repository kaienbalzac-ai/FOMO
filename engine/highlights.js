'use strict';
// Cuts a finished match into short clips by playing it once more from its seed and orders.
const { config } = require('../shared/rules');
const { createMatch } = require('./match');

const RULES = config.highlights;
const HZ = config.match.tickHz;
const ENDS = new Set(['GOAL', 'SAVE', 'MISS', 'WALL_BLOCK', 'BLOCK']);
// Players are put back in place at these moments, so a clip never starts before one
const RESETS = new Set(['GOAL', 'FIRST_HALF', 'SECOND_HALF', 'ET_FIRST', 'ET_SECOND']);

function chooseClips(result) {
  const { events } = result;
  const found = [];
  for (const shot of result.dataHub.shots) {
    const end = events.find((e) => e.tick >= shot.tick && ENDS.has(e.type) && e.type !== 'SHOT');
    if (!end || (end.type === 'GOAL') !== (shot.result === 'GOAL')) continue; // a goal ruled out is not shown
    const assist = events[end.seq + 1]?.type === 'ASSIST' ? events[end.seq + 1] : events.find((e) => e.type === 'ASSIST' && e.tick === end.tick);
    found.push({ shot, end, assistId: shot.result === 'GOAL' ? assist?.playerId ?? null : null });
  }
  const goals = found.filter((x) => x.shot.result === 'GOAL');
  const chances = found.filter((x) => x.shot.result !== 'GOAL').sort((a, b) => b.shot.quality - a.shot.quality || a.shot.tick - b.shot.tick);
  return [...goals, ...chances.slice(0, Math.max(RULES.minChances, RULES.clips - goals.length))].slice(0, RULES.maxClips)
    .sort((a, b) => a.shot.tick - b.shot.tick)
    .map((x) => {
      const reset = events.filter((e) => RESETS.has(e.type) && e.tick < x.shot.tick).at(-1)?.tick ?? 0;
      return { ...x, from: Math.max(reset + 1, x.shot.tick - RULES.secondsBefore * HZ), end: x.end.tick,
        // long enough to see the ball in the net
        to: x.end.tick + (x.shot.result === 'GOAL' ? RULES.secondsAfterGoal * HZ : 0) };
    });
}

// Positions are whole decimetres to keep a saved match small
function buildHighlights(setup, result) {
  const chosen = chooseClips(result);
  const every = HZ / RULES.framesPerSecond;
  const match = createMatch(setup, { view: true });
  const taken = chosen.map(() => []);
  const last = Math.max(0, ...chosen.map((c) => c.to));
  let i = 0;
  for (let tick = 0; tick <= last; tick++) {
    while (i < result.inputs.length && result.inputs[i].tick === tick) { match.submit(result.inputs[i].side, result.inputs[i].command); i++; }
    chosen.forEach((c, n) => { if (tick >= c.from && tick <= c.to && ((c.to - tick) % every === 0)) taken[n].push(match.snapshot()); });
    if (!match.step()) break;
  }
  const dm = (v) => Math.round(v * 10);
  return chosen.map(({ shot, end, assistId, to }, n) => {
    const ids = [...new Map(taken[n].flatMap((f) => f.players).map((p) => [p.id, p.side]))].map(([id, side]) => ({ id, side }));
    const score = { home: 0, away: 0 };
    for (const e of result.events) {
      if (e.seq > end.seq) break;
      if (e.type === 'GOAL') score[e.side] += 1;
      if (e.type === 'GOAL_DISALLOWED') score[e.side] -= 1;
    }
    return {
      minute: end.minute, side: shot.side, playerId: shot.playerId, assistId, result: shot.result, score, players: ids,
      decidedAt: Math.max(0, taken[n].length - 1 - Math.floor((to - end.tick) / every)), // the frame where we know how it ended
      frames: taken[n].map((f) => {
        const at = new Map(f.players.map((p) => [p.id, p]));
        return [dm(f.ball.x), dm(f.ball.y), dm(f.ball.z), ...ids.flatMap(({ id }) => (at.has(id) ? [dm(at.get(id).x), dm(at.get(id).y)] : [null, null]))];
      }),
    };
  });
}

module.exports = { buildHighlights };
