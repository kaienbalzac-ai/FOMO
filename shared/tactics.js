'use strict';
const { config } = require('./rules');

const definitions = config.tactics;
const formations = new Map(definitions.formations.map((formation) => [formation.id, formation]));
const styles = new Map(definitions.styles.map((style) => [style.id, style]));

const roles = [
  { id: 'GK_DISTRIBUTOR', name: 'Distributor', phase: 'IP', positions: ['GK'], attributes: ['kicking', 'passing', 'decisions'] },
  { id: 'GK_LINE_KEEPER', name: 'Line Keeper', phase: 'OOP', positions: ['GK'], attributes: ['reflexes', 'handling', 'positioning'] },
  { id: 'GK_SWEEPER', name: 'Sweeper Keeper', phase: 'OOP', positions: ['GK'], attributes: ['pace', 'decisions', 'positioning'] },
  { id: 'LIBERO', name: 'Libero', phase: 'IP', positions: ['CB'], attributes: ['passing', 'technique', 'decisions'] },
  { id: 'BALL_PLAYING_CB', name: 'Ball-Playing Defender', phase: 'IP', positions: ['CB'], attributes: ['passing', 'decisions', 'positioning'] },
  { id: 'CENTRAL_DEFENDER', name: 'Central Defender', phase: 'IP', positions: ['CB'], attributes: ['tackling', 'aerial', 'positioning'] },
  { id: 'STOPPER', name: 'Stopper', phase: 'OOP', positions: ['CB'], attributes: ['tackling', 'aggression', 'strength'] },
  { id: 'COVER_DEFENDER', name: 'Cover Defender', phase: 'OOP', positions: ['CB'], attributes: ['pace', 'positioning', 'decisions'] },
  { id: 'MAN_MARKER', name: 'Man Marker', phase: 'OOP', positions: ['CB', 'DM'], attributes: ['positioning', 'decisions', 'tackling'], enforcesInstructions: ['TIGHT_MARKING'] },
  { id: 'WING_BACK', name: 'Wing-Back', phase: 'IP', positions: ['FB'], attributes: ['pace', 'crossing', 'stamina'] },
  { id: 'INVERTED_FULLBACK', name: 'Inverted Full-Back', phase: 'IP', positions: ['FB'], attributes: ['passing', 'decisions', 'positioning'] },
  { id: 'FULLBACK', name: 'Full-Back', phase: 'IP', positions: ['FB'], attributes: ['tackling', 'positioning', 'stamina'] },
  { id: 'TRACKING_FULLBACK', name: 'Tracking Full-Back', phase: 'OOP', positions: ['FB'], attributes: ['stamina', 'pace', 'positioning'] },
  { id: 'PRESSING_FULLBACK', name: 'Pressing Full-Back', phase: 'OOP', positions: ['FB'], attributes: ['tackling', 'aggression', 'stamina'] },
  { id: 'ROAMING_PLAYMAKER', name: 'Roaming Playmaker', phase: 'IP', positions: ['DM', 'CM'], attributes: ['stamina', 'passing', 'technique'] },
  { id: 'ANCHOR', name: 'Anchor', phase: 'IP', positions: ['DM'], attributes: ['positioning', 'tackling', 'decisions'] },
  { id: 'DEEP_PLAYMAKER', name: 'Deep-Lying Playmaker', phase: 'IP', positions: ['DM', 'CM'], attributes: ['passing', 'creativity', 'decisions'] },
  { id: 'BALL_WINNER', name: 'Ball-Winner', phase: 'IP', positions: ['DM', 'CM'], attributes: ['tackling', 'stamina', 'aggression'] },
  { id: 'SCREEN', name: 'Defensive Screen', phase: 'OOP', positions: ['DM', 'CM'], attributes: ['positioning', 'decisions', 'teamwork'] },
  { id: 'PRESSING_MIDFIELDER', name: 'Pressing Midfielder', phase: 'OOP', positions: ['DM', 'CM', 'AM'], attributes: ['stamina', 'teamwork', 'tackling'] },
  { id: 'BOX_TO_BOX', name: 'Box-to-Box Midfielder', phase: 'IP', positions: ['CM'], attributes: ['stamina', 'movement', 'teamwork'] },
  { id: 'MEZZALA', name: 'Mezzala', phase: 'IP', positions: ['CM', 'AM'], attributes: ['movement', 'technique', 'creativity'] },
  { id: 'ADVANCED_PLAYMAKER', name: 'Advanced Playmaker', phase: 'IP', positions: ['AM', 'CM'], attributes: ['creativity', 'passing', 'technique'] },
  { id: 'ENGANCHE', name: 'Static Playmaker', phase: 'IP', positions: ['AM'], attributes: ['passing', 'creativity', 'decisions'] },
  { id: 'SHADOW_STRIKER', name: 'Shadow Striker', phase: 'IP', positions: ['AM'], attributes: ['movement', 'shooting', 'pace'] },
  { id: 'INSIDE_FORWARD', name: 'Inside Forward', phase: 'IP', positions: ['W'], attributes: ['dribbling', 'movement', 'shooting'], enforcesInstructions: ['DRIBBLE_MORE'] },
  { id: 'WINGER', name: 'Winger', phase: 'IP', positions: ['W'], attributes: ['pace', 'crossing', 'dribbling'], enforcesInstructions: ['STAY_WIDER'] },
  { id: 'WIDE_PLAYMAKER', name: 'Wide Playmaker', phase: 'IP', positions: ['W', 'AM'], attributes: ['passing', 'creativity', 'technique'] },
  { id: 'TRACKING_WINGER', name: 'Tracking Winger', phase: 'OOP', positions: ['W'], attributes: ['stamina', 'teamwork', 'pace'] },
  { id: 'PRESSING_WINGER', name: 'Pressing Winger', phase: 'OOP', positions: ['W'], attributes: ['stamina', 'tackling', 'aggression'] },
  { id: 'ADVANCED_FORWARD', name: 'Advanced Forward', phase: 'IP', positions: ['ST'], attributes: ['shooting', 'movement', 'pace'] },
  { id: 'POACHER', name: 'Poacher', phase: 'IP', positions: ['ST'], attributes: ['shooting', 'movement', 'decisions'] },
  { id: 'COMPLETE_FORWARD', name: 'Complete Forward', phase: 'IP', positions: ['ST'], attributes: ['shooting', 'technique', 'strength', 'movement'] },
  { id: 'FALSE_NINE', name: 'False Nine', phase: 'IP', positions: ['ST'], attributes: ['technique', 'passing', 'creativity'] },
  { id: 'TARGET_FORWARD', name: 'Target Forward', phase: 'IP', positions: ['ST'], attributes: ['strength', 'aerial', 'shooting'], enforcesInstructions: ['HOLD_UP_BALL'] },
  { id: 'DEEP_FORWARD', name: 'Deep-Lying Forward', phase: 'IP', positions: ['ST'], attributes: ['passing', 'technique', 'movement'] },
  { id: 'PRESSING_FORWARD', name: 'Pressing Forward', phase: 'OOP', positions: ['ST'], attributes: ['stamina', 'teamwork', 'tackling'] },
  { id: 'CHANNEL_BLOCKER', name: 'Channel Blocker', phase: 'OOP', positions: ['ST'], attributes: ['positioning', 'decisions', 'teamwork'] },
  { id: 'NO_NONSENSE_CB', name: 'No-Nonsense Defender', phase: 'IP', positions: ['CB'], attributes: ['aerial', 'strength', 'tackling'] },
  { id: 'NO_NONSENSE_FULLBACK', name: 'No-Nonsense Full-Back', phase: 'IP', positions: ['FB'], attributes: ['tackling', 'positioning', 'strength'] },
  { id: 'CARRILERO', name: 'Carrilero', phase: 'IP', positions: ['CM'], attributes: ['stamina', 'teamwork', 'positioning'] },
  { id: 'INVERTED_WINGER', name: 'Inverted Winger', phase: 'IP', positions: ['W'], attributes: ['dribbling', 'passing', 'shooting'] },
  { id: 'WIDE_TARGET', name: 'Wide Target Forward', phase: 'IP', positions: ['W'], attributes: ['aerial', 'strength', 'crossing'] },
  { id: 'RAUMDEUTER', name: 'Raumdeuter', phase: 'IP', positions: ['W'], attributes: ['movement', 'decisions', 'shooting'] },
];
// What each role changes on the pitch, and what it gives and costs in plain words.
// up: metres further forward · inside: how far he comes in from the side (below 0: wider) · ask: how often he is
// passed to · shot, dribble, tire: his share of each · forward: how much he looks for the pass ahead
const roleWork = {
  GK_DISTRIBUTOR: { good: 'Starts attacks with good passes', bad: 'Nothing extra in goal' },
  GK_LINE_KEEPER: { good: 'Stays on his line for shots', bad: 'Leaves space behind the defence' },
  GK_SWEEPER: { good: 'Suits a quick keeper who decides well', bad: 'A slow keeper suffers' },
  CENTRAL_DEFENDER: { good: 'Safe and simple', bad: 'Adds little to attacks' },
  BALL_PLAYING_CB: { forward: 0.12, good: 'Passes forward from the back', bad: 'More risky passes near your goal' },
  LIBERO: { up: 7, forward: 0.1, ask: 1.1, tire: 1.08, good: 'Steps into midfield with the ball', bad: 'Leaves a gap behind him' },
  STOPPER: { up: 3, good: 'Meets the striker early', bad: 'Space behind him' },
  COVER_DEFENDER: { good: 'Covers the space behind', bad: 'Gives the striker time' },
  MAN_MARKER: { good: 'Follows one man everywhere', bad: 'Can be pulled out of place' },
  FULLBACK: { good: 'Balanced on both sides of the ball', bad: 'No real strength' },
  WING_BACK: { up: 9, inside: -0.1, tire: 1.12, good: 'Runs up the whole side and crosses', bad: 'Tires faster, open behind' },
  INVERTED_FULLBACK: { up: 3, inside: 0.45, ask: 1.1, good: 'An extra man in midfield', bad: 'No width from him' },
  TRACKING_FULLBACK: { good: 'Follows the winger', bad: 'Wins the ball late' },
  PRESSING_FULLBACK: { up: 3, tire: 1.05, good: 'Closes the winger early', bad: 'Can be passed' },
  ANCHOR: { good: 'Always in front of the defence', bad: 'Adds little to attacks' },
  DEEP_PLAYMAKER: { up: -5, forward: 0.14, ask: 1.3, shot: 0.6, good: 'Runs the game with long passes', bad: 'Rarely near their goal' },
  ROAMING_PLAYMAKER: { up: 2, ask: 1.3, dribble: 1.03, tire: 1.14, good: 'Everywhere, always wants the ball', bad: 'Tires fast' },
  BALL_WINNER: { up: -2, shot: 0.7, good: 'Strong tackler who stays near the ball', bad: 'Simple with the ball' },
  SCREEN: { good: 'Protects the defence', bad: 'Lets them have the ball higher up' },
  PRESSING_MIDFIELDER: { good: 'Hunts the ball', bad: 'Leaves his place' },
  BOX_TO_BOX: { good: 'Helps in both boxes', bad: 'Needs good stamina' },
  MEZZALA: { up: 4, inside: -0.35, shot: 1.12, good: 'Attacks the space beside the striker', bad: 'Leaves the middle open' },
  ADVANCED_PLAYMAKER: { good: 'Creates chances between the lines', bad: 'Little defending' },
  ENGANCHE: { up: -2, ask: 1.35, forward: 0.15, shot: 0.8, tire: 0.9, good: 'Every attack goes through him', bad: 'Hardly moves' },
  SHADOW_STRIKER: { up: 8, shot: 1.3, ask: 0.9, good: 'Runs into the box like a second striker', bad: 'Creates less for others' },
  INSIDE_FORWARD: { shot: 1.15, good: 'Cuts inside to shoot', bad: 'No width from him' },
  WINGER: { good: 'Stays wide and beats his man', bad: 'Far from goal' },
  WIDE_PLAYMAKER: { up: -3, inside: 0.35, ask: 1.25, forward: 0.12, shot: 0.8, good: 'Creates from the side', bad: 'Slower attacks' },
  TRACKING_WINGER: { good: 'Helps his full-back', bad: 'Starts deeper when you win the ball' },
  PRESSING_WINGER: { up: 3, tire: 1.06, good: 'Presses their full-back', bad: 'Leaves his own full-back alone' },
  ADVANCED_FORWARD: { good: 'Leads the attack and does a bit of all', bad: 'Can be alone up front' },
  POACHER: { up: 6, shot: 1.35, ask: 0.8, dribble: 0.95, tire: 0.92, good: 'Lives in the box and shoots at once', bad: 'Takes little part in the play' },
  COMPLETE_FORWARD: { shot: 1.08, dribble: 1.04, ask: 1.08, tire: 1.12, good: 'Scores, dribbles and creates', bad: 'Needs to be good at everything' },
  TARGET_FORWARD: { ask: 1.2, shot: 0.95, good: 'Holds the ball for others with his back to goal', bad: 'Slows the attack' },
  DEEP_FORWARD: { up: -6, ask: 1.15, forward: 0.12, shot: 0.85, good: 'Links midfield and attack', bad: 'Fewer men in the box' },
  FALSE_NINE: { up: -15, ask: 1.25, forward: 0.16, shot: 0.8, dribble: 1.05, good: 'Drops deep and pulls defenders out', bad: 'Nobody stays up front' },
  PRESSING_FORWARD: { good: 'Presses their defenders', bad: 'Tires a little' },
  NO_NONSENSE_CB: { up: -2, forward: 0.22, ask: 0.75, dribble: 0.9, good: 'Clears the ball far away at once', bad: 'Gives the ball away a lot' },
  NO_NONSENSE_FULLBACK: { up: -6, ask: 0.8, tire: 0.94, good: 'Stays back and shuts the side', bad: 'No help in attacks' },
  CARRILERO: { up: -2, inside: -0.4, shot: 0.75, tire: 1.05, good: 'Covers the side when the full-back runs', bad: 'Seldom near their box' },
  INVERTED_WINGER: { up: -1, inside: 0.28, ask: 1.1, forward: 0.08, shot: 1.08, good: 'Comes inside to pass or shoot', bad: 'Leaves the side to the full-back' },
  WIDE_TARGET: { up: 2, ask: 1.18, dribble: 0.92, good: 'Takes long balls out wide', bad: 'Slow with the ball at his feet' },
  RAUMDEUTER: { up: 6, inside: 0.4, ask: 0.8, shot: 1.28, tire: 0.94, good: 'Finds the empty space near goal', bad: 'Does little without the ball' },
  CHANNEL_BLOCKER: { up: -5, good: 'Blocks the pass into midfield', bad: 'Nobody up front when you win it' },
};
const NO_WORK = { up: 0, inside: 0, ask: 1, shot: 1, dribble: 1, tire: 1, forward: 0 };
for (const item of roles) Object.assign(item, { good: roleWork[item.id].good, bad: roleWork[item.id].bad });
const roleEffect = Object.fromEntries(Object.entries(roleWork).map(([id, { good, bad, ...work }]) => [id, { ...NO_WORK, ...work }]));
const playerInstructions = [
  {
    id: 'DRIBBLE_MORE', name: 'Dribble More', phase: 'IP',
    conflicts: [{ path: 'inPossession.passingStyle', values: ['LONG'] }],
  },
  {
    id: 'STAY_WIDER', name: 'Stay Wider', phase: 'IP',
    conflicts: [{ path: 'inPossession.passingFocus', values: ['CENTRE'] }],
  },
  {
    id: 'HOLD_UP_BALL', name: 'Hold Up Ball', phase: 'IP',
    conflicts: [{ path: 'inPossession.passingStyle', values: ['DIRECT', 'LONG'] }],
  },
  {
    id: 'TIGHT_MARKING', name: 'Tight Marking', phase: 'OOP',
    conflicts: [{ path: 'outOfPossession.lineEngagement', values: ['SIT_BACK'] }],
  },
  { id: 'SHOOT_MORE', name: 'Shoot More', phase: 'IP', conflicts: [{ path: 'inPossession.finalThird', values: ['WORK_INTO_BOX'] }] },
  { id: 'PASS_SHORTER', name: 'Pass Shorter', phase: 'IP', conflicts: [{ path: 'inPossession.passingStyle', values: ['LONG'] }] },
  { id: 'GET_FORWARD', name: 'Get Forward', phase: 'IP', conflicts: [], excludes: ['HOLD_POSITION'] },
  { id: 'HOLD_POSITION', name: 'Hold Position', phase: 'IP', conflicts: [], excludes: ['GET_FORWARD'] },
  { id: 'CLOSE_DOWN_MORE', name: 'Close Down More', phase: 'OOP', conflicts: [{ path: 'outOfPossession.lineEngagement', values: ['SIT_BACK'] }] },
  { id: 'TACKLE_HARDER', name: 'Tackle Harder', phase: 'OOP', conflicts: [{ path: 'outOfPossession.tackling', values: ['CAUTIOUS'] }], excludes: ['EASE_OFF_TACKLES'] },
  { id: 'EASE_OFF_TACKLES', name: 'Ease Off Tackles', phase: 'OOP', conflicts: [{ path: 'outOfPossession.tackling', values: ['COMMITTED'] }], excludes: ['TACKLE_HARDER'] },
];
// Two orders that cancel each other cannot both be given
const instructionsClash = (ids) => ids.some((id) => playerInstructions.find((item) => item.id === id)?.excludes?.some((other) => ids.includes(other)));
const roleById = new Map(roles.map((role) => [role.id, role]));
const piById = new Map(playerInstructions.map((instruction) => [instruction.id, instruction]));
const defaultRoles = {
  IP: { GK: 'GK_DISTRIBUTOR', CB: 'CENTRAL_DEFENDER', FB: 'FULLBACK', DM: 'ANCHOR', CM: 'BOX_TO_BOX', AM: 'ADVANCED_PLAYMAKER', W: 'WINGER', ST: 'ADVANCED_FORWARD' },
  OOP: { GK: 'GK_LINE_KEEPER', CB: 'COVER_DEFENDER', FB: 'TRACKING_FULLBACK', DM: 'SCREEN', CM: 'PRESSING_MIDFIELDER', AM: 'PRESSING_MIDFIELDER', W: 'TRACKING_WINGER', ST: 'PRESSING_FORWARD' },
};
const oppositionInstructionOptions = definitions.oppositionInstructions.options;
const oppositionTargetPositions = definitions.oppositionInstructions.targetPositions;
const setPieceArchetypes = definitions.setPieces.archetypes;

// The places on the tactics pitch: [id, position, x up the pitch, y across it], defence first.
// The goalkeeper is always there and is not one of these cells.
const pitchCells = [
  ['DL', 'FB', 25, 10], ['DCL', 'CB', 20, 24], ['DC', 'CB', 19, 34], ['DCR', 'CB', 20, 44], ['DR', 'FB', 25, 58],
  ['DML', 'FB', 37, 7], ['DMCL', 'DM', 37, 25], ['DMC', 'DM', 38, 34], ['DMCR', 'DM', 37, 43], ['DMR', 'FB', 37, 61],
  ['ML', 'W', 44, 9], ['MCL', 'CM', 46, 22], ['MC', 'CM', 46, 34], ['MCR', 'CM', 46, 46], ['MR', 'W', 44, 59],
  ['AML', 'W', 66, 10], ['AMCL', 'AM', 59, 23], ['AMC', 'AM', 59, 34], ['AMCR', 'AM', 59, 45], ['AMR', 'W', 66, 58],
  ['STL', 'ST', 72, 15], ['STCL', 'ST', 73, 27], ['STC', 'ST', 75, 34], ['STCR', 'ST', 73, 41], ['STR', 'ST', 72, 53],
];
const GRID_PREFIX = 'GRID:';
const cellById = new Map(pitchCells.map((cell) => [cell[0], cell]));
const minimumDefenders = 2;

// Any ten cells make a formation, as long as someone stays at the back
function gridFormationId(cellIds) {
  return GRID_PREFIX + pitchCells.map(([id]) => id).filter((id) => cellIds.includes(id)).join(',');
}

function gridFormation(id) {
  const cellIds = id.slice(GRID_PREFIX.length).split(',');
  if (cellIds.length !== 10 || cellIds.some((cell) => !cellById.has(cell)) || gridFormationId(cellIds) !== id
    || cellIds.filter((cell) => pitchCells.findIndex(([x]) => x === cell) < 5).length < minimumDefenders) throw new RangeError('unknown formation');
  return { id, name: gridName(id, cellIds), slots: [['GK', 'GK', 5, 34], ...cellIds.map((cell) => cellById.get(cell))] };
}

// Which cell each place of a preset formation belongs to: same position, nearest first
function presetCells(presetId) {
  const free = [...pitchCells];
  return new Map(formations.get(presetId).slots.filter(([, position]) => position !== 'GK').map(([slotId, position, x, y]) => {
    const distance = (cell) => Math.hypot(cell[2] - x, cell[3] - y);
    const best = free.filter((cell) => cell[1] === position).sort((a, b) => distance(a) - distance(b))[0];
    free.splice(free.indexOf(best), 1);
    return [slotId, best[0]];
  }));
}

// Which cell each player on the pitch stands in: the nearest one of his position. The goalkeeper is left out.
function cellsOf(places) {
  const pairs = places.filter((p) => p.position !== 'GK').flatMap((p) => pitchCells.map((cell) => (
    { id: p.id, cell: cell[0], cost: Math.hypot(cell[2] - p.x, cell[3] - p.y) + (cell[1] === p.position ? 0 : 1000) }))).sort((a, b) => a.cost - b.cost);
  const found = new Map(), used = new Set();
  for (const { id, cell } of pairs) if (!found.has(id) && !used.has(cell)) { found.set(id, cell); used.add(cell); }
  return found;
}
const isBackCell = (id) => pitchCells.findIndex(([cell]) => cell === id) < 5;

// Shapes offered besides the presets
const extraShapes = [
  ['4-2-2-2', ['DL', 'DCL', 'DCR', 'DR', 'DMCL', 'DMCR', 'AMCL', 'AMCR', 'STCL', 'STCR']],
  ['4-2-4', ['DL', 'DCL', 'DCR', 'DR', 'MCL', 'MCR', 'AML', 'AMR', 'STCL', 'STCR']],
  ['4-3-1-2', ['DL', 'DCL', 'DCR', 'DR', 'MCL', 'MC', 'MCR', 'AMC', 'STCL', 'STCR']],
  ['3-4-1-2', ['DCL', 'DC', 'DCR', 'DML', 'DMR', 'MCL', 'MCR', 'AMC', 'STCL', 'STCR']],
  ['5-2-3', ['DL', 'DCL', 'DC', 'DCR', 'DR', 'MCL', 'MCR', 'AML', 'AMR', 'STC']],
];
// Every ready-made shape as cells, each listed once
const readyShapes = () => {
  const shapes = new Map();
  for (const preset of definitions.formations) {
    const id = gridFormationId([...presetCells(preset.id).values()]);
    if (!shapes.has(id)) shapes.set(id, preset.name);
  }
  for (const [name, cells] of extraShapes) shapes.set(gridFormationId(cells), name);
  return [...shapes].map(([id, name]) => ({ id, name }));
};

const presetNames = new Map();
function gridName(id, cellIds) {
  if (!presetNames.size) {
    for (const shape of readyShapes()) presetNames.set(shape.id, shape.name);
  }
  const rows = [0, 0, 0, 0, 0];
  for (const cell of cellIds) rows[Math.floor(pitchCells.findIndex(([x]) => x === cell) / 5)] += 1;
  return presetNames.get(id) ?? rows.filter(Boolean).join('-');
}

function formation(id = definitions.defaultFormation) {
  const result = String(id).startsWith(GRID_PREFIX) ? gridFormation(id) : formations.get(id);
  if (!result) throw new RangeError('unknown formation');
  return result;
}

function style(id = definitions.defaultStyle) {
  const result = styles.get(id);
  if (!result) throw new RangeError('unknown tactical style');
  return result;
}

function familiarity(playerPosition, slotPosition) {
  if (playerPosition === slotPosition) {
    return { level: 'NATURAL', penaltyPercent: definitions.familiarity.penaltyPercent.NATURAL };
  }
  if (definitions.familiarity.secondary[slotPosition]?.includes(playerPosition)) {
    return { level: 'SECONDARY', penaltyPercent: definitions.familiarity.penaltyPercent.SECONDARY };
  }
  return { level: 'OUT_OF_POSITION', penaltyPercent: definitions.familiarity.penaltyPercent.OUT_OF_POSITION };
}

function availableRoles(phase, position) {
  return roles.filter((role) => role.phase === phase && role.positions.includes(position));
}

function role(id) {
  const result = roleById.get(id);
  if (!result) throw new RangeError('unknown player role');
  return result;
}

function defaultRole(phase, position) {
  const id = defaultRoles[phase]?.[position];
  if (!id) throw new RangeError('no default role for position');
  return id;
}

function tacticalStaffContext(managerLevel, staffRows = []) {
  const staff = new Map(staffRows.map((item) => [item.role, item]));
  const firstTeamCoach = staff.get('TACTICAL_COACH');
  const analystScout = staff.get('SCOUT');
  const managerRating = Math.round(Math.max(1, Math.min(config.xp.maxLevel, Number(managerLevel) || 1))
    / config.xp.maxLevel * 100);
  const coachRating = firstTeamCoach ? firstTeamCoach.tier * 20 : 0;
  const scoutRating = analystScout ? analystScout.tier * 20 : 0;
  return {
    managerReputation: { level: Number(managerLevel) || 1, rating: managerRating },
    staffContributions: {
      firstTeamCoach: { tier: firstTeamCoach?.tier ?? 0, rating: coachRating },
      performanceAnalystScout: { tier: analystScout?.tier ?? 0, rating: scoutRating },
    },
    nextMatchInfo: {
      rating: scoutRating,
      preparationModifier: Math.max(1, Math.min(1.03, 1 + scoutRating * 0.0003)),
    },
  };
}

function roleSuitability(player, position, roleId) {
  const selected = role(roleId);
  if (!selected.positions.includes(position)) throw new RangeError('role does not fit position');
  const fit = familiarity(player.position, position);
  const attributeRating = selected.attributes.reduce((sum, attribute) => (
    sum + Number(player.attributes?.[attribute] ?? player.ovr)
  ), 0) / selected.attributes.length;
  const rating = Math.round(attributeRating * (1 - fit.penaltyPercent / 100));
  return {
    rating,
    stars: Math.round(rating / 10) / 2,
    familiarity: fit.level,
    familiarityPenaltyPct: fit.penaltyPercent,
    attributes: selected.attributes,
  };
}

function autoPickDualLineup(players, inPossession, outOfPossession, playerTactics = {}, mode = 'BEST_AVAILABLE') {
  if (!['BEST_AVAILABLE', 'BEST_ROLE_FIT'].includes(mode)) throw new RangeError('unknown auto-pick mode');
  const ipFormation = formation(inPossession.formationId);
  const oopFormation = formation(outOfPossession.formationId);
  const available = players.filter((player) => player.available !== false && !player.unavailable);
  const ipCurrent = new Map((inPossession.slots ?? []).map((slot) => [slot.slotId, slot]));
  const oopCurrent = new Map((outOfPossession.slots ?? []).map((slot) => [slot.slotId, slot]));
  const slotData = (shape, current, phase) => shape.slots.map(([slotId, position, x, y]) => {
    const slot = current.get(slotId);
    const assignedTactics = playerTactics[slot?.playerId] ?? {};
    const roleId = phase === 'IP' ? assignedTactics.ipRoleId : assignedTactics.oopRoleId;
    const roleFits = availableRoles(phase, position).some((item) => item.id === roleId);
    return {
      slotId, position, x: Number(slot?.x ?? x), y: Number(slot?.y ?? y),
      roleId: roleFits ? roleId : defaultRole(phase, position),
    };
  });
  const ipSlots = slotData(ipFormation, ipCurrent, 'IP');
  const oopSlots = slotData(oopFormation, oopCurrent, 'OOP');
  const ipKeeper = ipSlots.find((slot) => slot.position === 'GK');
  const oopKeeper = oopSlots.find((slot) => slot.position === 'GK');
  const ipOutfield = ipSlots.filter((slot) => slot.position !== 'GK');
  const oopOutfield = oopSlots.filter((slot) => slot.position !== 'GK');
  if (!ipKeeper || !oopKeeper || ipOutfield.length !== 10 || oopOutfield.length !== 10) return null;

  const pairs = [];
  const unmatchedOop = new Set(oopOutfield.map((_, index) => index));
  for (const ipSlot of ipOutfield) {
    let nearestIndex = null;
    let nearestDistance = Infinity;
    for (const index of unmatchedOop) {
      const oopSlot = oopOutfield[index];
      const distance = Math.hypot(ipSlot.x - oopSlot.x, ipSlot.y - oopSlot.y);
      if (distance < nearestDistance) {
        nearestIndex = index;
        nearestDistance = distance;
      }
    }
    if (nearestIndex === null) return null;
    unmatchedOop.delete(nearestIndex);
    pairs.push({ ip: ipSlot, oop: oopOutfield[nearestIndex] });
  }

  const roleScore = (player, slot, phase) => {
    try {
      return roleSuitability(player, slot.position, slot.roleId).rating;
    } catch (error) {
      if (error instanceof RangeError) return 0;
      throw error;
    }
  };
  const slotScore = (player, pair) => {
    if (player.position === 'GK') return -Infinity;
    if (mode === 'BEST_ROLE_FIT') {
      return roleScore(player, pair.ip, 'IP') + roleScore(player, pair.oop, 'OOP');
    }
    const ipFit = familiarity(player.position, pair.ip.position).penaltyPercent;
    const oopFit = familiarity(player.position, pair.oop.position).penaltyPercent;
    return player.ovr * 2 - (ipFit + oopFit) * 0.2;
  };
  const candidates = available.filter((player) => player.position !== 'GK');
  if (available.filter((player) => player.position === 'GK').length < 1 || candidates.length < 10) return null;

  const maskCount = 1 << pairs.length;
  const best = Array(maskCount).fill(null);
  best[0] = { score: 0, players: Array(pairs.length).fill(null) };
  for (const player of candidates) {
    for (let mask = maskCount - 1; mask >= 0; mask--) {
      if (!best[mask]) continue;
      for (let index = 0; index < pairs.length; index++) {
        const bit = 1 << index;
        if (mask & bit) continue;
        const nextMask = mask | bit;
        const score = best[mask].score + slotScore(player, pairs[index]);
        if (!best[nextMask] || score > best[nextMask].score) {
          const assignment = [...best[mask].players];
          assignment[index] = player;
          best[nextMask] = { score, players: assignment };
        }
      }
    }
  }
  const assignment = best[maskCount - 1];
  if (!assignment) return null;

  const keeper = available.filter((player) => player.position === 'GK').sort((a, b) => {
    const score = (player) => mode === 'BEST_ROLE_FIT'
      ? roleScore(player, ipKeeper, 'IP') + roleScore(player, oopKeeper, 'OOP')
      : player.ovr * 2;
    return score(b) - score(a) || String(a.id).localeCompare(String(b.id));
  })[0];
  const playerByIpSlot = new Map([[ipKeeper.slotId, keeper]]);
  const playerByOopSlot = new Map([[oopKeeper.slotId, keeper]]);
  const playerRoles = {
    [keeper.id]: { ipRoleId: ipKeeper.roleId, oopRoleId: oopKeeper.roleId },
  };
  pairs.forEach((pair, index) => {
    const player = assignment.players[index];
    playerByIpSlot.set(pair.ip.slotId, player);
    playerByOopSlot.set(pair.oop.slotId, player);
    playerRoles[player.id] = { ipRoleId: pair.ip.roleId, oopRoleId: pair.oop.roleId };
  });
  const slotsFor = (shape, current, selected) => shape.slots.map(([slotId, , x, y]) => {
    const saved = current.get(slotId);
    return {
      slotId,
      playerId: selected.get(slotId).id,
      x: Number(saved?.x ?? x),
      y: Number(saved?.y ?? y),
    };
  });
  return {
    inPossession: {
      formationId: inPossession.formationId,
      slots: slotsFor(ipFormation, ipCurrent, playerByIpSlot),
    },
    outOfPossession: {
      formationId: outOfPossession.formationId,
      slots: slotsFor(oopFormation, oopCurrent, playerByOopSlot),
    },
    playerRoles,
  };
}

function instructionLockReason(instructionId, roleId, instructions) {
  const selected = piById.get(instructionId);
  if (!selected) return null;
  if (role(roleId).enforcesInstructions?.includes(instructionId)) return 'ENFORCED_BY_ROLE';
  const phaseInstructions = instructions[selected.phase === 'IP' ? 'inPossession' : 'outOfPossession'];
  for (const conflict of selected.conflicts) {
    const [phase, key] = conflict.path.split('.');
    const activeInstructions = instructions[phase];
    if (activeInstructions?.[key] !== undefined && conflict.values.includes(activeInstructions[key])) {
      return 'CONFLICTS_WITH_TEAM_INSTRUCTION';
    }
    if (key === 'finalThird' && conflict.values.some((value) => phaseInstructions?.finalThird?.includes(value))) {
      return 'CONFLICTS_WITH_TEAM_INSTRUCTION';
    }
  }
  return null;
}

function resolvePlayerTactics(lineup, saved = {}, instructions = defaultInstructions()) {
  const ipByPlayer = new Map(lineup.inPossession.starters.map((player) => [player.id, player]));
  const oopByPlayer = new Map(lineup.outOfPossession.starters.map((player) => [player.id, player]));
  const result = lineup.starters.map((player) => {
    const ip = ipByPlayer.get(player.id);
    const oop = oopByPlayer.get(player.id);
    const assigned = saved[player.id] ?? {};
    // Someone standing in for a released or injured player can have a saved role for another position
    const fitting = (phase, position, id) => (availableRoles(phase, position).some((item) => item.id === id) ? id : defaultRole(phase, position));
    const ipRoleId = fitting('IP', ip.slotPosition, assigned.ipRoleId);
    const oopRoleId = fitting('OOP', oop.slotPosition, assigned.oopRoleId);
    const moved = ipRoleId !== (assigned.ipRoleId ?? ipRoleId) || oopRoleId !== (assigned.oopRoleId ?? oopRoleId);
    const selectedInstructions = (assigned.instructions ?? []).filter((id) => {
      const definition = piById.get(id);
      return !moved || !definition || !instructionLockReason(id, definition.phase === 'IP' ? ipRoleId : oopRoleId, instructions);
    });
    if (!Array.isArray(selectedInstructions) || new Set(selectedInstructions).size !== selectedInstructions.length
      || selectedInstructions.some((id) => {
        const definition = piById.get(id);
        if (!definition) return true;
        return !!instructionLockReason(id, definition.phase === 'IP' ? ipRoleId : oopRoleId, instructions);
      })) {
      throw new RangeError('invalid or locked player instruction');
    }
    const ipSuitability = roleSuitability(player, ip.slotPosition, ipRoleId);
    const oopSuitability = roleSuitability(player, oop.slotPosition, oopRoleId);
    ip.roleId = ipRoleId;
    ip.roleSuitability = ipSuitability;
    oop.roleId = oopRoleId;
    oop.roleSuitability = oopSuitability;
    player.ip.roleId = ipRoleId;
    player.ip.roleSuitability = ipSuitability;
    player.oop.roleId = oopRoleId;
    player.oop.roleSuitability = oopSuitability;
    player.individualInstructions = selectedInstructions;
    ip.individualInstructions = selectedInstructions;
    oop.individualInstructions = selectedInstructions;
    const locks = Object.fromEntries(playerInstructions.map((item) => [
      item.id,
      instructionLockReason(item.id, item.phase === 'IP' ? ipRoleId : oopRoleId, instructions),
    ]));
    return {
      playerId: player.id,
      ipRoleId,
      oopRoleId,
      instructions: selectedInstructions,
      ipSuitability,
      oopSuitability,
      instructionLocks: locks,
    };
  });
  return result;
}

function styleFit(players, styleId) {
  const preset = style(styleId);
  const outfield = players.filter((player) => player.position !== 'GK');
  if (!outfield.length) return { rating: 0, reasons: [] };
  const attributes = preset.attributes.map((attribute) => {
    const total = outfield.reduce((sum, player) => sum + Number(player.attributes?.[attribute] ?? player.ovr), 0);
    const average = total / outfield.length;
    return { attribute, average, weight: preset.weights[attribute] ?? 1 };
  });
  const weightTotal = attributes.reduce((sum, entry) => sum + entry.weight, 0);
  const rating = Math.round(attributes.reduce((sum, entry) => sum + entry.average * entry.weight, 0) / weightTotal);
  const reasons = [...attributes]
    .sort((a, b) => b.average - a.average)
    .slice(0, 2)
    .map((entry) => ({
      attribute: entry.attribute,
      average: Math.round(entry.average),
      kind: entry.average >= 65 ? 'STRENGTH' : 'SOLID',
    }));
  const gaps = attributes.filter((entry) => entry.average < 55).sort((a, b) => a.average - b.average).slice(0, 2);
  for (const entry of gaps) {
    reasons.push({ attribute: entry.attribute, average: Math.round(entry.average), kind: 'GAP' });
  }
  return { rating, reasons };
}

function depthWarnings(players) {
  const available = players.filter((player) => !player.unavailable);
  return Object.entries(definitions.depthTargets)
    .map(([position, target]) => {
      const count = available.filter((player) => player.position === position).length;
      return { position, available: count, target };
    })
    .filter((entry) => entry.available < entry.target);
}

function defaultInstructions() {
  return {
    inPossession: {
      ...definitions.defaultInstructions.inPossession,
      finalThird: [...definitions.defaultInstructions.inPossession.finalThird],
    },
    outOfPossession: { ...definitions.defaultInstructions.outOfPossession },
  };
}

function normalizeOppositionInstructions(value = []) {
  if (!Array.isArray(value) || value.length > definitions.oppositionInstructions.maximum) {
    throw new RangeError('invalid opposition instructions');
  }
  const seen = new Set();
  return value.map((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)
      || !oppositionTargetPositions.includes(item.targetPosition)
      || !oppositionInstructionOptions.includes(item.instructionId)) {
      throw new RangeError('invalid opposition instruction');
    }
    const key = `${item.targetPosition}:${item.instructionId}`;
    if (seen.has(key)) throw new RangeError('duplicate opposition instruction');
    seen.add(key);
    return { targetPosition: item.targetPosition, instructionId: item.instructionId };
  });
}

function defaultSetPiecePlan() {
  const plan = definitions.setPieces.defaultPlan;
  return {
    attackingCorner: [...plan.attackingCorner],
    defendingCorner: [...plan.defendingCorner],
    cornerTaker: plan.cornerTaker,
    freeKickTaker: plan.freeKickTaker,
    penaltyTaker: plan.penaltyTaker,
    takers: { corner: null, freeKick: null, penalty: null },
    corner: { ...definitions.setPieces.defaults.corner },
    cornerDefence: { ...definitions.setPieces.defaults.cornerDefence },
  };
}

function normalizeSetPiecePlan(value = {}) {
  const defaults = defaultSetPiecePlan();
  const input = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const plan = {
    attackingCorner: input.attackingCorner ?? defaults.attackingCorner,
    defendingCorner: input.defendingCorner ?? defaults.defendingCorner,
    cornerTaker: input.cornerTaker ?? defaults.cornerTaker,
    freeKickTaker: input.freeKickTaker ?? defaults.freeKickTaker,
    penaltyTaker: input.penaltyTaker ?? defaults.penaltyTaker,
  };
  for (const key of ['attackingCorner', 'defendingCorner']) {
    if (!Array.isArray(plan[key]) || plan[key].length > setPieceArchetypes.length
      || new Set(plan[key]).size !== plan[key].length
      || plan[key].some((archetype) => !setPieceArchetypes.includes(archetype))) {
      throw new RangeError('invalid set-piece roles');
    }
  }
  if (['cornerTaker', 'freeKickTaker', 'penaltyTaker'].some((key) => !setPieceArchetypes.includes(plan[key]))) {
    throw new RangeError('invalid set-piece taker');
  }
  // Tactics saved before these existed simply get the neutral defaults
  for (const part of ['corner', 'cornerDefence']) {
    plan[part] = { ...defaults[part] };
    for (const [key, allowed] of Object.entries(definitions.setPieces.options[part])) {
      if (input[part]?.[key] === undefined) continue;
      if (!allowed.includes(input[part][key])) throw new RangeError('invalid set-piece instruction');
      plan[part][key] = input[part][key];
    }
  }
  // A chosen player takes it while on the pitch; otherwise the best match for the archetype does
  plan.takers = { ...defaults.takers };
  for (const kind of Object.keys(plan.takers)) {
    const id = input.takers?.[kind] ?? null;
    if (id !== null && (typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id))) throw new RangeError('invalid set-piece taker');
    plan.takers[kind] = id;
  }
  return plan;
}

function normalizeInstructions(value = {}) {
  const defaults = defaultInstructions();
  const input = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const inPossession = input.inPossession && typeof input.inPossession === 'object' && !Array.isArray(input.inPossession)
    ? input.inPossession : {};
  const outOfPossession = input.outOfPossession && typeof input.outOfPossession === 'object' && !Array.isArray(input.outOfPossession)
    ? input.outOfPossession : {};
  const instructions = {
    inPossession: {
      passingStyle: inPossession.passingStyle ?? defaults.inPossession.passingStyle,
      passingFocus: inPossession.passingFocus ?? defaults.inPossession.passingFocus,
      finalThird: inPossession.finalThird ?? defaults.inPossession.finalThird,
      gkDistribution: inPossession.gkDistribution ?? defaults.inPossession.gkDistribution,
      width: inPossession.width ?? defaults.inPossession.width,
    },
    outOfPossession: {
      defensiveLine: outOfPossession.defensiveLine ?? defaults.outOfPossession.defensiveLine,
      lineEngagement: outOfPossession.lineEngagement ?? defaults.outOfPossession.lineEngagement,
      tackling: outOfPossession.tackling ?? defaults.outOfPossession.tackling,
      offsideTrap: outOfPossession.offsideTrap ?? defaults.outOfPossession.offsideTrap,
      timeWasting: outOfPossession.timeWasting ?? defaults.outOfPossession.timeWasting,
    },
  };
  const options = definitions.instructionOptions;
  if (!options.passingStyle.includes(instructions.inPossession.passingStyle)
    || !options.passingFocus.includes(instructions.inPossession.passingFocus)
    || !Array.isArray(instructions.inPossession.finalThird)
    || instructions.inPossession.finalThird.some((item) => !options.finalThird.includes(item))
    || new Set(instructions.inPossession.finalThird).size !== instructions.inPossession.finalThird.length
    || !options.gkDistribution.includes(instructions.inPossession.gkDistribution)
    || !options.width.includes(instructions.inPossession.width)
    || !options.defensiveLine.includes(instructions.outOfPossession.defensiveLine)
    || !options.lineEngagement.includes(instructions.outOfPossession.lineEngagement)
    || !options.tackling.includes(instructions.outOfPossession.tackling)
    || typeof instructions.outOfPossession.offsideTrap !== 'boolean'
    || typeof instructions.outOfPossession.timeWasting !== 'boolean') {
    throw new RangeError('invalid team instructions');
  }
  return instructions;
}

// How many team orders differ from neutral; more than the squad can absorb hurts execution
function teamInstructionCount({ inPossession: ip, outOfPossession: oop }) {
  const defaults = definitions.defaultInstructions;
  return Number(ip.passingStyle !== defaults.inPossession.passingStyle)
    + Number(ip.passingFocus !== defaults.inPossession.passingFocus)
    + ip.finalThird.length
    + Number(ip.gkDistribution !== defaults.inPossession.gkDistribution)
    + Number((ip.width ?? 'BALANCED') !== defaults.inPossession.width)
    + Number(oop.defensiveLine !== defaults.outOfPossession.defensiveLine)
    + Number(oop.lineEngagement !== defaults.outOfPossession.lineEngagement)
    + Number(oop.tackling !== defaults.outOfPossession.tackling)
    + Number(oop.offsideTrap)
    + Number(oop.timeWasting);
}

function assessTactics(starters, inPossession, outOfPossession, value, options = {}) {
  const instructions = normalizeInstructions(value);
  const instructionCount = options.playerTactics?.reduce((sum, player) => sum + player.instructions.length, 0) ?? 0;
  const oppositionInstructions = normalizeOppositionInstructions(options.oppositionInstructions ?? []);
  const score = teamInstructionCount(instructions)
    + instructionCount
    + oppositionInstructions.length;
  const squadUnderstanding = starters.length
    ? Math.round(starters.reduce((sum, player) => sum
      + ((Number(player.attributes?.decisions ?? player.ovr) + Number(player.attributes?.teamwork ?? player.ovr)) / 2), 0) / starters.length)
    : 0;
  const staffContributions = options.staffContributions ?? {};
  const coachRating = staffContributions.firstTeamCoach?.rating ?? 0;
  // `familiarity` is how well the squad knows this tactic; 50 is ordinary
  const tacticalUnderstanding = Math.max(0, Math.min(100, Math.round(squadUnderstanding * 0.8 + coachRating * 0.2 + ((options.familiarity ?? 50) - 50) * 0.3)));
  const familiarityValues = [...inPossession, ...outOfPossession].map((player) => (
    player.roleSuitability?.rating ?? 100 - player.familiarityPenaltyPct
  ));
  const roleSuitability = familiarityValues.length
    ? Math.round(familiarityValues.reduce((sum, value) => sum + value, 0) / familiarityValues.length)
    : 0;
  const dressingRoomSupport = starters.length
    ? Math.round(starters.reduce((sum, player) => sum + Number(player.morale ?? config.morale.neutral), 0) / starters.length)
    : 0;
  const managerReputation = options.managerReputation?.rating ?? 50;
  const philosophyAlignment = options.philosophyAlignment ?? 50;
  const playerBuyIn = Math.round(managerReputation * 0.3 + dressingRoomSupport * 0.35 + philosophyAlignment * 0.35);
  const nextMatchInfo = staffContributions.performanceAnalystScout?.rating ?? 0;
  const effectiveAbility = tacticalUnderstanding * 0.4 + roleSuitability * 0.35 + playerBuyIn * 0.25;
  const executionErrorProbability = Math.max(0, Math.min(0.12, (score * 8 - effectiveAbility) * 0.0015));
  const capacity = Math.max(
    definitions.complexity.minimumCapacity,
    Math.round(tacticalUnderstanding / definitions.complexity.understandingPerInstruction),
  );
  return {
    complexity: {
      score,
      capacity,
      overloaded: score > capacity,
      executionErrorProbability,
      effectiveAbility,
      warning: score > capacity
        ? `Instruction load ${score} exceeds squad capacity ${capacity}; execution errors rise under pressure.`
        : null,
    },
    pillars: { tacticalUnderstanding, roleSuitability, playerBuyIn, nextMatchInfo },
    effectiveness: { tacticalUnderstanding, roleSuitability, playerBuyIn, nextMatchInfo },
    staffContributions,
    dressingRoomSupport,
    philosophyAlignment,
  };
}

module.exports = { roleEffect, NO_WORK,
  pitchCells, gridFormationId, presetCells, cellsOf, isBackCell, cellById, readyShapes, teamInstructionCount, minimumDefenders,
  definitions, formation, style, familiarity, styleFit, depthWarnings,
  roles, playerInstructions, instructionsClash, defaultRoles, availableRoles, role, defaultRole, roleSuitability, autoPickDualLineup,
  instructionLockReason,
  resolvePlayerTactics, tacticalStaffContext, defaultInstructions, normalizeInstructions,
  oppositionInstructionOptions, oppositionTargetPositions, setPieceArchetypes,
  normalizeOppositionInstructions, defaultSetPiecePlan, normalizeSetPiecePlan, assessTactics,
};
