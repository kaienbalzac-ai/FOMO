'use strict';
// What the match looks like. The engine decides who has the ball and who scores; this turns those facts into
// movement: passes that roll and slow down, long balls that bounce, a first touch, a ball that stays in the net,
// and players who run instead of jumping to a new place. It never changes the match, and it uses no randomness.
const P = require('./physics');

const { DT, GOAL } = P;
const GRAVITY = 9.81;
const NET_DEPTH = 2; // metres behind the line
const CELEBRATE = 45; // ticks the scorers run to the corner before walking back
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// Moves `o` towards a point like a spring: it speeds up, slows down and never jumps
function follow(o, x, y, stiffness, damping, top) {
  o.vx += ((x - o.x) * stiffness - o.vx * damping) * DT;
  o.vy += ((y - o.y) * stiffness - o.vy * damping) * DT;
  const speed = Math.hypot(o.vx, o.vy);
  if (speed > top) { o.vx *= top / speed; o.vy *= top / speed; }
  o.x += o.vx * DT;
  o.y += o.vy * DT;
}

// Gravity and the bounce: each one is about half as high as the last
function fall(b, bounce = 0.6) {
  b.vz -= GRAVITY * DT;
  b.z += b.vz * DT;
  if (b.z <= 0) { b.z = 0; b.vz = b.vz < -1.2 ? -b.vz * bounce : 0; }
}

// How far along a pass the ball is, and how high, when `f` of its time has gone
function passAt(f, length) {
  if (length < 24) return { s: f * (1 + 0.45 * (1 - f)), z: 0 }; // along the ground: quick at first, then slower
  const high = Math.min(6, length * 0.14), s = f * (1 + 0.25 * (1 - f));
  if (f < 0.7) { const u = f / 0.7; return { s, z: high * 4 * u * (1 - u) }; }
  if (f < 0.9) { const u = (f - 0.7) / 0.2; return { s, z: high * 0.22 * 4 * u * (1 - u) }; }
  const u = (f - 0.9) / 0.1;
  return { s, z: high * 0.05 * 4 * u * (1 - u) };
}

function createView({ S, teams, events, takerOf, keeperOf, goalX }) {
  const people = new Map(); // player id -> { x, y, vx, vy }
  const ball = { x: S.ball.x, y: S.ball.y, z: 0, vx: 0, vy: 0, vz: 0 };
  let seen = 0, pass = null, loose = null, party = null, touch = 0, shot = null, dead = null, taker = null;

  function readEvents() {
    for (; seen < events.length; seen++) {
      const e = events[seen];
      if (e.type === 'GOAL' || e.type === 'SHOOTOUT_GOAL') {
        loose = { kind: 'NET', side: e.side };
        party = { side: e.side, id: e.playerId, until: S.tick + CELEBRATE, y: ball.y < 34 ? 6 : 62 };
      }
      if (e.type === 'MISS' || e.type === 'SHOOTOUT_MISS') loose ??= { kind: 'OUT', side: e.side };
      if (e.type === 'SAVE') loose = { kind: 'HELD', side: e.side };
      if (e.type === 'CORNER_AWARDED' && loose?.kind === 'HELD') { // pushed round the post
        loose = { kind: 'OUT', side: e.side };
        ball.vx *= 0.35; ball.vy = (S.dead?.spot.y ?? 0) < 34 ? -9 : 9; ball.vz = 3;
      }
    }
  }

  function movePlayers() {
    for (const side of ['home', 'away']) for (const p of teams[side].pitch) {
      let v = people.get(p.id);
      if (!v) {
        // A substitute runs on from the side; at the very start everyone is already in place
        const off = S.tick > 1 && S.owner !== p && S.pass?.to !== p;
        v = { x: off ? 52.5 : p.x, y: off ? 68 : p.y, vx: 0, vy: 0 };
        people.set(p.id, v);
      }
      let x = p.x, y = p.y;
      if (party && S.tick < party.until && p.side === party.side && p.position !== 'GK') {
        // The scorer heads for the corner flag, and the others follow him
        const gx = goalX(party.side), back = gx === 105 ? -1 : 1, i = teams[side].pitch.indexOf(p);
        if (p.id === party.id) { x = gx + back * 5; y = party.y; }
        else if (Math.abs(v.x - gx) < 60) { x = gx + back * (8 + (i % 4) * 2.2); y = party.y + (party.y < 34 ? 1 : -1) * ((i % 3) * 2.4); }
      } else if (S.dead && p === taker) { x = S.dead.spot.x; y = S.dead.spot.y; }
      else if (S.shot && p === S.shot.keeper) { // off his line and across the goal with the ball
        const gx = goalX(S.shot.side);
        x = gx + (gx === 105 ? -0.8 : 0.8);
        y = 34 + clamp((ball.y - 34) * 0.7, -3, 3);
      }
      const far = Math.hypot(x - v.x, y - v.y);
      // Quick men reach a higher speed and turn more sharply; tired legs lose a little of both. Slower ones take a wider arc.
      const legs = clamp(((p.attrs?.pace ?? p.ovr ?? 60) - 30) / 65, 0, 1) - (p.fatigue ?? 0) * 0.35, grip = 40 + legs * 34;
      follow(v, x, y, grip, 2 * Math.sqrt(grip), far > 12 ? 15 : 9.4 + legs * 2.6);
    }
  }

  function carried(p) {
    // The ball runs a little ahead with every touch, and waits at his feet when he stands
    const v = people.get(p.id), speed = Math.hypot(v.vx, v.vy);
    touch += speed * DT * 0.9;
    const ahead = 0.6 + (speed > 1.5 ? 1.1 * Math.abs(Math.sin(touch)) : 0);
    const way = speed > 0.5 ? { x: v.vx / speed, y: v.vy / speed } : { x: p.side === 'home' ? 1 : -1, y: 0 };
    const x = v.x + way.x * ahead, y = v.y + way.y * ahead;
    const far = Math.hypot(x - ball.x, y - ball.y);
    // It keeps some of the pace of the pass, so a hard one rolls on before he has it under control
    if (far > 7 && ball.z === 0 && ball.vz === 0) ball.vz = Math.min(7, far * 0.3);
    follow(ball, x, y, 70, 12, 26);
    fall(ball);
  }

  // The ball after a shot, before the restart
  function run() {
    if (loose.kind === 'HELD') {
      const v = people.get(keeperOf(loose.side)?.id);
      if (v) follow(ball, v.x, v.y, 140, 20, 26);
      ball.vz = 0; ball.z += (0.9 - ball.z) * 0.2;
      return;
    }
    const gx = goalX(loose.side), out = gx === 105 ? 1 : -1;
    ball.x += ball.vx * DT; ball.y += ball.vy * DT;
    fall(ball);
    const drag = ball.z > 0 ? 0.985 : 0.95; // the grass slows a rolling ball
    ball.vx *= drag; ball.vy *= drag;
    if (loose.kind === 'NET') {
      if ((ball.x - gx) * out > NET_DEPTH) { ball.x = gx + out * NET_DEPTH; ball.vx *= -0.06; ball.vy *= 0.3; } // the net gives, then drops it
      if (ball.vx * out < 0 && (ball.x - gx) * out < 0.5) { ball.x = gx + out * 0.5; ball.vx = 0; } // and it stays in there
      if (Math.abs(ball.y - GOAL.centreY) > GOAL.halfWidth - 0.2) { ball.y = GOAL.centreY + Math.sign(ball.y - GOAL.centreY) * (GOAL.halfWidth - 0.2); ball.vy *= -0.2; }
      if (ball.z > GOAL.height - 0.2) { ball.z = GOAL.height - 0.2; ball.vz = Math.min(0, ball.vz); }
    } else {
      if ((ball.x - gx) * out > 4.5) { ball.x = gx + out * 4.5; ball.vx *= -0.3; } // the boards
      if (ball.y < -3 || ball.y > 71) { ball.y = clamp(ball.y, -3, 71); ball.vy *= -0.3; }
    }
  }

  function moveBall() {
    if (S.shot) {
      // The real flight, starting from where the ball was drawn
      if (shot?.of !== S.shot) shot = { of: S.shot, dx: ball.x - S.ball.x, dy: ball.y - S.ball.y, start: S.ball.x };
      shot.dx *= 0.8; shot.dy *= 0.8;
      Object.assign(ball, { x: S.ball.x + shot.dx, y: S.ball.y + shot.dy, z: S.ball.z, vx: S.ball.vx, vy: S.ball.vy, vz: S.ball.vz });
      loose = null; pass = null; dead = null;
      return;
    }
    shot = null;
    if (S.dead) {
      if (dead?.of !== S.dead) dead = { of: S.dead, from: null };
      const left = S.dead.at - S.tick + S.pause, place = 16;
      if (loose && left > place) return run();
      // Thrown back and put on the spot in time for the restart
      const { spot } = S.dead;
      if (loose || dead.from) {
        dead.from ??= { x: ball.x, y: ball.y, left: Math.max(1, Math.min(left, place) - 3) };
        loose = null;
        const f = clamp(1 - (left - 3) / dead.from.left, 0, 1), s = f * f * (3 - 2 * f);
        const z = Math.min(5, Math.hypot(spot.x - dead.from.x, spot.y - dead.from.y) * 0.12) * 4 * f * (1 - f);
        Object.assign(ball, { x: dead.from.x + (spot.x - dead.from.x) * s, y: dead.from.y + (spot.y - dead.from.y) * s, z, vx: 0, vy: 0, vz: 0 });
        return undefined;
      }
      follow(ball, spot.x, spot.y, 45, 11, 26);
      fall(ball);
      return undefined;
    }
    dead = null; loose = null;
    if (S.pass) {
      if (pass?.of !== S.pass) pass = { of: S.pass, x: ball.x, y: ball.y };
      const to = people.get(S.pass.to.id) ?? S.pass.to, f = 1 - S.pass.left / S.pass.ticks;
      const { s, z } = passAt(f, Math.hypot(to.x - pass.x, to.y - pass.y));
      const x = pass.x + (to.x - pass.x) * s, y = pass.y + (to.y - pass.y) * s;
      ball.vx = clamp((x - ball.x) / DT, -26, 26); ball.vy = clamp((y - ball.y) / DT, -26, 26); ball.vz = 0;
      Object.assign(ball, { x, y, z });
      return undefined;
    }
    pass = null;
    if (S.owner && teams[S.owner.side].pitch.includes(S.owner)) return carried(S.owner);
    follow(ball, S.ball.x, S.ball.y, 45, 11, 26);
    return fall(ball);
  }

  return {
    // Call once after every engine step
    step() {
      if (S.phase === 'VAR_CHECK') { // everyone waits for the referee, but a ball on its way into the net still gets there
        if (events.slice(seen).some((e) => e.type === 'GOAL')) loose = { kind: 'NET', side: events.findLast((e) => e.type === 'GOAL').side };
        if (loose?.kind === 'NET') run();
        return;
      }
      readEvents();
      if (S.dead !== dead?.of) taker = S.dead ? takerOf(S.dead) : null;
      movePlayers();
      moveBall();
    },
    ball: () => ({ x: ball.x, y: ball.y, z: ball.z }),
    player: (p) => { const v = people.get(p.id); return v ? { x: v.x, y: v.y } : { x: p.x, y: p.y }; },
  };
}

module.exports = { createView, passAt };
