'use strict';
// Contract terms, shared by the server (which decides) and the app (which previews).
const { config } = require('./rules');

const RULES = config.contracts;
const BONUSES = Object.keys(RULES.bonusDays); // LOW, NORMAL, GENEROUS

// Better players, and players with a lot of growth left, ask for a bigger raise
function wantedRaise({ ovr, potential }) {
  const step = (ovr >= 65 ? 1 : 0) + (ovr >= 80 ? 1 : 0) + (potential - ovr >= 10 ? 1 : 0);
  return RULES.raisePct[Math.min(step, RULES.raisePct.length - 1)];
}

// A generous bonus makes up for one step of raise; a low one costs a step
function quoteRenewal(player, { years, raisePct, bonus }, discountPct = 0) {
  if (!RULES.years.includes(years) || !RULES.raisePct.includes(raisePct) || !BONUSES.includes(bonus)) throw new RangeError('unknown contract terms');
  const wantsPct = wantedRaise(player);
  const wageCr = Math.ceil(player.wageCr * (100 + raisePct) / 100);
  const fullBonusCr = wageCr * RULES.bonusDays[bonus];
  const offered = RULES.raisePct.indexOf(raisePct) + BONUSES.indexOf(bonus) - 1;
  return {
    wantsPct, wageCr, fullBonusCr,
    bonusCr: Math.round(fullBonusCr * (100 - discountPct) / 100),
    months: years * 12,
    accepted: offered >= RULES.raisePct.indexOf(wantsPct),
  };
}

// The cheapest terms the player accepts, over the whole contract
function recommendRenewal(player, years, discountPct = 0) {
  return RULES.raisePct.flatMap((raisePct) => BONUSES.map((bonus) => ({ raisePct, bonus })))
    .map((offer) => ({ ...offer, quote: quoteRenewal(player, { years, ...offer }, discountPct) }))
    .filter((offer) => offer.quote.accepted)
    .map(({ raisePct, bonus, quote }) => ({ raisePct, bonus, totalCr: quote.wageCr * years * 365 + quote.bonusCr }))
    .sort((a, b) => a.totalCr - b.totalCr)[0];
}

// A bonus clause: he takes less every day, and earns it back when he does his job
const CLAUSES = RULES.clauses;
const clausesFor = (position) => [['GK', 'CB', 'FB'].includes(position) ? 'CLEAN_SHEET' : 'GOAL', 'APPEARANCE', 'CUP'];
const wageWithClause = (minimumCr, type) => (type ? Math.ceil(minimumCr * (100 - CLAUSES[type].cutPct) / 100) : minimumCr);
const clauseCr = (minimumCr, type) => (type ? Math.max(1, Math.round(minimumCr * CLAUSES[type].times)) : 0);
// What one match costs: `did` is what he did in it
function clauseDue({ type, cr }, did) {
  if (type === 'GOAL') return cr * did.goals;
  if (type === 'CLEAN_SHEET') return did.minutes >= 60 && did.conceded === 0 ? cr : 0;
  if (type === 'APPEARANCE') return did.minutes > 0 ? cr : 0;
  return type === 'CUP' && did.minutes > 0 && did.cupWin ? cr : 0;
}

module.exports = { CLAUSES, clausesFor, wageWithClause, clauseCr, clauseDue, RULES, BONUSES, wantedRaise, quoteRenewal, recommendRenewal };
