// Screens a manager can pin to the Club Hub or open the game on. No React, so it can be tested alone.
export const PLACES = [
  { id: 'tactics', title: 'Tactics', icon: '⚽', go: ['squad', { tab: 'tactics' }] },
  { id: 'squad', title: 'Players', icon: '♟', go: ['squad'] },
  { id: 'market', title: 'Market', icon: '⌕', go: ['recruitment', { section: 'players' }] },
  { id: 'prep', title: 'Match Prep', icon: '◎', go: ['prep'] },
  { id: 'matches', title: 'Matches', icon: '◉', go: ['matches'] },
  { id: 'stats', title: 'Club Stats', icon: '▤', go: ['stats'] },
  { id: 'talent', title: 'Talents', icon: '◇', go: ['talent'] },
  { id: 'competitions', title: 'League', icon: '◆', go: ['competitions'] },
  { id: 'finance', title: 'Finance', icon: '¤', go: ['finance'] },
];
export const MAX_PINS = 3;
export const DEFAULTS = { pins: ['tactics', 'market', 'talent'], start: 'home' };
export const placeById = (id) => PLACES.find((p) => p.id === id);

// Saved text from the phone; anything unreadable or unknown falls back to the defaults
export function readShortcuts(text) {
  try {
    const saved = JSON.parse(text);
    const pins = [...new Set(saved.pins)].filter(placeById).slice(0, MAX_PINS);
    return { pins, start: placeById(saved.start) ? saved.start : 'home' };
  } catch { return DEFAULTS; }
}

// A fourth pin is refused rather than silently pushing one out
export function togglePin(pins, id) {
  if (pins.includes(id)) return pins.filter((x) => x !== id);
  return pins.length < MAX_PINS ? [...pins, id] : pins;
}
