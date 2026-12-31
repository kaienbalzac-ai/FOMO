'use strict';
// The ball is dead: where everybody goes before the match starts again, as the laws and habits of the game have it.
// Pure sums without randomness. Places are written as the side with the ball sees them: u is metres up the pitch
// (105 is the goal it attacks), v is metres across.
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const AWAY = 9.15; // metres everybody else keeps from the ball
const BOX = 105 - 16.5;

const of = (p, name) => p.attrs?.[name] ?? p.ovr ?? 60;
const tall = (p) => of(p, 'aerial') + of(p, 'strength');
const byId = (a, b) => String(a.id).localeCompare(String(b.id));
const isBack = (p, phase) => ['CB', 'FB'].includes(phase === 'ip' ? p.slotPositionIp : p.slotPositionOop);

// Gives each man the nearest of the places that are left, so nobody crosses the whole pitch for nothing
function share(men, places, at) {
  const left = [...places], got = new Map();
  for (const p of men) {
    if (!left.length) break;
    const here = at(p);
    let best = 0;
    left.forEach((s, i) => { if (Math.hypot(s[0] - here.u, s[1] - here.v) < Math.hypot(left[best][0] - here.u, left[best][1] - here.v)) best = i; });
    got.set(p, left.splice(best, 1)[0]);
  }
  return got;
}

// `mine` and `theirs` are the players of both sides, `at` gives a player's place now as { u, v }, `ball` the spot.
// Returns a Map of player to { u, v }.
function places({ kind, ball, taker, mine, theirs, at, wall = 0, plan = {} }) {
  const out = new Map(), put = (p, u, v) => out.set(p, { u: clamp(u, 0.6, 104.4), v: clamp(v, 0.6, 67.4) });
  const keeper = mine.find((p) => p.position === 'GK'), other = theirs.find((p) => p.position === 'GK');
  const men = mine.filter((p) => p !== taker && p !== keeper).sort(byId), foes = theirs.filter((p) => p !== other).sort(byId);
  const near = ball.v < 34 ? -1 : 1;
  // Where they stand in open play when the ball is there. The basis for everyone without a special job.
  const usual = () => {
    for (const p of men) put(p, p.baseIp.x + (ball.u - 45) * 0.45, 34 + (p.baseIp.y - 34) * 0.95 + (ball.v - 34) * 0.25);
    for (const p of foes) put(p, 105 - (p.baseOop.x + (60 - ball.u) * 0.45), 34 - (p.baseOop.y - 34) * 0.9 + (ball.v - 34) * 0.25);
  };
  const back = () => { if (keeper && keeper !== taker) put(keeper, clamp(4 + (ball.u - 30) * 0.2, 3, 18), 34 + (ball.v - 34) * 0.08); if (other) put(other, 103.2, 34 + (ball.v - 34) * 0.06); };

  if (kind === 'PENALTY') {
    // Only the taker and the goalkeeper. Everyone else is outside the box and the arc, behind the ball.
    const line = BOX - 1.8, arc = (v) => { const d = Math.abs(v - 34); return d < 7.5 ? Math.min(line, 94 - Math.sqrt((AWAY + 1) ** 2 - d * d)) : line; };
    const stay = [...men].sort((a, b) => Number(isBack(b, 'ip')) - Number(isBack(a, 'ip')) || of(b, 'pace') - of(a, 'pace')).slice(0, 2), up = foes.reduce((best, p) => (!best || p.baseOop.x > best.baseOop.x ? p : best), null);
    stay.forEach((p, i) => put(p, 58, i ? 44 : 24));
    if (up) put(up, 62, 34);
    const one = men.filter((p) => !stay.includes(p)), two = foes.filter((p) => p !== up), all = [];
    while (one.length || two.length) { if (two.length) all.push(two.shift()); if (one.length) all.push(one.shift()); }
    all.forEach((p, i) => { const v = 34 + (i - (all.length - 1) / 2) * 2.7; put(p, arc(v) - (i % 2) * 2.4, v); });
    if (keeper && keeper !== taker) put(keeper, 16, 34);
    if (other) put(other, 104.4, 34);
    return out;
  }
  if (kind === 'SHOOTOUT') {
    // Both teams wait on the halfway line, arm in arm. The other goalkeeper waits beside the box.
    men.forEach((p, i) => put(p, 52, 21 - i * 1.7));
    foes.forEach((p, i) => put(p, 52, 47 + i * 1.7));
    if (keeper && keeper !== taker) put(keeper, 90, 8);
    if (other) put(other, 104.4, 34);
    return out;
  }
  if (kind === 'CORNER') {
    // Two stay behind, one comes short, one waits at the edge, and the tall ones go into the box
    const stay = [...men].sort((a, b) => Number(b.slotPositionIp === 'FB') - Number(a.slotPositionIp === 'FB') || tall(a) - tall(b)).slice(0, plan.commitment === 'STAY_HIGH' ? 1 : plan.commitment === 'DEFEND_TRANSITION' ? 3 : 2);
    stay.forEach((p, i) => put(p, 57 + (i % 2) * 3, 34 + [-9, 9, 0][i]));
    const rest = men.filter((p) => !stay.includes(p)).sort((a, b) => tall(b) - tall(a) || byId(a, b));
    const box = [[95.5, 34 + near * 5.5], [94, 34 - near * 5.5], [93.5, 34], [97.5, 34 + near * 1.5], [92, 34 - near * 9.5], [86, 34 + near * 3], [94, ball.v < 34 ? 10 : 58]].slice(0, rest.length);
    const jobs = share(rest, box, at);
    for (const [p, [u, v]] of jobs) put(p, u, v);
    // The others: men on the posts, one with every attacker on the goal side of him, one or two up for the break
    const free = [...foes].sort((a, b) => b.baseOop.x - a.baseOop.x), up = free.splice(0, plan.counter ? 2 : 1);
    up.forEach((p, i) => put(p, 58, plan.counter ? (i ? 44 : 24) : 34));
    const posts = (plan.posts === 'BOTH' ? [near, -near] : plan.posts === 'NEAR' ? [near] : []).map((s) => [104, 34 + s * 3.2]);
    const marks = [...jobs.values()].map(([u, v]) => [u + 1.3, v + (34 - v) * 0.06]), zone = [[99.5, 34 + near * 4], [99.5, 34], [99.5, 34 - near * 4], [96, 34 + near * 8], [90, 34]];
    const wanted = [...posts, ...marks, ...zone].slice(0, free.length);
    for (const [p, [u, v]] of share(free.sort((a, b) => tall(b) - tall(a) || byId(a, b)), wanted, at)) put(p, u, v);
    if (keeper && keeper !== taker) { if (plan.keeperUp) put(keeper, 95, 37); else put(keeper, 22, 34); } // the last minute: he goes up too
    if (other) put(other, 103.6, 34 - near * 0.5);
    return out;
  }
  if (kind === 'GOAL_KICK') {
    // The defenders open up, the opponents leave the box
    const short = plan.distribution !== 'LONG', backs = men.filter((p) => isBack(p, 'ip')).sort((a, b) => a.baseIp.y - b.baseIp.y || byId(a, b)), push = plan.press ? 0 : 24;
    for (const p of men) put(p, clamp(p.baseIp.x * 0.75 + (short ? 8 : 20), 22, 66), 34 + (p.baseIp.y - 34) * 1.05);
    backs.forEach((p, i) => { const v = backs.length === 1 ? 34 : 7 + 54 * i / (backs.length - 1), middle = Math.abs(v - 34) < 20; put(p, short ? (middle ? 11 : 26) : (middle ? 28 : 36), v); });
    foes.forEach((p) => put(p, Math.max(18.5, 105 - (p.baseOop.x + 26 - push)), 34 - (p.baseOop.y - 34)));
    if (other) put(other, 92, 34);
    return out;
  }

  usual(); back();
  if (kind === 'THROW_IN') {
    // Three come to show themselves, and each has a man close behind him
    const inside = ball.v < 34 ? 1 : -1, shows = [[ball.u + 9, ball.v + inside * 4], [ball.u - 7, ball.v + inside * 8], [ball.u + 2, ball.v + inside * 13]];
    const got = share([...men].sort((a, b) => Math.hypot(at(a).u - ball.u, at(a).v - ball.v) - Math.hypot(at(b).u - ball.u, at(b).v - ball.v)).slice(0, 3), shows, at);
    for (const [p, [u, v]] of got) put(p, u, v);
    const guards = [...foes].sort((a, b) => Math.hypot(at(a).u - ball.u, at(a).v - ball.v) - Math.hypot(at(b).u - ball.u, at(b).v - ball.v)).slice(0, 3);
    for (const [p, [u, v]] of share(guards, shows.map(([u, v]) => [u + 2.4, v]), at)) put(p, u, v);
  }
  if (kind === 'FREE_KICK' && wall) {
    // In front of goal: a wall between the ball and the near post, attackers beside it and at the edge of the box
    const du = 105 - ball.u, dv = 34 + near * 1.8 - ball.v, d = Math.hypot(du, dv) || 1, wu = ball.u + du / d * AWAY, wv = ball.v + dv / d * AWAY;
    const line = Math.min(BOX + 3, Math.max(wu + 1, ball.u + 6)), bricks = [...foes].sort((a, b) => b.baseOop.x - a.baseOop.x || byId(a, b)).slice(0, wall);
    bricks.forEach((p, i) => { const s = (i - (wall - 1) / 2) * 0.95; put(p, wu - dv / d * s, wv + du / d * s); });
    const others = [...men].sort((a, b) => tall(b) - tall(a) || byId(a, b)).slice(0, 5), spots = [-12, -7, 5, 9, 14].map((v) => [line, 34 - near * v]);
    const got = share(others, spots, at);
    for (const [p, [u, v]] of got) put(p, u, v);
    for (const [p, [u, v]] of share(foes.filter((p) => !bricks.includes(p)).sort((a, b) => tall(b) - tall(a) || byId(a, b)).slice(0, 5), [...got.values()].map(([u, v]) => [u + 1.2, v]), at)) put(p, u, v);
    if (other) put(other, 104, 34 - near * 1.4);
  }
  // Nobody of the other side comes nearer than the law allows
  const least = kind === 'THROW_IN' ? 2 : AWAY + 0.3;
  if (kind !== 'DROP_BALL') for (const p of foes) {
    const to = out.get(p), du = to.u - ball.u, dv = to.v - ball.v, d = Math.hypot(du, dv);
    if (d < least) put(p, ball.u + (d ? du / d : 1) * least, ball.v + (d ? dv / d : 0) * least);
  }
  return out;
}

module.exports = { places, AWAY };
