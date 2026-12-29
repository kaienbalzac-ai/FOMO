// Words for the daily cups and the World Cup. No React, so it can be tested alone.
export const THEME = {
  KNOCKOUT: { name: 'Knockout Night', icon: '⚔️', rule: 'Normal matches. Lose once and you are out.' },
  YOUTH: { name: 'Youth Cup', icon: '🌱', rule: 'Players aged 21 or under play above their level.' },
  FORMATION: { name: 'Same Shape', icon: '📐', rule: 'Every team plays the same formation. It cannot be changed.' },
  PENALTY: { name: 'Shoot-out Night', icon: '🎯', rule: 'No match, only penalties.' },
};
export const STAGES = [['R16', 'Round of 16'], ['QF', 'Quarter-finals'], ['SF', 'Semi-finals'], ['FINAL', 'Final']];
export const cupName = (c) => (c.kind === 'WORLD' ? 'World Cup' : c.kind === 'INVITE' ? 'Invitational' : THEME[c.theme]?.name ?? 'Daily Cup');
export const PLACE = { 1: 'Champions', 2: 'Runners-up', 3: 'Third place', 5: 'Out in the quarter-finals', 9: 'Out in the first round', 17: 'Out in the groups' };
export const MEDAL = { 1: '🥇', 2: '🥈', 3: '🥉' };
export const monthNames = (months) => months.map((m) => ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][m - 1]);
