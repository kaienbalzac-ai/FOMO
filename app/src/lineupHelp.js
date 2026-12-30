// Lineup helpers shared by the tactics pitch and live substitutions. No React, so they can be tested alone.
import { definitions, gridFormationId, minimumDefenders, pitchCells, presetCells } from '../../shared/tactics.js';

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

// Who should go off, and for whom: the tired and the ones playing badly, when somebody who fits is waiting
export function recommendSubs(playing, bench) {
  const used = new Set();
  return playing.filter((p) => p.position !== 'GK' && p.rating !== null).map((p) => {
    const poor = Math.max(0, 6.4 - p.rating) * 2, tired = Math.max(0, 45 - (p.energy ?? 100)) / 12;
    return { p, need: poor + tired, why: tired > poor ? 'Tired' : 'Playing badly' };
  }).filter((x) => x.need > 0.3).sort((a, b) => b.need - a.need).flatMap(({ p, why }) => {
    const best = rankReplacements(bench.filter((x) => !used.has(x.id)), p.place ?? p.position)[0];
    if (!best || best.tag === 'UNFAMILIAR' || best.rating < (p.ovr ?? 0) * 0.88) return [];
    used.add(best.player.id);
    return [{ out: p, in: best.player, why }];
  });
}

// The pitch on screen: defence, three rows of midfield (DMF, CMF, AMF) and attack, with the goalkeeper below.
// The wing forwards stand a little higher than the attacking midfielders, so that row is plainly midfield.
// `top` and `left` are percentages; the match engine uses its own coordinates.
const ROW_TOP = [77, 61, 45, 28.5, 7.5], WING_TOP = 22;
const NAMES = ['LB', 'CB', 'CB', 'CB', 'RB', 'LWB', 'DMF', 'DMF', 'DMF', 'RWB', 'LMF', 'CMF', 'CMF', 'CMF', 'RMF', 'LWF', 'AMF', 'AMF', 'AMF', 'RWF', 'CF', 'CF', 'CF', 'CF', 'CF'];
export const CELLS = pitchCells.map(([id, position], i) => ({ id, position, name: NAMES[i], top: ['AML', 'AMR'].includes(id) ? WING_TOP : ROW_TOP[Math.floor(i / 5)], left: 10 + (i % 5) * 20 }));
export const KEEPER = { id: 'GK', position: 'GK', name: 'GK', top: 93, left: 50 };
// The three rows of midfield, to be marked on the pitch
export const MIDFIELD = [['AMF', ROW_TOP[3]], ['CMF', ROW_TOP[2]], ['DMF', ROW_TOP[1]]];
const places = new Map([KEEPER, ...CELLS].map((cell) => [cell.id, cell]));
export const placeOf = (slotId) => places.get(slotId);
export const nearestCell = (left, top) => CELLS.reduce((best, cell) => (
  Math.hypot(cell.left - left, cell.top - top) < Math.hypot(best.left - left, best.top - top) ? cell : best));

const coordinates = new Map(pitchCells.map(([id, , x, y]) => [id, { x, y }]));
// One phase of a tactic, given which player stands in which cell
export function gridPhase(phase, playerByCell) {
  const outfield = [...playerByCell].filter(([id]) => id !== 'GK');
  return {
    ...phase,
    formationId: gridFormationId(outfield.map(([id]) => id)),
    slots: [{ slotId: 'GK', playerId: playerByCell.get('GK'), x: 5, y: 34 },
      ...outfield.map(([slotId, playerId]) => ({ slotId, playerId, ...coordinates.get(slotId) }))],
  };
}
// Older tactics were saved against a named formation; put each player in the matching cell
export function toGrid(phase) {
  if (phase.formationId.startsWith('GRID:') || !phase.slots.length) return phase;
  const cells = presetCells(phase.formationId);
  return gridPhase(phase, new Map(phase.slots.map((s) => [s.slotId === 'GK' ? 'GK' : cells.get(s.slotId), s.playerId])));
}

const isDefender = (id) => pitchCells.findIndex(([cell]) => cell === id) < 5;
// Moves a player to another cell. Someone already there swaps with them.
// Returns null when the move is not allowed: the goalkeeper stays put, and some defenders must stay back.
export function movePlayer(phase, from, to) {
  if (from === to || from === 'GK' || to === 'GK') return null;
  const byCell = new Map(phase.slots.map((s) => [s.slotId, s.playerId]));
  const moving = byCell.get(from);
  if (byCell.has(to)) byCell.set(from, byCell.get(to)); else byCell.delete(from);
  byCell.set(to, moving);
  if ([...byCell.keys()].filter((id) => id !== 'GK' && isDefender(id)).length < minimumDefenders) return null;
  return gridPhase(phase, byCell);
}

const column = (id) => pitchCells.findIndex(([cell]) => cell === id) % 5;
const row = (id) => Math.floor(pitchCells.findIndex(([cell]) => cell === id) / 5);
const metres = (a, b) => Math.hypot(coordinates.get(a).x - coordinates.get(b).x, coordinates.get(a).y - coordinates.get(b).y);
const LONG_RUN = 38;

// Plain warnings about the two shapes together. `level` is BAD or CARE; `cells` are the places to mark on the pitch.
// roleOf(playerId) gives the attacking role, because a winger who cuts inside ends up in the next player's space.
export function shapeWarnings(inPossession, outOfPossession, roleOf = () => null, nameOf = (id) => id) {
  const list = [];
  const look = (phase, when) => {
    const slots = phase.slots.filter((x) => x.slotId !== 'GK');
    const cells = slots.map((x) => x.slotId);
    for (const [col, side] of [[0, 'left'], [4, 'right']]) {
      if (cells.some((id) => column(id) === col)) continue;
      list.push(when === 'WITH'
        ? { when, level: 'CARE', cells: [], side, text: `Nobody gives width on the ${side} when you attack.` }
        : { when, level: 'BAD', cells: [], side, text: `The ${side} side is open when you defend.` });
    }
    for (const col of [1, 2, 3]) {
      const stack = cells.filter((id) => column(id) === col);
      if (stack.length >= 4) list.push({ when, level: 'CARE', cells: stack, text: `${stack.length} players stand in one line. They may get in each other's way.` });
    }
    if (cells.filter((id) => row(id) >= 1 && row(id) <= 2).length < 2) {
      list.push({ when, level: 'BAD', cells: [], text: when === 'WITH' ? 'Too few midfielders. Passing out of defence will be hard.' : 'Too few midfielders. There is a big gap in front of your defence.' });
    }
    if (when !== 'WITH') return;
    for (const wide of slots.filter((x) => [0, 4].includes(column(x.slotId)) && roleOf(x.playerId) === 'INSIDE_FORWARD')) {
      const inside = slots.find((x) => row(x.slotId) === row(wide.slotId) && column(x.slotId) === (column(wide.slotId) === 0 ? 1 : 3));
      if (inside) list.push({ when, level: 'CARE', cells: [wide.slotId, inside.slotId], text: `${nameOf(wide.playerId)} cuts inside into ${nameOf(inside.playerId)}'s space.` });
    }
  };
  look(inPossession, 'WITH');
  look(outOfPossession, 'WITHOUT');
  for (const move of shapeMoves(inPossession, outOfPossession)) {
    if (move.distance > LONG_RUN) list.push({ when: 'BOTH', level: 'CARE', cells: [move.from, move.to], text: `${nameOf(move.playerId)} has a very long run between the two shapes and will tire.` });
  }
  return list.sort((a, b) => (a.level === 'BAD' ? 0 : 1) - (b.level === 'BAD' ? 0 : 1));
}

// Who changes place when the ball is won
export function shapeMoves(inPossession, outOfPossession) {
  const attack = new Map(inPossession.slots.map((x) => [x.playerId, x.slotId]));
  return outOfPossession.slots.filter((x) => x.slotId !== 'GK' && attack.has(x.playerId) && attack.get(x.playerId) !== 'GK')
    .map((x) => ({ playerId: x.playerId, from: x.slotId, to: attack.get(x.playerId), distance: metres(x.slotId, attack.get(x.playerId)) }))
    .filter((x) => x.from !== x.to);
}
