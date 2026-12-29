// Before kick-off: both teams come out from the two sides of the tunnel and line up, the home song plays and then
// the away song, the captains toss a coin, and everyone goes to his place. The server's players are already in
// place then, so this only changes what is drawn. No React, so it can be tested alone.
import { HZ } from './liveState.js';

export const SIDE_SECONDS = 5;
export const TOSS_FROM = SIDE_SECONDS * 2, TOSS_SECONDS = 4.6, SETTLE = 2.4;
const ROW_Y = 22, GAP = 0.13, WALK = 2.4;
const mix = (a, b, f) => { const k = Math.min(1, Math.max(0, f)); return a + (b - a) * k * k * (3 - 2 * k); };

// { side, offset } of the song to hear now, or null once both have been played
export function songNow(frame) {
  if (frame?.phase !== 'PRE_MATCH') return null;
  const t = frame.tick / HZ;
  if (t >= SIDE_SECONDS * 2) return null;
  return { side: t < SIDE_SECONDS ? 'home' : 'away', offset: t % SIDE_SECONDS };
}

export function walkout(frame) {
  if (frame?.phase !== 'PRE_MATCH') return frame;
  const t = frame.tick / HZ, place = { home: 0, away: 0 };
  if (t >= TOSS_FROM + TOSS_SECONDS + SETTLE) return frame;
  const players = frame.players.flatMap((p) => {
    const i = place[p.side]++, way = p.side === 'home' ? -1 : 1;
    const since = t - i * GAP;
    if (since < 0) return []; // still in the tunnel
    const door = { x: 52.5 + way * 9, y: 68 }, line = { x: 52.5 + way * (3 + i * 3.4), y: ROW_Y };
    // Up the pitch first, then along to his place in the row
    let x = mix(door.x, line.x, since / WALK), y = mix(door.y, line.y, since / WALK);
    if (i === 1) { // the captain
      const go = (t - TOSS_FROM) / 1.1;
      x = mix(x, 52.5 + way * 2.6, go); y = mix(y, 34, go);
    }
    const end = (t - TOSS_FROM - TOSS_SECONDS) / SETTLE;
    return [{ ...p, x: mix(x, p.x, end), y: mix(y, p.y, end) }];
  });
  return { ...frame, players };
}

// The coin in the air: { size, turn, up } `t` seconds after it was thrown. It comes towards the camera, then falls.
export const COIN_SECONDS = 2.2;
export function coinAt(t) {
  const f = Math.min(1, Math.max(0, t / COIN_SECONDS)), up = 4 * f * (1 - f);
  return { up, size: 0.35 + up * 1.5 + (f === 1 ? 0.65 : f * 0.65), turn: f === 1 ? 1 : Math.cos(f * f * 26 * Math.PI / 2 + f * 20), done: f === 1 };
}
