// Plays saved clips. No React, so it can be tested alone.
export function clipFrame(clip, index) {
  const f = clip.frames[Math.min(index, clip.frames.length - 1)];
  return {
    ball: { x: f[0] / 10, y: f[1] / 10, z: f[2] / 10 },
    players: clip.players.map((p, i) => ({ ...p, x: f[3 + i * 2], y: f[4 + i * 2] })).filter((p) => p.x !== null)
      .map((p) => ({ ...p, x: p.x / 10, y: p.y / 10 })),
  };
}

// The clip runs on after a goal; from this frame on we know how it ended
export const decided = (clip, index) => index >= (clip.decidedAt ?? clip.frames.length - 1);

export function caption(clip, name, club) {
  const who = name(clip.playerId);
  if (clip.result === 'GOAL') return { title: `GOAL! ${who}`, detail: clip.assistId ? `Assist: ${name(clip.assistId)}` : club };
  return { title: `${who} ${{ SAVED: 'is stopped by the goalkeeper', BLOCKED: 'is blocked', POST: 'hits the frame of the goal' }[clip.result] ?? 'misses'}`, detail: club };
}
