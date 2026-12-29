'use strict';
// Checks how the match engine behaves in lopsided situations. Usage: node scripts/balance.js [matches] [test]
// Tests: risk, fatigue, morale, underdog (all of them if none is named). Same matches number = same result.
const crypto = require('node:crypto');
const { createMatch } = require('../engine/match');
const { pickDualLineup } = require('../engine/lineup');
const { stream } = require('../engine/rng');
const { generatePlayerData } = require('../shared/starter');
const t = require('../shared/tactics');
const { afterMatch, afterDays } = require('../shared/energy');

const shape = (name) => t.readyShapes().find((s) => s.name === name).id;
const SHAPES = {
  '4-3-3': shape('4-3-3'), '4-4-2': shape('4-4-2'), '5-4-1': shape('5-4-1'), '4-2-4': shape('4-2-4'),
  '4-3-3 strikers': t.gridFormationId(['DL', 'DCL', 'DCR', 'DR', 'DMC', 'MCL', 'MCR', 'STCL', 'STC', 'STCR']),
  '2-2-6': t.gridFormationId(['DCL', 'DCR', 'MCL', 'MCR', 'AML', 'AMCL', 'AMCR', 'AMR', 'STCL', 'STCR']),
};

// Built the way a real match is: natural positions, the style's own orders, tier 1 staff, a level 1 manager
function team(label, { ovr = 60, shape: name = '4-3-3', style = 'CLEAN_SLATE', morale = 50, stamina = null, energy = 100, strategy } = {}) {
  const r = stream('balance', label, 0);
  const rng = (n) => Math.floor(r() * n);
  let n = 0;
  const player = (position) => {
    const { attributes } = generatePlayerData(position, ovr, rng);
    if (stamina !== null) attributes.stamina = stamina;
    return { id: `${label}-${n++}`, name: 'x', position, ovr, attributes, morale, energy, traits: [], hidden: { consistency: 50, dirtiness: 50 } };
  };
  const formationId = SHAPES[name];
  const cells = t.formation(formationId).slots;
  const squad = [...cells.map(([, position]) => player(position)), ...['GK', 'CB', 'FB', 'CM', 'W', 'ST'].map(player)];
  const lineup = pickDualLineup(squad, { formationId, slots: null }, { formationId, slots: null });
  const chosen = t.style(style), instructions = t.normalizeInstructions(chosen.instructions ?? {});
  const playerTactics = t.resolvePlayerTactics(lineup, {}, instructions);
  const staff = t.tacticalStaffContext(1, [{ role: 'TACTICAL_COACH', tier: 1 }, { role: 'SCOUT', tier: 1 }]);
  const assessed = t.assessTactics(lineup.starters, lineup.inPossession.starters, lineup.outOfPossession.starters, instructions, {
    playerTactics, oppositionInstructions: [], staffContributions: staff.staffContributions,
    managerReputation: staff.managerReputation, philosophyAlignment: t.styleFit(lineup.starters, style).rating,
  });
  return {
    divisionTier: 5, ...lineup, strategy,
    tactics: { styleId: style, style: chosen, instructions, playerTactics, complexity: assessed.complexity, pillars: assessed.pillars,
      nextMatchInfo: staff.nextMatchInfo, oppositionInstructions: [], setPiecePlan: t.defaultSetPiecePlan(), captainPriority: [], partnerships: [] },
  };
}

// The first side is home in every other match, so home advantage cancels out
function play(a, b, matches) {
  const sum = { win: 0, draw: 0, loss: 0, goals: 0, conceded: 0, chances: 0, chancesAgainst: 0, lateGoals: 0, lateConceded: 0, energy: 0, ball: 0 };
  for (let i = 0; i < matches; i++) {
    const home = i % 2 === 0, mine = home ? 'home' : 'away', foe = home ? 'away' : 'home';
    const teams = { [mine]: team(`a${i}`, a), [foe]: team(`b${i}`, b) };
    const r = createMatch({ matchId: `b${i}`, seed: crypto.createHash('sha256').update(`balance${i}`).digest('hex'), competition: 'LEAGUE', knockout: false, ...teams }).run();
    const [x, y] = [r.score[mine], r.score[foe]];
    sum.win += x > y; sum.draw += x === y; sum.loss += x < y; sum.goals += x; sum.conceded += y;
    for (const s of r.dataHub.shots) {
      sum[s.side === mine ? 'chances' : 'chancesAgainst'] += s.quality;
      if (s.result === 'GOAL' && s.minute >= 60) sum[s.side === mine ? 'lateGoals' : 'lateConceded'] += 1;
    }
    const own = r.dataHub.players.filter((p) => p.side === mine && p.minutesPlayed > 0);
    sum.energy += own.reduce((total, p) => total + (p.energy ?? 0), 0) / own.length;
    sum.ball += r.stats[mine].possessionTicks / (r.stats.home.possessionTicks + r.stats.away.possessionTicks) * 100;
  }
  return Object.fromEntries(Object.entries(sum).map(([k, v]) => [k, v / matches]));
}

// Energy at kick-off for a team that plays the same eleven every day
function dailyEnergy(days, stamina) {
  let energy = 100;
  for (let d = 0; d < days; d++) energy = afterDays(afterMatch(energy, 90, stamina), 1);
  return energy;
}

const UNDERDOG = [['no plan', {}], ['attack', { shape: '4-2-4', strategy: 'ATTACKING' }], ['gegenpress', { style: 'GEGENPRESS' }],
  ['low block 5-4-1', { shape: '5-4-1', style: 'LOW_BLOCK' }], ['low block + defensive', { shape: '5-4-1', style: 'LOW_BLOCK', strategy: 'DEFENSIVE' }],
  ['counter 4-4-2', { shape: '4-4-2', style: 'FLUID_COUNTER_ATTACK' }]];
const TESTS = {
  risk: () => ['4-3-3', '4-2-4', '4-3-3 strikers', '2-2-6'].flatMap((mine) => [
    ['v low block', { shape: '5-4-1', style: 'LOW_BLOCK' }], ['v counter', { shape: '4-4-2', style: 'FLUID_COUNTER_ATTACK' }], ['v normal 4-3-3', {}],
  ].map(([name, foe]) => [`${mine} ${name}`, { shape: mine, strategy: mine === '4-3-3' ? 'BALANCED' : 'ATTACKING' }, foe])),
  fatigue: () => [...[90, 60, 30].map((stamina) => [`stamina ${stamina}`, { stamina }, {}]), ['stamina 30, pressing', { stamina: 30, style: 'GEGENPRESS' }, {}],
    ['stamina 90, pressing', { stamina: 90, style: 'GEGENPRESS' }, {}], ...[100, 70, 40, 10].map((energy) => [`starts with energy ${energy}`, { energy }, {}]),
    ...[[1, 60], [10, 60], [10, 30]].map(([days, stamina]) => {
      const energy = dailyEnergy(days, stamina);
      return [`day ${days + 1} in a row, stamina ${stamina} (${Math.round(energy)})`, { energy, stamina }, { stamina: 60 }];
    })],
  morale: () => [90, 50, 26, 10].map((morale) => [`morale ${morale}`, { morale }, {}]),
  underdog: () => [10, 20, 30].flatMap((gap) => UNDERDOG.map(([name, plan]) => [`-${gap} ${name}`, { ...plan, ovr: 75 - gap }, { ovr: 75 }])),
};

module.exports = { team, play, SHAPES, TESTS };

if (require.main === module) {
  const matches = Number(process.argv[2] || 200), only = process.argv[3];
  for (const [name, cases] of Object.entries(TESTS)) {
    if (only && only !== name) continue;
    console.log(`\n${name} (${matches} matches each)\n${''.padEnd(32)} win draw loss  goals      chances    after 60'  ball energy`);
    for (const [label, a, b] of cases()) {
      const r = play(a, b, matches), pct = (v) => String(Math.round(v * 100)).padStart(4), n = (v) => v.toFixed(2);
      console.log(label.padEnd(32) + pct(r.win), pct(r.draw), pct(r.loss), `  ${n(r.goals)}-${n(r.conceded)}  ${n(r.chances)}-${n(r.chancesAgainst)}  ${n(r.lateGoals)}-${n(r.lateConceded)}  ${r.ball.toFixed(0)}%  ${r.energy.toFixed(0)}`);
    }
  }
}
