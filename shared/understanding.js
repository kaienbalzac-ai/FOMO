'use strict';
// Eight parts of a tactic. Playing or drilling a choice teaches it; choices that are not used fade a little.
const { config } = require('./rules');
const { definitions, gridFormationId, presetCells } = require('./tactics');

const RULES = config.understanding;
const AREAS = ['SHAPE_IP', 'PASSING', 'BUILD_UP', 'CHANCES', 'SHAPE_OOP', 'LINE', 'PRESSING', 'TRAP'];

// The same shape counts as one choice, whether it was saved by name or drawn on the grid
const shapeOf = (id) => {
  const formationId = id ?? definitions.defaultFormation;
  return formationId.startsWith('GRID:') ? formationId : gridFormationId([...presetCells(formationId).values()].filter((cell) => cell !== 'GK'));
};

function choicesOf({ formationIpId, formationOopId, instructions: { inPossession: ip, outOfPossession: oop } }) {
  return {
    SHAPE_IP: shapeOf(formationIpId), PASSING: ip.passingStyle, BUILD_UP: ip.gkDistribution,
    CHANCES: [...ip.finalThird].sort().join(',') || 'NONE',
    SHAPE_OOP: shapeOf(formationOopId), LINE: oop.defensiveLine, PRESSING: oop.lineEngagement,
    TRAP: oop.offsideTrap ? 'ON' : 'OFF',
  };
}

// rows: what the club has learned so far. The first choice ever seen in an area starts at an ordinary level.
function levelsOf(rows, choices) {
  return AREAS.map((area) => {
    const known = rows.filter((r) => r.area === area);
    const row = known.find((r) => r.choice === choices[area]);
    return { area, level: row ? Number(row.level) : known.length ? RULES.newChoice : RULES.start };
  });
}
const average = (levels) => levels.reduce((sum, x) => sum + x.level, 0) / levels.length;
const learn = (level, share) => Math.round((level + (100 - level) * share) * 10) / 10;

// The rows to save after a match
function afterMatch(rows, choices) {
  const used = levelsOf(rows, choices).map(({ area, level }) => ({ area, choice: choices[area], level: learn(level, RULES.matchShare) }));
  const faded = rows.filter((r) => r.choice !== choices[r.area] && Number(r.level) > RULES.fadeFloor)
    .map((r) => ({ area: r.area, choice: r.choice, level: Math.max(RULES.fadeFloor, Number(r.level) - RULES.fadePerMatch) }));
  return [...used, ...faded];
}

// Ordinary understanding changes nothing; a strange tactic costs a little, a well-known one gives a little
const matchModifier = (mean) => (mean - RULES.start) / 100 * RULES.maxEffect * 2;

module.exports = { RULES, AREAS, choicesOf, levelsOf, average, learn, afterMatch, matchModifier };
