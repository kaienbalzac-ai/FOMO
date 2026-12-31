// Turns inbox facts into words. No React, so it can be tested alone.
import { cupName, MEDAL, PLACE } from './cups.js';
import { num, when } from './format.js';

const CONTEST = { LEAGUE: 'League', LOC_CUP: 'Cup', ULC: 'ULC', PLAYOFF: 'Playoff', FRIENDLY: 'Friendly', RANKED: 'Ranked', QUICK: 'Daily Cup', WORLD_CUP: 'World Cup' };
const seasonName = (d) => `${d.year} · Season ${d.number}`;
const time = (d) => (d.kickoffUtc ? when(d.kickoffUtc) : 'as soon as you accept');

export const place = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : { 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] ?? 'th'}`;

export function goalText({ goal, target }) {
  if (goal === 'LEAGUE_RANK') return target === 1 ? 'Win the league' : `Finish ${place(target)} or higher`;
  if (goal === 'HOME_WINS') return `Win ${target} home ${target === 1 ? 'match' : 'matches'}`;
  return `Play a player aged 21 or under in ${target} matches`;
}

const COPY = {
  WELCOME: (d) => ({ icon: '👋', title: `Welcome to ${d.club}`, body: `The board has given you ${num(d.cr)} CR to start. Set up your tactic, then play a friendly to try it.`, action: { label: 'OPEN TACTICS', go: ['squad', { tab: 'tactics' }] } }),
  MATCH: (d) => ({
    icon: { W: '✅', D: '➖', L: '❌' }[d.outcome],
    title: `${{ W: 'You beat', D: 'You drew with', L: 'You lost to' }[d.outcome]} ${d.opponent} ${d.goalsFor}-${d.goalsAgainst}`,
    body: [`${CONTEST[d.competition] ?? d.competition}, ${d.home ? 'home' : 'away'}.`, d.penalties ? `Penalties ${d.penalties.for}-${d.penalties.against}.` : null,
      d.best?.name ? `${d.best.name} was your best player (${d.best.rating.toFixed(1)}).` : null, d.cr > 0 ? `The match earned ${num(d.cr)} CR.` : null].filter(Boolean).join(' '),
    action: { label: 'MATCH REPORT', fixtureId: d.fixtureId },
  }),
  SEASON: (d) => ({
    icon: d.rank === 1 ? '🏆' : { UP: '⬆️', DOWN: '⬇️', STAY: '🏁' }[d.move],
    title: d.rank === 1 ? `Champions of ${d.division}!` : `You finished ${place(d.rank)} in ${d.division}`,
    body: [{ UP: `You are promoted to ${d.nextDivision}!`, DOWN: `You go down to ${d.nextDivision}.`, STAY: `You stay in ${d.nextDivision}.` }[d.move],
      d.prizeCr > 0 ? `Prize money: ${num(d.prizeCr)} CR.` : null,
      ...(d.goals ?? []).map((g) => `${g.met ? '✓' : '✗'} ${goalText(g)}.`),
      d.bonusCr > 0 ? `Board bonus: ${num(d.bonusCr)} CR.` : null].filter(Boolean).join(' '),
    action: { label: 'SEE THE BOARD', go: ['board'] },
  }),
  BOARD_GOALS: (d) => ({ icon: '🎯', title: `The board’s goals for ${seasonName(d)}`, body: d.goals.map((g) => `${goalText(g)} (${num(g.rewardCr)} CR).`).join(' '), action: { label: 'SEE THE BOARD', go: ['board'] } }),
  AWARD: (d) => ({ icon: '⭐', title: `${d.player} wins an award`, body: `${d.award}, ${d.season}.`, action: { label: 'SEE YOUR PLAYERS', go: ['squad'] } }),
  YOUTH: (d) => ({ icon: '🌱', title: 'New young players', body: `${d.academy ? `Your academy has ${d.academy} new players from your country. Only you can sign them this season. ` : ''}${d.count} more teenagers are looking for their first club.`, action: { label: 'OPEN THE MARKET', go: ['recruitment', { section: 'players' }] } }),
  CHALLENGE: (d) => ({ icon: '📨', title: `${d.club} want a friendly`, body: `Kick-off: ${time(d)}.`, action: { label: 'ANSWER', go: ['matches', { tab: 'friendly' }] } }),
  CHALLENGE_YES: (d) => ({ icon: '🤝', title: `${d.club} said yes`, body: 'The friendly is on.', action: { label: 'SEE FRIENDLIES', go: ['matches', { tab: 'friendly' }] } }),
  CHALLENGE_NO: (d) => ({ icon: '🚫', title: `${d.club} said no`, body: 'They do not want to play this friendly.', action: { label: 'FIND ANOTHER CLUB', go: ['matches', { tab: 'friendly' }] } }),
  TALK: (d) => ({ icon: { RAISE: '💰', CONTRACT: '✍️', BENCHED: '😤', OFFER: '📞' }[d.talk],
    title: { RAISE: `${d.player} wants a raise`, CONTRACT: `${d.player} wants a new contract`, BENCHED: `${d.player} is tired of the bench`, OFFER: `${d.club} want to buy ${d.player}` }[d.talk],
    body: `You have ${d.hours} hours to answer. ${d.talk === 'OFFER' ? 'After that the offer is gone.' : 'Saying nothing will hurt his morale.'}`, action: { label: 'ANSWER', go: ['talks'] } }),
  PROMISE: (d) => ({ icon: d.kept ? '🤝' : '💔', title: d.kept ? `${d.player} is grateful` : `You broke your promise to ${d.player}`, body: d.kept ? 'You said he would play, and he did. His morale is up.' : 'You said he would play and he did not. His morale is down a lot.', action: { label: 'SEE YOUR PLAYERS', go: ['squad'] } }),
  WONDERKID: (d) => ({ icon: '🌟', title: `${d.player} surprises everyone`, body: `Your coaches cannot believe it: his potential went up by ${d.by}. Let him play!`, action: { label: 'SEE YOUR PLAYERS', go: ['squad'] } }),
  AUCTION_OUTBID: (d) => ({ icon: '🔨', title: `${d.club} bid more for ${d.player}`, body: `The price is ${num(d.cr)} CR now. Your money is back in your account.`, action: { label: 'BID AGAIN', go: ['recruitment', { section: 'auctions' }] } }),
  AUCTION_WON: (d) => ({ icon: '🔨', title: `You won ${d.player}!`, body: `He joins ${d.club ? `from ${d.club} ` : ''}for ${num(d.cr)} CR, with a contract for one year.`, action: { label: 'SEE YOUR PLAYERS', go: ['squad'] } }),
  AUCTION_SOLD: (d) => ({ icon: '💰', title: `${d.player} is sold`, body: `${d.club} had the highest bid: ${num(d.cr)} CR.`, action: { label: 'OPEN FINANCE', go: ['finance'] } }),
  AUCTION_UNSOLD: (d) => ({ icon: '🔨', title: `Nobody bid for ${d.player}`, body: 'He stays with you. Try again with a lower price.', action: { label: 'SEE YOUR PLAYERS', go: ['squad'] } }),
  CUP_DRAW: (d) => ({ icon: '🎟️', title: `${cupName(d)}: the draw is made`, body: `Your first match is ${when(d.kickoffUtc)}. Lead your team live, or let it play by itself.`, action: { label: 'SEE THE CUP', go: ['cups'] } }),
  CUP_RESULT: (d) => ({ icon: MEDAL[d.place] ?? '🏁', title: `${cupName(d)}: ${PLACE[d.place]}`, body: [d.cr ? `You earned ${num(d.cr)} CR${d.diamonds ? ` and ${d.diamonds} diamonds` : ''}.` : 'Better luck in the next one.', d.invited ? 'You are invited to Sunday’s Invitational!' : null].filter(Boolean).join(' '), action: d.kind === 'WORLD' ? { label: 'SEE THE WORLD CUP', go: ['competitions', { tab: 'world' }] } : { label: 'SEE THE CUP', go: ['cups'] } }),
  NATION_COACH: (d) => ({ icon: '🌍', title: `You are the coach of ${d.nation}!`, body: `You are the best-known manager of your country. The World Cup starts ${when(d.startsUtc)}.`, action: { label: 'SEE YOUR GROUP', go: ['competitions', { tab: 'world' }] } }),
  CALLED_UP: (d) => ({ icon: '🌍', title: `${d.nation} call up ${d.players.includes(', ') ? `${d.players.split(', ').length} of your players` : d.players}`, body: `${d.players} will play at the World Cup. They stay fit for your club.`, action: { label: 'SEE THE WORLD CUP', go: ['competitions', { tab: 'world' }] } }),
  INJURED: (d) => ({ icon: '🚑', title: `${d.player} is hurt`, body: `He misses about ${d.matches} ${d.matches === 1 ? 'match' : 'matches'} and is back ${when(d.untilUtc)}. Put someone else in your lineup.`, action: { label: 'CHECK YOUR LINEUP', go: ['squad', { tab: 'tactics' }] } }),
  RANKED_SEASON: (d) => ({ icon: MEDAL[d.place] ?? '🎖️', title: `Ranked season ${d.season}: ${d.tier}`, body: `You finished ${place(d.place)} with ${num(d.rp)} RP. ${d.cr ? `Your prize is ${num(d.cr)} CR and ${d.diamonds} diamonds.` : `You played ${d.matches} of the ${d.needed} matches needed for a prize.`} The new season starts for you at ${num(d.next)} RP.`, action: { label: 'SEE RANKED', go: ['matches', { tab: 'ranked' }] } }),
  WAGES_LATE: (d) => ({ icon: '💸', title: 'You could not pay all the wages', body: `You paid ${num(d.paidCr)} CR and still owe ${num(d.owedCr)} CR. Your players are unhappy. Sell a player or earn more before next Monday.`, action: { label: 'OPEN FINANCE', go: ['finance'] } }),
  LOAN_BACK: (d) => ({ icon: '↩️', title: `${d.player} is back from ${d.club}`, body: `He played ${d.apps} ${d.apps === 1 ? 'match' : 'matches'} there. ${d.growth ? `His ability went up by ${d.growth}!` : 'He did not play enough to improve.'}`, action: { label: 'SEE YOUR PLAYERS', go: ['squad'] } }),
  LOAN_OVER: (d) => ({ icon: '👋', title: `${d.player} has left`, body: `His loan is over and he is back at ${d.club}.`, action: { label: 'FIND A NEW PLAYER', go: ['recruitment', { section: 'loans' }] } }),
  STREAK_LEADERBOARD: (d) => ({ icon: '🔥', title: `${place(d.rank)} in the login streak table`, body: `Your streak of ${d.streak} days earned ${num(d.cr)} CR.`, action: null }),
  STREAK_FREEZE_USED: (d) => ({ icon: '🧊', title: 'A freeze saved your streak', body: `You missed a day, but your ${d.streak}-day streak is safe.`, action: null }),
};
export const KINDS = Object.keys(COPY);

// A kind this version of the app does not know yet still shows as something readable
export const describe = (message) => (COPY[message.kind] ? COPY[message.kind](message.data) : { icon: '✉', title: 'News from your club', body: 'Update the app to read this message.', action: null });

export const FILTERS = [['ALL', 'ALL'], ['MATCH', 'MATCHES'], ['CLUB', 'CLUB']];
export const filterMessages = (messages, filter) => messages.filter((m) => filter === 'ALL' || (filter === 'MATCH') === ['MATCH', 'CHALLENGE', 'CHALLENGE_YES', 'CHALLENGE_NO'].includes(m.kind));

export const confidenceWord = (n) => (n >= 80 ? 'Delighted' : n >= 60 ? 'Pleased' : n >= 40 ? 'Satisfied' : n >= 20 ? 'Worried' : 'Losing patience');
