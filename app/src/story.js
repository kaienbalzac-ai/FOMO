// Words and shapes shared by the club story screens. No React, so it can be tested alone.
export const splitName = (name) => { const i = name.lastIndexOf(' '); return i < 0 ? ['', name] : [name.slice(0, i), name.slice(i + 1)]; };
export const shortClub = (name) => (name ?? '').replace(/[^A-Za-z0-9 ]/g, '').trim().slice(0, 3).toUpperCase() || 'FC';

export function money(cr) {
  const n = Math.abs(cr), sign = cr < 0 ? '−' : '';
  if (n >= 1e6) return `${sign}${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace(/\.0$/, '')}M CR`;
  if (n >= 1000) return `${sign}${Math.round(n / 1000)}K CR`;
  return `${sign}${n} CR`;
}

// Seats around the four walls of the dressing room, in order from the top left, clockwise. Units are the room's width.
export function roomSeats(count, width) {
  const side = Math.max(2, Math.ceil((count - 9) / 2)), top = 5, bottom = Math.max(0, count - top - side * 2);
  const gap = width / top, step = 66, height = 74 + side * step + (bottom ? 74 : 12), seats = [];
  for (let i = 0; i < top; i++) seats.push({ x: gap * (i + 0.5), y: 8 });
  for (let i = 0; i < side; i++) seats.push({ x: width - gap / 2, y: 80 + i * step });
  // two each side of the door
  const low = [4, 3, 1, 0].slice(0, bottom);
  for (const i of low) seats.push({ x: gap * (i + 0.5), y: height - 68 });
  for (let i = side - 1; i >= 0; i--) seats.push({ x: gap / 2, y: 80 + i * step });
  return { height, seats: seats.slice(0, count) };
}

const GOAL = { half: 3.66, height: 2.44 };
// A shot as a share of the goal's width and height, held just outside the frame when it went far wide
export function goalSpot(shot) {
  if (shot.hitY === null || shot.hitZ === null) return null;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  return { x: clamp((shot.hitY + GOAL.half) / (GOAL.half * 2), -0.13, 1.13), y: clamp(1 - shot.hitZ / GOAL.height, -0.28, 1), inside: Math.abs(shot.hitY) <= GOAL.half && shot.hitZ <= GOAL.height };
}
// How many shots on target went to each ninth of the goal, top left first
export function goalZones(shots) {
  const zones = Array(9).fill(0);
  for (const shot of shots) {
    if (shot.result !== 'GOAL' && shot.result !== 'SAVED') continue;
    const s = goalSpot(shot);
    if (s) zones[Math.min(2, Math.max(0, Math.floor(s.y * 3))) * 3 + Math.min(2, Math.max(0, Math.floor(s.x * 3)))] += 1;
  }
  return zones;
}
const ROWS = ['top', 'middle', 'bottom'], COLUMNS = ['left', 'centre', 'right'];
export function favouriteCorner(shots) {
  const zones = goalZones(shots), most = Math.max(...zones);
  if (most < 2) return null;
  const i = zones.indexOf(most);
  return `${ROWS[Math.floor(i / 3)]} ${COLUMNS[i % 3]}`;
}

// Squares for a sale: each stands for the same amount, gold for what he cost and lime for the profit
export function profitBlocks(sales, most = 48) {
  const unit = Math.max(1, Math.max(0, ...sales.map((s) => Math.max(s.feeCr, s.costCr ?? 0))) / most);
  return { unit, blocks: sales.map((s) => {
    const cost = s.costCr ?? 0, total = Math.max(1, Math.round(Math.max(s.feeCr, cost) / unit));
    const gold = Math.min(total, Math.round(Math.min(cost, s.feeCr) / unit)), red = Math.round(Math.max(0, cost - s.feeCr) / unit);
    return { gold, lime: Math.max(0, total - gold - red), red };
  }) };
}

// The penalty about to be taken, if any: announced, and not struck yet
// What the pitch needs to know about each man: his short name, and whether he is a goalkeeper
export const castOf = (lineups) => new Map([...lineups.home, ...lineups.away].map((p) => [p.id, { name: splitName(p.name)[1], keeper: p.position === 'GK' }]));

export function penaltyNow(state) {
  const ready = state.events.filter((e) => e.type === 'PENALTY_READY').at(-1);
  if (!ready || state.over || (state.frame?.tick ?? 0) - ready.tick > 110) return null;
  return state.events.some((e) => e.type === 'SHOT' && e.seq > ready.seq) ? null : { side: ready.side, takerId: ready.playerId, keeperId: ready.detail?.keeperId ?? null, seq: ready.seq };
}
