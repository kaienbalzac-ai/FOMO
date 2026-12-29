'use strict';
// How ready a club is for its next match, and what a scout says about the opponent.
const { config } = require('./rules');
const { formation, style } = require('./tactics');

const RULES = config.preparation;

// The ten strongest partnerships in the starting eleven; a missing one counts as zero
function chemistryScore(partnerships, talentPct = 0) {
  const best = partnerships.map((p) => p.strength).sort((a, b) => b - a).slice(0, RULES.partnershipsCounted);
  const mean = best.reduce((sum, x) => sum + x, 0) / RULES.partnershipsCounted;
  return Math.min(100, Math.round(mean * (1 + talentPct / 100)));
}

const reportQuality = (scoutTier) => Math.min(100, RULES.reportBase + Math.max(0, scoutTier) * RULES.reportPerTier);

// report and chemistry are 0-100. bonusPct is what every player gains in this match.
function readiness({ report, chemistry }) {
  const bonusPct = Math.round((report * RULES.reportBonusPct + chemistry * RULES.chemistryBonusPct)) / 100;
  return { score: Math.round((report + chemistry) / 2), report, chemistry, bonusPct, maxBonusPct: RULES.reportBonusPct + RULES.chemistryBonusPct };
}

const surname = (player) => player.name.split(' ').at(-1);
const lowest = (list) => list.reduce((a, b) => (b.ovr < a.ovr ? b : a));
const highest = (list) => list.reduce((a, b) => (b.ovr > a.ovr ? b : a));

// Every hint is read from the opponent's saved tactic and likely eleven. `advice` names an order that exists in the game.
function opponentHints({ formationId, styleId, instructions, starters }) {
  const { inPossession: ip, outOfPossession: oop } = instructions;
  const hints = [];
  const defenders = starters.filter((p) => ['CB', 'FB'].includes(p.slotPosition));
  if (defenders.length) {
    const weak = lowest(defenders);
    // Their left is our right
    const side = weak.y < 22 ? 'RIGHT' : weak.y > 46 ? 'LEFT' : 'CENTRE';
    hints.push({ id: 'WEAK_DEFENDER', text: `${surname(weak)} (${weak.ovr}) is their weakest defender.`,
      advice: side === 'CENTRE' ? 'Attack → Passing focus: Centre' : `Attack → Passing focus: ${side === 'LEFT' ? 'Left' : 'Right'}` });
  }
  const attackers = starters.filter((p) => ['ST', 'W', 'AM'].includes(p.slotPosition));
  if (attackers.length) {
    const star = highest(attackers);
    hints.push({ id: 'DANGER_MAN', text: `${surname(star)} (${star.ovr}, ${star.position}) is their most dangerous attacker.`,
      advice: ['W', 'AM', 'ST'].includes(star.position) ? `Opponent → ${star.position} threats: Tight marking` : 'Defence → Closing down: Own half' });
  }
  hints.push(oop.defensiveLine === 'HIGH' ? { id: 'LINE', text: 'Their defence stands high. There is space behind it.', advice: 'Attack → Final third: Through balls' }
    : oop.defensiveLine === 'DEEP' ? { id: 'LINE', text: 'Their defence stays deep and crowds the box.', advice: 'Attack → Final third: Shoot on sight' }
      : { id: 'LINE', text: 'Their defence holds a normal line. No easy space behind it.', advice: 'Attack → Final third: Work into box' });
  hints.push(oop.lineEngagement === 'ALL_OVER' ? { id: 'PRESS', text: 'They press all over the pitch and will chase your goalkeeper’s passes.', advice: 'Attack → Goalkeeper: Long' }
    : oop.lineEngagement === 'SIT_BACK' ? { id: 'PRESS', text: 'They sit back and wait. You will have time on the ball.', advice: 'Attack → Goalkeeper: Short' }
      : { id: 'PRESS', text: 'They only press in their own half.', advice: 'Attack → Passing: Short' });
  const flank = { LEFT: 'left', RIGHT: 'right' }[ip.passingFocus];
  hints.push(flank ? { id: 'FOCUS', text: `They like to attack down their ${flank}.`, advice: `Play a strong defender on your ${flank === 'left' ? 'right' : 'left'}.` }
    : ip.passingFocus === 'BOTH_FLANKS' ? { id: 'FOCUS', text: 'They attack down both sides.', advice: 'Keep full backs in your shape without the ball.' }
      : { id: 'FOCUS', text: 'They mix their attacks and have no favourite side.', advice: 'Keep your shape balanced.' });
  return { summary: `${formation(formationId).name} · ${style(styleId).name}`, hints };
}

// Two hints from any scout, one more for each hint talent or extra scout tier
const hintsShown = (scoutTier, talentHints, total) => Math.min(total, RULES.hintsBase + Math.max(0, scoutTier - 1) + talentHints);

module.exports = { RULES, chemistryScore, reportQuality, readiness, opponentHints, hintsShown };
