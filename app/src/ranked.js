// Colours, symbols and small sums for the ranked ladder. No React, so it can be tested alone.
export const TIER = {
  GRASSROOTS: { color: '#A3A3A3', dark: '#3F3F46', mark: '▲' },
  SEMI_PRO: { color: '#C58B5A', dark: '#4A2F1B', mark: '◆' },
  PRO_LEAGUE: { color: '#CBD5E1', dark: '#334155', mark: '◆' },
  CONTINENTAL: { color: '#FACC15', dark: '#5B4306', mark: '★' },
  WORLD_CLASS: { color: '#67E8F9', dark: '#0E4A59', mark: '★' },
  LEGEND: { color: '#C4B5FD', dark: '#4C1D95', mark: '♛' },
};
const STRIPES = { III: 1, II: 2, I: 3 };
export const stripes = (tier) => STRIPES[tier.step] ?? 3;
// How full the bar to the next step is, from 0 to 100
export const progress = (rp, tier) => (tier.to === null ? 100 : Math.round(Math.min(1, Math.max(0, (rp - tier.from) / (tier.to - tier.from))) * 100));
export const signed = (n) => (n > 0 ? `+${n}` : String(n));
export const seasonLeft = (ends, now) => {
  const hours = Math.max(0, Math.floor((new Date(ends) - now) / 3600000));
  return hours >= 48 ? `${Math.floor(hours / 24)} days left` : hours >= 1 ? `${hours} ${hours === 1 ? 'hour' : 'hours'} left` : 'Ends within the hour';
};
export function searchText({ seconds, range, botIn }) {
  if (botIn === null || botIn > 0) return `Looking for a manager within ${range} RP${botIn ? ` · a bot plays if nobody comes in ${botIn} s` : seconds > 60 ? '. Few managers of your level are here right now' : ''}`;
  return 'Nobody is here right now. Finding you a bot…';
}
