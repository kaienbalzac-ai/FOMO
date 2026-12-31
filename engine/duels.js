'use strict';
// Small sums the match uses: who stands in the way of a pass, how clean a first touch is, how long a wall is.
// Pure functions of positions and settings, so each one can be tested alone.
const { config } = require('../shared/rules');

const PLAY = config.match.play;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// Distance from a point to the line between two others, and how far along that line it is (0 at the start, 1 at the end)
function toLane(p, from, to) {
  const dx = to.x - from.x, dy = to.y - from.y, length = dx * dx + dy * dy || 1;
  const along = clamp(((p.x - from.x) * dx + (p.y - from.y) * dy) / length, 0, 1);
  return { along, away: Math.hypot(p.x - from.x - dx * along, p.y - from.y - dy * along) };
}

// Defenders who can put a foot in. A long ball flies over everyone in the middle of its way.
function inTheWay(foes, from, to, high) {
  return foes.map((f) => ({ f, ...toLane(f, from, to) }))
    .filter((x) => x.along > 0.12 && x.along < 0.88 && (!high || x.along < 0.2 || x.along > 0.8) && x.away < PLAY.lane.reach * (0.7 + (f(x.f, 'positioning') + f(x.f, 'pace')) / 400))
    .sort((a, b) => a.away - b.away);
}
const f = (p, name) => p.attrs?.[name] ?? p.ovr ?? 60;

// The chance that the ball runs away from him: a hard or high ball, a man on his back, a wet pitch, tired legs
function looseTouch({ control, length, pressure, weather = 0, tired = 0, chemistry = 0 }) {
  const T = PLAY.touch;
  return clamp(T.base + (length > 24 ? T.long : length / 24 * T.long * 0.3) + Math.max(0, 1 - pressure / 4) * T.pressed + weather + Math.max(0, tired - 0.4) * T.tired
    - (control - 60) / T.skill - chemistry * 0.0001, 0.005, 0.25);
}

const wallSize = (range) => clamp(Math.round(5 - (range - 18) / 5), 2, 5);

// Minutes the referee adds at the end, from the time every stop would take in a real match
const addedMinutes = (seconds) => clamp(Math.round(seconds / 60), ...config.match.stoppage.minutes);

// Ticks a man needs before he is up and running again. Quick, strong and fresh players are up first.
function downTicks([least, most], player, fatigue = 0) {
  const nimble = clamp((((player.attrs?.pace ?? player.ovr ?? 60) + (player.attrs?.strength ?? player.ovr ?? 60)) / 2 - 35) / 60, 0, 1);
  return Math.round((least + (most - least) * (1 - nimble)) * (1 + 0.25 * fatigue) * config.match.tickHz);
}

module.exports = { toLane, inTheWay, looseTouch, wallSize, addedMinutes, downTicks };
