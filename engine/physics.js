'use strict';
// Metres and seconds. x: 0..105 along the pitch, y: 0..68 across, z: height.
const { config } = require('../shared/rules');

const DT = 1 / config.match.tickHz;
const GRAVITY = 9.81, DRAG = 0.012;
const GOAL = { centreY: 34, halfWidth: 3.66, height: 2.44 };

// spinRpm > 0 curls to the kicker's left, < 0 to the right (a Trivela uses -spin).
// Below knuckleballMaxRpm there is no steady curl, only a side-to-side wobble.
function launch({ from, velocity, spinRpm = 0, km = 0.002, wobble = 6, phase = 0 }) {
  return { x: from.x, y: from.y, z: from.z ?? 0, vx: velocity.x, vy: velocity.y, vz: velocity.z, spinRpm, km, wobble, phase, t: 0 };
}

function stepBall(b) {
  const speed = Math.hypot(b.vx, b.vy) || 1e-9;
  const lateral = Math.abs(b.spinRpm) < config.match.knuckleballMaxRpm
    ? b.wobble * Math.sin(2 * Math.PI * 2.2 * b.t + b.phase)
    : b.km * (b.spinRpm * 2 * Math.PI / 60) * speed;
  const nx = -b.vy / speed, ny = b.vx / speed; // unit vector to the left of travel
  b.vx += (lateral * nx - DRAG * speed * b.vx) * DT;
  b.vy += (lateral * ny - DRAG * speed * b.vy) * DT;
  b.vz -= (GRAVITY + DRAG * speed * b.vz) * DT;
  b.x += b.vx * DT;
  b.y += b.vy * DT;
  b.z += b.vz * DT;
  if (b.z < 0) { b.z = 0; b.vz = -b.vz * 0.4; }
  b.t += DT;
  return b;
}

// Position where the flight crosses the vertical plane x = planeX, or null.
function crossing(shot, planeX) {
  const b = { ...shot };
  for (let i = 0; i < 80; i++) {
    const px = b.x, py = b.y, pz = b.z;
    stepBall(b);
    if ((px - planeX) * (b.x - planeX) <= 0 && b.x !== px) {
      const f = (planeX - px) / (b.x - px);
      return { y: py + (b.y - py) * f, z: pz + (b.z - pz) * f, t: b.t };
    }
  }
  return null;
}

// Finds the launch velocity that bends the ball onto the target point.
function aimAt({ from, target, speed, spinRpm, km, wobble, phase }) {
  const goalX = target.x;
  const aim = { y: target.y, z: target.z };
  let velocity;
  for (let i = 0; i < 6; i++) {
    const dx = goalX - from.x, dy = aim.y - from.y;
    const flat = Math.hypot(dx, dy);
    const t = flat / speed * 1.12;
    velocity = { x: dx / flat * speed, y: dy / flat * speed, z: (aim.z + 0.5 * GRAVITY * t * t) / t };
    const hit = crossing(launch({ from, velocity, spinRpm, km, wobble, phase }), goalX);
    if (!hit) break;
    aim.y += (target.y - hit.y) * 0.9;
    aim.z += (target.z - hit.z) * 0.9;
  }
  return velocity;
}

const onTarget = (hit) => Math.abs(hit.y - GOAL.centreY) < GOAL.halfWidth && hit.z < GOAL.height;

module.exports = { DT, GOAL, launch, stepBall, crossing, aimAt, onTarget };
