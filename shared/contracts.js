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

module.exports = { RULES, BONUSES, wantedRaise, quoteRenewal, recommendRenewal };
