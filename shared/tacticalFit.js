'use strict';

const { formation, styleFit, familiarity, roleSuitability, defaultRole, availableRoles } = require('./tactics');
const { traitDetails } = require('./playerTraits');

function activePosition(player, activeTacticSlot) {
  const assignment = [
    ...(activeTacticSlot?.inPossession?.starters ?? []),
    ...(activeTacticSlot?.inPossession?.slots ?? []),
  ].find((slot) => (slot.id ?? slot.playerId) === player.id);
  const formationId = activeTacticSlot?.inPossession?.formationId
    ?? activeTacticSlot?.formationIpId;
  const shape = formation(formationId);
  if (assignment) {
    const slotId = assignment.slot ?? assignment.slotId;
    const slotPosition = shape.slots.find(([id]) => id === slotId)?.[1];
    return assignment.slotPosition ?? assignment.position ?? slotPosition ?? player.position;
  }
  return shape.slots
    .filter(([, position]) => (position === 'GK') === (player.position === 'GK'))
    .sort((a, b) => {
      const aPenalty = familiarity(player.position, a[1]).penaltyPercent;
      const bPenalty = familiarity(player.position, b[1]).penaltyPercent;
      return aPenalty - bPenalty || a[0].localeCompare(b[0]);
    })[0]?.[1] ?? player.position;
}

function evaluateTacticalFit(player, activeTacticSlot) {
  const styleId = activeTacticSlot?.styleId ?? 'TIKI_TAKA';
  const position = activePosition(player, activeTacticSlot);
  const positionFit = familiarity(player.position, position);
  const style = styleFit([player], styleId);
  const playerTactics = activeTacticSlot?.playerTactics;
  const playerRole = Array.isArray(playerTactics)
    ? playerTactics.find((item) => item.playerId === player.id)
    : playerTactics?.[player.id];
  // A saved role can belong to another position, for example a winger when the shape has no wide places
  const roleId = availableRoles('IP', position).some((item) => item.id === playerRole?.ipRoleId)
    ? playerRole.ipRoleId : defaultRole('IP', position);
  const role = roleSuitability(player, position, roleId).rating;
  const matchingTraits = traitDetails(player.traits ?? []).filter((trait) => trait.styles.includes(styleId));
  const traitBonus = Math.min(8, matchingTraits.length * 4);
  const rating = Math.max(0, Math.min(100, Math.round(
    style.rating * 0.55 + role * 0.25 + (100 - positionFit.penaltyPercent) * 0.2 + traitBonus,
  )));
  const reasons = [
    ...style.reasons,
    { kind: positionFit.level, label: `${positionFit.level.replace(/_/g, ' ')} ${position}` },
    ...matchingTraits.map((trait) => ({ kind: 'TRAIT', label: trait.name })),
  ];
  return {
    rating,
    stars: Math.round(rating / 10) / 2,
    styleId,
    position,
    familiarity: positionFit.level,
    roleId,
    reasons,
  };
}

module.exports = { evaluateTacticalFit };
