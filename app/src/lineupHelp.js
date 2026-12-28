// Lineup helpers shared by the tactics pitch and live substitutions. No React, so they can be tested alone.
import { definitions } from '../../shared/tactics.js';

const F = definitions.familiarity;
const FIT = { NATURAL: 'NATURAL', SECONDARY: 'ACCOMPLISHED', OUT_OF_POSITION: 'UNFAMILIAR' };
export const FIT_COLOR = { NATURAL: '#C6FF34', ACCOMPLISHED: '#FACC15', UNFAMILIAR: '#F87171' };

export function fitTag(playerPosition, position) {
  const level = playerPosition === position ? 'NATURAL' : F.secondary[position]?.includes(playerPosition) ? 'SECONDARY' : 'OUT_OF_POSITION';
  return { tag: FIT[level], penalty: F.penaltyPercent[level] };
}

// Best first: overall rating after the out-of-position penalty, then the fresher, happier player.
// A goalkeeper only ever replaces a goalkeeper.
export function rankReplacements(players, position) {
  return players
    .filter((p) => (p.position === 'GK') === (position === 'GK'))
    .map((p) => {
      const fit = fitTag(p.position, position);
      return { player: p, ...fit, rating: Math.round((p.ovr ?? 0) * (1 - fit.penalty / 100)) };
    })
    .sort((a, b) => b.rating - a.rating || a.penalty - b.penalty || (b.player.energy ?? 0) - (a.player.energy ?? 0)
      || (b.player.morale ?? 0) - (a.player.morale ?? 0) || a.player.name.localeCompare(b.player.name));
}

// 5 columns by 7 rows; the bottom row is the goalkeeper's. x runs up the pitch (0-105), y across it (0-68).
export const GRID = { cols: 5, rows: 7 };
const ROW_X = [5, 19, 31, 43, 55, 67, 79];
const COL_Y = [6.8, 20.4, 34, 47.6, 61.2];
const nearest = (list, v) => list.reduce((best, item, i) => (Math.abs(item - v) < Math.abs(list[best] - v) ? i : best), 0);
export const cellOf = ({ x, y }) => ({ row: nearest(ROW_X, x), col: nearest(COL_Y, y) });

// Finishes a drag. `origin` is where the player started. Dropping on someone swaps the two players;
// an empty cell takes the player; the goalkeeper stays in goal and nobody else goes there.
export function dropPlayer(slots, slotId, origin, isKeeper) {
  const moved = slots.find((s) => s.slotId === slotId);
  const back = slots.map((s) => (s.slotId === slotId ? { ...s, ...origin } : s));
  const cell = cellOf(moved);
  if (isKeeper(moved) || cell.row === 0) return back;
  const other = slots.find((s) => s.slotId !== slotId && !isKeeper(s) && cellOf(s).row === cell.row && cellOf(s).col === cell.col);
  if (other) {
    return back.map((s) => (s.slotId === slotId ? { ...s, playerId: other.playerId }
      : s.slotId === other.slotId ? { ...s, playerId: moved.playerId } : s));
  }
  return slots.map((s) => (s.slotId === slotId ? { ...s, x: ROW_X[cell.row], y: COL_Y[cell.col] } : s));
}
