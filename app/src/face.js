// Which face a player has. It comes from his id, so he looks the same on every screen and for every manager.
export const PARTS = { skin: 6, shape: 3, hair: 10, hairColor: 6, brow: 3, eyes: 3, mouth: 4, beard: 8, shirt: 6, ground: 6 };

export function faceOf(id) {
  let h = 2166136261;
  const next = () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16; return h >>> 0; };
  for (const c of String(id)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return Object.fromEntries(Object.entries(PARTS).map(([part, count]) => [part, next() % count]));
}
