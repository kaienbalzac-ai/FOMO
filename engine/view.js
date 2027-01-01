'use strict';
// What the match looks like. The engine decides who has the ball and who scores; this turns those facts into
// movement: passes that roll and slow down, long balls that bounce, a first touch, a ball that stays in the net,
// and players who run instead of jumping to a new place. It never changes the match, and it uses no randomness.
const P = require('./physics');

const { DT, GOAL } = P;
const GRAVITY = 9.81;
const NET_DEPTH = 2; // metres behind the line
const CELEBRATE = 78, LATE = 138; // ticks the scorers celebrate before walking back
const GROUND = 40, SLIDE = 15; // ticks a fouled man stays down, and the man who slid in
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
  const rooted = new Map(); // player id -> tick until which he stays where he fell
  const leaving = new Map(); // sent off: player id -> { side, at, hand } until he has walked off the pitch
  let shown = [], crowd = null; // who is on the pitch, and who runs to the referee
  let scuffle = null, seen = 0, pass = null, loose = null, party = null, touch = 0, shot = null, dead = null, taker = null;

  function readEvents() {
    for (; seen < events.length; seen++) {
      const e = events[seen];
      if (e.type === 'GOAL' || e.type === 'SHOOTOUT_GOAL') {
        loose = { kind: 'NET', side: e.side };
        party = { side: e.side, id: e.playerId, late: !!e.detail?.late, until: S.tick + (e.detail?.late ? LATE : CELEBRATE), y: ball.y < 34 ? 6 : 62 };
      }
      if (e.type === 'GOAL_DISALLOWED') party = null;
      if (e.type === 'FOUL') {
        rooted.set(e.detail.victimId, S.tick + (e.detail.down ?? GROUND));
        rooted.set(e.playerId, S.tick + SLIDE);
      }
      if (e.type === 'HANDBALL') leaving.set(e.playerId, { side: e.side, at: S.tick, hand: { x: e.detail.x, y: e.detail.y } });
      if (e.type === 'RED_CARD' && !leaving.has(e.playerId)) leaving.set(e.playerId, { side: e.side, at: S.tick });
      // Both sides run together and push. It goes on until the referee has them apart.
      if (e.type === 'SCUFFLE') scuffle = { until: S.tick + 96, ids: [...e.detail.groups.home, ...e.detail.groups.away], home: new Set(e.detail.groups.home), x: e.detail.x, y: e.detail.y };
      if (e.type === 'INJURY') rooted.set(e.playerId, S.tick + 90);
      // The two nearest team-mates go to the referee and complain
      // After a plain foul it is one man, and not every time. A card or a penalty brings more of them.
      const plain = e.type === 'FOUL' || e.type === 'OFFSIDE';
      if ((/_CARD$|^PENALTY_AWARDED$/.test(e.type) || (plain && e.seq % 2 === 0)) && S.dead && !(plain && crowd && S.tick < crowd.until)) {
        const side = e.type === 'PENALTY_AWARDED' ? (e.side === 'home' ? 'away' : 'home') : e.side, { spot } = S.dead;
        const far = (p) => { const v = people.get(p.id); return v ? Math.hypot(v.x - spot.x, v.y - spot.y) : 99; };
        crowd = { until: S.tick + (e.type === 'PENALTY_AWARDED' ? 84 : plain ? 50 : 72), ids: teams[side].pitch.filter((p) => p.position !== 'GK' && p.id !== e.playerId).sort((a, b) => far(a) - far(b)).slice(0, e.type === 'PENALTY_AWARDED' ? 4 : plain ? 1 : 3).map((p) => p.id), x: ball.x, y: ball.y };
      }
      // Over a line: it rolls on until it stops at the boards
      if (['THROW_IN', 'GOAL_KICK', 'CORNER_AWARDED'].includes(e.type) && !loose && S.dead) {
        const toGoal = e.type !== 'THROW_IN', edge = toGoal ? (S.dead.spot.x < 52.5 ? 0 : 105) : (S.dead.spot.y < 34 ? 0 : 68);
        const out = edge ? 1 : -1, inside = Math.max(0, (edge - (toGoal ? ball.x : ball.y)) * out);
        const pace = inside * 1.6 + 3.2;
        if (toGoal) { ball.vx = out * Math.max(pace, ball.vx * out); ball.vy *= 0.5; } else { ball.vy = out * Math.max(pace, ball.vy * out); ball.vx *= 0.5; }
        ball.vx = clamp(ball.vx, -22, 22); ball.vy = clamp(ball.vy, -22, 22);
        loose = { kind: 'OUT', side: e.side };
      }
      if (e.type === 'MISS' || e.type === 'SHOOTOUT_MISS') loose ??= { kind: 'OUT', side: e.side };
      if (e.type === 'SAVE') loose = { kind: 'HELD', side: e.side };
      if (e.type === 'CORNER_AWARDED' && loose?.kind === 'HELD') { // pushed round the post
        loose = { kind: 'OUT', side: e.side };
        ball.vx *= 0.35; ball.vy = (S.dead?.spot.y ?? 0) < 34 ? -9 : 9; ball.vz = 3;
      }
    }
  }

  // A check: nobody knows yet, and everyone stops where he is until the referee has decided
  function standBy() {
    for (const p of shown) { const v = people.get(p.id); v.vx = 0; v.vy = 0; }
  }

  // Two men never stand on one spot, so every number can be read, even in a full box. A man who is fixed stays,
  // and the man on the ball may have an opponent closer to him.
  const ROOM = 2.6, DUEL = 1.5;
  function spread(aims) {
    for (let round = 0; round < 4; round++) for (let i = 0; i < aims.length; i++) for (let k = i + 1; k < aims.length; k++) {
      const a = aims[i], b = aims[k];
      if (a.fixed && b.fixed) continue;
      let dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
      const room = a.duel || b.duel ? DUEL : ROOM;
      if (d >= room) continue;
      if (d < 0.01) { dx = 0; dy = k % 2 ? 1 : -1; d = 1; }
      const move = (room - Math.min(d, room)) * (a.fixed || b.fixed ? 1 : 0.5);
      if (!a.fixed) { a.x -= dx / d * move; a.y -= dy / d * move; }
      if (!b.fixed) { b.x += dx / d * move; b.y += dy / d * move; }
    }
    // Making room never brings an opponent nearer to the ball than the laws allow
    const d = S.dead;
    if (d && ['FREE_KICK', 'INDIRECT', 'PENALTY', 'KICK_OFF', 'CORNER'].includes(d.kind)) for (const a of aims) {
      if ((a.p.side === d.side && d.kind !== 'PENALTY') || a.fixed) continue;
      const x = a.x - d.spot.x, y = a.y - d.spot.y, far = Math.hypot(x, y), was = Math.hypot(a.p.x - d.spot.x, a.p.y - d.spot.y);
      if (was >= 9.1 && far < 9.3 && far > 0.1) { a.x = d.spot.x + x / far * 9.3; a.y = d.spot.y + y / far * 9.3; }
    }
  }

  function movePlayers() {
    const aims = [];
    shown = ['home', 'away'].flatMap((side) => teams[side].pitch.map((p) => ({ id: p.id, side, keeper: p.position === 'GK' })));
    for (const side of ['home', 'away']) for (const p of teams[side].pitch) {
      let v = people.get(p.id);
      if (!v) {
        // A substitute runs on from the side; at the very start everyone is already in place
        const off = S.tick > 1 && S.owner !== p && S.pass?.to !== p;
        v = { x: off ? 52.5 : p.x, y: off ? 68 : p.y, vx: 0, vy: 0 };
        people.set(p.id, v);
      }
      let x = p.x, y = p.y, top = null;
      if (scuffle && S.tick < scuffle.until && scuffle.ids.includes(p.id)) { // chest to chest, back and forth
        const mine = scuffle.home.has(p.id), i = scuffle.ids.indexOf(p.id) % 4, rock = Math.sin(S.tick * 0.16 + i) * 0.5;
        x = scuffle.x + 2.5 + (mine ? -0.9 : 0.9) + rock; y = scuffle.y - 2.4 + i * 1.5; top = 7.5;
      }
      else if (S.tick < Math.max(rooted.get(p.id) ?? 0, p.downUntil ?? 0)) { x = v.x + v.vx * 0.12; y = v.y + v.vy * 0.12; top = 3; } // he slides to a stop and lies there
      else if (party?.late && S.tick < party.until && p.side === party.side) {
        // The last minute: the scorer runs to the crowd, and every one of them, the goalkeeper too, runs to him
        const gx = goalX(party.side), back = gx === 105 ? -1 : 1, i = teams[side].pitch.indexOf(p), edge = party.y < 34 ? 2.5 : 65.5;
        const at = { x: gx + back * 14, y: edge };
        if (p.id === party.id) ({ x, y } = at);
        else { const turn = i * 2.4, r = 1.3 + (i % 3) * 0.9; x = at.x + Math.cos(turn) * r * 1.3; y = clamp(at.y + Math.sin(turn) * r, 0.5, 67.5); }
        top = p.id === party.id ? 8.6 : 11.5;
      } else if (party && S.tick < party.until && p.side === party.side && p.position !== 'GK') {
        // The scorer heads for the corner flag, and the others follow him
        const gx = goalX(party.side), back = gx === 105 ? -1 : 1, i = teams[side].pitch.indexOf(p);
        if (p.id === party.id) { x = gx + back * 5; y = party.y; }
        else if (Math.abs(v.x - gx) < 60) { x = gx + back * (8 + (i % 4) * 2.2); y = party.y + (party.y < 34 ? 1 : -1) * ((i % 3) * 2.4); }
      } else if (crowd && S.tick < crowd.until && crowd.ids.includes(p.id)) { // around the referee, who stands about three metres from the ball
        const i = crowd.ids.indexOf(p.id), turn = i * 1.6 + 0.6;
        x = crowd.x + (crowd.x > 52.5 ? -3 : 3) + Math.cos(turn) * 2.6; y = crowd.y + (crowd.y > 34 ? -3 : 3) + Math.sin(turn) * 2.2; top = 6;
      }
      else if (S.dead && p === taker && S.dead.kind === 'KICK_OFF') { x = S.dead.spot.x; y = S.dead.spot.y; }
      else if (S.dead?.kind === 'CORNER' && S.pause < 40 && Math.abs(p.x - S.dead.spot.x) < 18 && p !== taker) { // pushing and pulling in the box while they wait
        const i = teams[side].pitch.indexOf(p) + (side === 'home' ? 0 : 5);
        x += Math.sin(S.tick * 0.22 + i * 1.7) * 0.55; y += Math.cos(S.tick * 0.17 + i * 2.3) * 0.7;
      }
      else if (S.shot && p === S.shot.keeper) { // off his line and across the goal with the ball
        const gx = goalX(S.shot.side);
        x = gx + (gx === 105 ? -0.8 : 0.8);
        y = 34 + clamp((ball.y - 34) * 0.7, -3, 3);
      }
      const busy = top !== null || (party && S.tick < party.until && p.side === party.side);
      aims.push({ p, v, x, y, top, fixed: busy || p.position === 'GK' || p === taker || (S.dead && p.position === 'GK') || p === S.owner || S.pass?.to === p, duel: p === S.owner || S.pass?.to === p });
    }
    if (S.phase !== 'PRE_MATCH') spread(aims);
    for (const { p, v, x, y, top } of aims) {
      const far = Math.hypot(x - v.x, y - v.y);
      // Quick men reach a higher speed and turn more sharply; tired legs lose a little of both. Slower ones take a wider arc.
      const legs = clamp(((p.attrs?.pace ?? p.ovr ?? 60) - 30) / 65, 0, 1) - (p.fatigue ?? 0) * 0.35, grip = 40 + legs * 34;
      // Everyone is back in his place when the whistle goes for a kick-off
      const left = S.dead?.kind === 'KICK_OFF' ? (S.dead.at - S.tick + S.pause) * DT : 0;
      follow(v, x, y, grip, 2 * Math.sqrt(grip), top ?? Math.max(far > 12 ? 15 : 9.4 + legs * 2.6, left ? Math.min(15.5, far / Math.max(0.3, left - 1)) : 0));
    }
  }

  // A man who is sent off cannot believe it, and then walks off the shortest way
  function walkOff() {
    for (const [id, l] of leaving) {
      const v = people.get(id), since = S.tick - l.at;
      if (!v || since > 400) { leaving.delete(id); continue; }
      if (l.hand && since < 24) follow(v, l.hand.x, l.hand.y, 260, 24, 15);
      else if (since < 50) follow(v, v.x, v.y, 30, 10, 2);
      else {
        const ways = [[v.x, -3], [v.x, 71], ...(v.x < 20 ? [[-4, v.y < 34 ? 24 : 44]] : v.x > 85 ? [[109, v.y < 34 ? 24 : 44]] : [])].sort((a, b) => Math.hypot(a[0] - v.x, a[1] - v.y) - Math.hypot(b[0] - v.x, b[1] - v.y));
        l.to ??= ways[0];
        follow(v, l.to[0], l.to[1], 12, 7, 4.2);
        if (v.y < -1.5 || v.y > 69.5 || v.x < -2.5 || v.x > 107.5) { leaving.delete(id); continue; }
      }
      shown.push({ id, side: l.side, keeper: false, leaving: true });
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
    const gx = loose.kind === 'NET' ? goalX(loose.side) : ball.x < 52.5 ? 0 : 105, out = gx === 105 ? 1 : -1;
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
      if (dead?.of !== S.dead) dead = { of: S.dead, from: null, carry: false };
      const left = S.dead.at - S.tick + S.pause, kind = S.dead.kind;
      // How long before the kick the ball is back: somebody has to fetch it first
      const back = { THROW_IN: 40, GOAL_KICK: 62, CORNER: 84 }[kind] ?? 16, place = back;
      if (loose && left > place) return run();
      // Thrown back and put on the spot in time for the restart
      const { spot } = S.dead;
      // A throw-in: he picks it up and holds it behind his head
      if (kind === 'THROW_IN' && taker && left < 26) {
        const v = people.get(taker.id);
        if (v && Math.hypot(v.x - spot.x, v.y - spot.y) < 3) { loose = null; dead.from = null; follow(ball, v.x, v.y, 120, 20, 26); ball.vz = 0; ball.z += (2.1 - ball.z) * 0.25; return undefined; }
      }
      if (loose || (dead.from && S.tick - dead.from.at <= dead.from.ticks)) {
        dead.from ??= { x: ball.x, y: ball.y, at: S.tick, ticks: Math.max(1, Math.min(left - 3, 16)) };
        loose = null;
        const f = clamp((S.tick - dead.from.at) / dead.from.ticks, 0, 1), s = f * f * (3 - 2 * f);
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
      const to = S.pass.drop ?? people.get(S.pass.to.id) ?? S.pass.to, f = 1 - S.pass.left / S.pass.ticks;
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
        standBy();
        return;
      }
      readEvents();
      if (S.dead !== dead?.of) taker = S.dead ? takerOf(S.dead) : null;
      movePlayers();
      walkOff();
      moveBall();
    },
    ball: () => ({ x: ball.x, y: ball.y, z: ball.z }),
    players: () => shown.map(({ id, side }) => { const v = people.get(id); return { id, side, x: v.x, y: v.y }; }),
    player: (p) => { const v = people.get(p.id); return v ? { x: v.x, y: v.y } : { x: p.x, y: p.y }; },
  };
}

module.exports = { createView, passAt };
