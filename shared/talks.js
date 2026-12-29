'use strict';
// What a player can want, what the manager can say, and what each answer does.
const RULES = require('../config/balance.json').talks;

// Temper matters: a loyal player forgives, a fiery one does not
const TEMPER = { PROFESSIONAL: 0.8, LEADER: 0.9, AMBITIOUS: 1.2, LOYAL: 0.6, CALM: 0.7, FIERY: 1.5 };
const mood = (morale, personality) => (morale < 0 ? Math.round(morale * (TEMPER[personality] ?? 1)) : morale);

// Each answer: { id, label, help, morale } plus what else it does. `morale` is the usual change, before temper.
function answersFor(talk, player) {
  const wage = Number(player.wageCr), up = (pct) => Math.ceil(wage * (100 + pct) / 100);
  const m = (value) => mood(value, player.personality), d = talk.data;
  if (talk.kind === 'RAISE') return [
    { id: 'YES', label: `PAY ${d.pct}% MORE`, wageCr: up(d.pct), morale: 10 },
    { id: 'HALF', label: `OFFER ${Math.round(d.pct / 2)}%`, wageCr: up(Math.round(d.pct / 2)), morale: 0, gamble: true },
    { id: 'NO', label: 'SAY NO', morale: m(-14) },
  ];
  if (talk.kind === 'CONTRACT') return [
    { id: 'YES', label: `SIGN ${d.months / 12} MORE YEARS`, wageCr: up(d.pct), months: d.months, morale: 8 },
    { id: 'LATER', label: 'TALK LATER', morale: m(-4) },
    { id: 'NO', label: 'SAY NO', morale: m(-9) },
  ];
  if (talk.kind === 'BENCHED') return [
    { id: 'PROMISE', label: `PROMISE HE WILL PLAY`, morale: 6, promise: true },
    { id: 'PATIENCE', label: 'ASK FOR PATIENCE', morale: m(-5) },
    { id: 'NO', label: 'TELL HIM TO TRAIN HARDER', morale: m(-10) },
  ];
  return [
    { id: 'SELL', label: 'SELL HIM', sale: true, morale: 0 },
    { id: 'KEEP_PAY', label: `KEEP HIM, PAY ${RULES.keepPct}% MORE`, wageCr: up(RULES.keepPct), morale: 6 },
    { id: 'NO', label: 'TURN IT DOWN', morale: m(-8) },
  ];
}
const silence = (player) => mood(RULES.silenceMorale, player.personality);

module.exports = { RULES, answersFor, silence, mood };
