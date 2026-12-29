// The teams come out before kick-off: home for five seconds, then away, each to its own song. The server's
// players are already in place then, so this only changes what is drawn. No React, so it can be tested alone.
import { HZ } from './liveState.js';

export const SIDE_SECONDS = 5;
const TUNNEL = { x: 52.5, y: 68 }, ROW_Y = 20, GAP = 0.18, WALK = 2.6, SETTLE = 0.9;
const mix = (a, b, f) => a + (b - a) * Math.min(1, Math.max(0, f));

// { side, offset } of the song to hear now, or null once both teams are out
export function songNow(frame) {
  if (frame?.phase !== 'PRE_MATCH') return null;
  const t = frame.tick / HZ;
  if (t >= SIDE_SECONDS * 2) return null;
  return { side: t < SIDE_SECONDS ? 'home' : 'away', offset: t % SIDE_SECONDS };
}

export function walkout(frame) {
  if (!songNow(frame)) return frame;
  const t = frame.tick / HZ, place = { home: 0, away: 0 };
  const players = frame.players.flatMap((p) => {
    const i = place[p.side]++;
    const since = t - (p.side === 'home' ? 0 : SIDE_SECONDS) - i * GAP;
    if (since < 0) return []; // still in the tunnel
    const line = { x: 52.5 + (p.side === 'home' ? -1 : 1) * (4 + i * 3.6), y: ROW_Y };
    const f = since / WALK, end = (t - (SIDE_SECONDS * 2 - SETTLE)) / SETTLE;
    const x = mix(TUNNEL.x, line.x, f), y = mix(TUNNEL.y, line.y, f);
    return [{ ...p, x: mix(x, p.x, end), y: mix(y, p.y, end) }];
  });
  return { ...frame, players };
}
