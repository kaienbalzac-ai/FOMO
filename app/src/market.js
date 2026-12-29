// Sorting and wording for the player market. No React, so it can be tested alone.
export const ROLES = [['ALL', 'All'], ['STAR', 'Star'], ['IMPORTANT', 'Important'], ['SQUAD', 'Squad']];
export const ROLE_TEXT = { STAR: 'STAR', IMPORTANT: 'IMPORTANT', SQUAD: 'SQUAD' };
export const ROLE_HELP = {
  ALL: 'Compared with your best player in the same position.',
  STAR: 'Better than anyone you have there. Costs more.',
  IMPORTANT: 'About as good as your best player there.',
  SQUAD: 'Cheaper cover, and young players to develop.',
};
export const YOUNG = 21;
export const STAMP = { GOOD: ['GOOD VALUE', '#3F7A00'], FAIR: ['FAIR PRICE', '#7F3AED'], HIGH: ['EXPENSIVE', '#B91C1C'] };

// Fee first, since it is paid at once; then the daily wage
export const byPrice = (a, b) => a.askingFeeCr - b.askingFeeCr || a.minimumWageCr - b.minimumWageCr || a.name.localeCompare(b.name);
export const inRole = (players, role) => players.filter((p) => role === 'ALL' || p.squadRole === role).sort(byPrice);
export const roleCounts = (players) => Object.fromEntries(ROLES.map(([id]) => [id, inRole(players, id).length]));

// Today's agent offers, the most useful for this club first
const ORDER = { STAR: 0, IMPORTANT: 1, SQUAD: 2 };
export const agentFeed = (players) => players.filter((p) => p.agentDeal).sort((a, b) => ORDER[a.squadRole] - ORDER[b.squadRole] || byPrice(a, b));
