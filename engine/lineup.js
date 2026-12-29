'use strict';
const { definitions, formation, familiarity } = require('../shared/tactics');

const SHAPE = formation().slots.map(([, position, x, y]) => [position, x, y]);
const BENCH_SIZE = 9;

function pickLineup(players, formationId = definitions.defaultFormation, savedSlots = null) {
  const shape = formation(formationId);
  const pool = [...players].filter((p) => !p.unavailable)
    // A bot keeps its promise to play the players it borrowed
    .sort((a, b) => Number(!!b.promised) - Number(!!a.promised) || b.ovr - a.ovr || String(a.id).localeCompare(String(b.id)));
  const take = (test) => {
    const i = pool.findIndex(test);
    return i < 0 ? null : pool.splice(i, 1)[0];
  };
  const selected = new Map((savedSlots ?? []).map((slot) => [slot.slotId, slot]));
  const starters = shape.slots.map(([slotId, position, x, y]) => {
    const saved = selected.get(slotId);
    const eligible = (p) => (position === 'GK' ? p.position === 'GK' : p.position !== 'GK');
    let player = saved ? take((p) => p.id === saved.playerId && eligible(p)) : null;
    if (!player) player = take((p) => p.position === position);
    if (!player && position !== 'GK') {
      player = take((p) => definitions.familiarity.secondary[position]?.includes(p.position));
    }
    if (!player && position !== 'GK') player = take((p) => p.position !== 'GK');
    if (!player) return null;
    const fit = familiarity(player.position, position);
    return {
      ...player,
      slot: slotId,
      slotPosition: position,
      x: Number(saved?.x ?? x),
      y: Number(saved?.y ?? y),
      familiarity: fit.level,
      familiarityPenaltyPct: fit.penaltyPercent,
    };
  });
  if (starters.some((p) => !p) || !starters.some((p) => p.position === 'GK')) {
    throw new Error('not enough eligible players or no available goalkeeper');
  }
  const spareKeeper = take((p) => p.position === 'GK');
  const bench = [spareKeeper, ...pool].filter(Boolean).slice(0, BENCH_SIZE);
  return { formationId, starters, bench };
}

function pickDualLineup(players, inPossession, outOfPossession) {
  const attacking = pickLineup(players, inPossession.formationId, inPossession.slots);
  const defending = pickLineup(attacking.starters, outOfPossession.formationId, outOfPossession.slots);
  const defensiveSlots = new Map(defending.starters.map((player) => [player.id, player]));
  const starters = attacking.starters.map((player) => {
    const defensive = defensiveSlots.get(player.id);
    const phaseSlot = (assigned) => ({
      slotId: assigned.slot,
      position: assigned.slotPosition,
      x: assigned.x,
      y: assigned.y,
      familiarity: assigned.familiarity,
      familiarityPenaltyPct: assigned.familiarityPenaltyPct,
    });
    return { ...player, ip: phaseSlot(player), oop: phaseSlot(defensive) };
  });
  return {
    formationId: inPossession.formationId,
    starters,
    bench: attacking.bench,
    inPossession: { formationId: inPossession.formationId, starters: attacking.starters },
    outOfPossession: { formationId: outOfPossession.formationId, starters: defending.starters },
  };
}

module.exports = { pickLineup, pickDualLineup, SHAPE, BENCH_SIZE };
