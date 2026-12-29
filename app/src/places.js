// Screens that belong together share one card on the Club Hub and a row of tabs on top. No React, so it can be tested alone.
export const GROUPS = {
  inbox: [['inbox', 'MESSAGES'], ['news', 'TRANSFER NEWS']],
  matches: [['matches', 'MY MATCHES'], ['competitions', 'COMPETITIONS'], ['cups', 'DAILY CUP']],
  room: [['room', 'THE ROOM'], ['stats', 'CLUB STATS'], ['assistant', 'ASSISTANT']],
  recruitment: [['recruitment', 'MARKET'], ['talks', 'PLAYER TALKS']],
  finance: [['finance', 'MONEY'], ['sponsorship', 'SPONSORS']],
  board: [['board', 'THE BOARD'], ['reputation', 'REPUTATION']],
  history: [['history', 'TROPHIES'], ['awards', 'AWARDS']],
};
export const groupOf = (name) => Object.entries(GROUPS).find(([, tabs]) => tabs.some(([id]) => id === name))?.[0] ?? null;
export const MENU = [
  { id: 'squad', title: 'Players', icon: '♟' }, { id: 'room', title: 'Dressing Room', icon: '▥' }, { id: 'matches', title: 'Matches', icon: '◉' },
  { id: 'recruitment', title: 'Recruitment', icon: '⌕' }, { id: 'inbox', title: 'Inbox', icon: '✉' }, { id: 'finance', title: 'Finance', icon: '¤' },
  { id: 'stadium', title: 'Stadium', icon: '⌂' }, { id: 'board', title: 'The Board', icon: '◈' }, { id: 'history', title: 'Trophy Room', icon: '♛' },
  { id: 'talent', title: 'Talents', icon: '◇' }, { id: 'shop', title: 'Shop', icon: '▣' }, { id: 'manual', title: 'Manual', icon: '?' },
];
