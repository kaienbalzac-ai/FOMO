'use strict';
// What a club's board asks for in one season.
const { config } = require('./rules');

const RULES = config.board;

// strength: 1 for the best squad in the league, up to 14
function seasonGoals({ strength, division, homeMatches, confidence }) {
  const top = division.autoPromoteRanks.length ? Math.max(...division.autoPromoteRanks) : RULES.topDivisionTarget;
  const safe = division.autoRelegateRanks.length ? Math.min(...division.autoRelegateRanks) - 1 : RULES.bottomDivisionTarget;
  const level = strength <= 3 ? 0 : strength <= 7 ? 1 : 2;
  const base = division.rankPrizeCr['7'] * (RULES.bonusRange[0] + (RULES.bonusRange[1] - RULES.bonusRange[0]) * confidence / 100);
  const reward = (goal) => Math.round(base * RULES.rewardShare[goal] / 1000) * 1000;
  return [
    { goal: 'LEAGUE_RANK', target: [top, 7, safe][level], rewardCr: reward('LEAGUE_RANK') },
    { goal: 'HOME_WINS', target: Math.max(1, Math.round(homeMatches * RULES.homeWinShare[level])), rewardCr: reward('HOME_WINS') },
    { goal: 'YOUTH', target: RULES.youthMatches, rewardCr: reward('YOUTH') },
  ];
}

const isMet = (goal, target, value) => (goal === 'LEAGUE_RANK' ? value !== null && value <= target : value >= target);
const nextConfidence = (now, results) => Math.min(100, Math.max(0, results.reduce(
  (sum, r) => sum + RULES.confidence[r.goal][r.met ? 'met' : 'missed'], now)));

module.exports = { RULES, seasonGoals, isMet, nextConfidence };
