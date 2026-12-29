// How a stadium is drawn. No React, so it can be tested alone.
import { crowdLevel } from './matchSounds.js';

export const STARTER = { levels: { NORTH: 1, SOUTH: 1, EAST: 1, WEST: 1 }, capacity: 5000, attendance: 3000 };

// The colours of each look: seats, roof, light and the two halves of the crowd
export const PALETTES = {
  MIDNIGHT: { seats: [23, 20, 38], deep: [58, 36, 110], glow: '#7C3AED', light: '#D9D6FF', best: '#C6FF34', crowd: ['#C6FF34', '#A78BFA'] },
  ROYAL: { seats: [30, 24, 12], deep: [96, 70, 18], glow: '#D4A017', light: '#FFF1C2', best: '#FFD84D', crowd: ['#FFD84D', '#FFFFFF'] },
  OCEAN: { seats: [10, 26, 38], deep: [12, 78, 112], glow: '#0EA5E9', light: '#CFF3FF', best: '#5EEAD4', crowd: ['#5EEAD4', '#7DD3FC'] },
  INFERNO: { seats: [36, 14, 10], deep: [122, 32, 14], glow: '#F97316', light: '#FFE1C4', best: '#FF4D2E', crowd: ['#FF8A4C', '#FFD0A8'] },
  AURORA: { seats: [12, 30, 26], deep: [22, 96, 74], glow: '#34D399', light: '#DDFFEF', best: '#E879F9', crowd: ['#6EE7B7', '#E879F9'] },
  SAKURA: { seats: [36, 18, 28], deep: [122, 44, 84], glow: '#F472B6', light: '#FFE4F1', best: '#FFC2DD', crowd: ['#F9A8D4', '#FFFFFF'] },
};

// Every level adds something you can see: a roof, then lights, then a bright edge. Every look has all five.
export function bowlLook(level, skin = 'MIDNIGHT') {
  const n = Math.min(5, Math.max(1, level)), p = PALETTES[skin] ?? PALETTES.MIDNIGHT, f = (n - 1) / 4;
  const stand = `rgb(${p.seats.map((v, i) => Math.round(v + (p.deep[i] - v) * f)).join(',')})`;
  return { stand, crowd: p.crowd, roof: n >= 4 ? p.best : n >= 2 ? p.glow : null, lights: n >= 3 ? p.light : null, rim: n >= 5 ? p.best : n >= 2 ? p.glow : '#2A2A33', glow: n >= 3 ? (n - 2) * 5 : 0, board: p.glow };
}

const chance = (n) => { let h = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

// The same seats are taken every time it is drawn. Two texts, for fans in two colours.
export function crowdText(columns, rows, fill, seed) {
  const halves = [[], []];
  for (let r = 0; r < rows; r++) {
    const line = ['', ''];
    for (let c = 0; c < columns; c++) {
      const n = chance(seed * 100003 + r * 997 + c), half = chance(seed * 7919 + r * 31 + c * 17) < 0.5 ? 0 : 1;
      // each stand draws half of its people twice over, so half the fill is enough here
      const taken = n < fill * 0.62;
      line[half] += taken ? '•' : ' ';
      line[1 - half] += ' ';
    }
    halves[0].push(line[0]); halves[1].push(line[1]);
  }
  return halves.map((h) => h.join('\n'));
}

// 0 calm, 1 excited near a goal, 2 just after one
export function crowdMood(frame, events) {
  if (!frame) return 0;
  const goal = [...events].reverse().find((e) => e.type === 'GOAL' || e.type === 'SHOOTOUT_GOAL');
  if (goal && frame.tick - goal.tick < 90) return 2;
  return crowdLevel(frame) > 0.6 ? 1 : 0;
}

// The stadium as a whole is as good as its four stands together
export const stadiumLevel = (levels) => Math.floor(Object.values(levels).reduce((t, n) => t + n, 0) / 4);

// The dressing room grows with it
export function roomLook(level) {
  return [
    null,
    { name: 'Simple room', wall: '#27272A', floor: '#18181B', chair: '#27272A', trim: null, lamps: 0 },
    { name: 'Tidy room', wall: '#3A3358', floor: '#1A1822', chair: '#2A2440', trim: null, lamps: 0 },
    { name: 'Modern room', wall: '#5B3FB0', floor: '#1C1730', chair: '#33265C', trim: '#7C3AED', lamps: 3 },
    { name: 'Elite room', wall: '#7C3AED', floor: '#1F1838', chair: '#3D2B73', trim: '#C6FF34', lamps: 5 },
    { name: 'Champions’ room', wall: '#FACC15', floor: '#261D42', chair: '#4A3389', trim: '#FACC15', lamps: 7 },
  ][Math.min(5, Math.max(1, level))];
}
