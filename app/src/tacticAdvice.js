// Plain-language advice for the Create Tactic screens. No React, so it can be tested alone.
import { formation, readyShapes } from '../../shared/tactics.js';
import { rankReplacements } from './lineupHelp.js';

const GOOD = {
  passing: 'We pass the ball well', technique: 'Our players are comfortable on the ball', decisions: 'We make good decisions under pressure',
  teamwork: 'We work hard for each other', creativity: 'We have players who can create chances', stamina: 'We are fit enough to keep running',
  pace: 'We are quick', tackling: 'We are strong in the tackle', aggression: 'We compete for every ball', crossing: 'Our crossing is a weapon',
  dribbling: 'We can beat a man one on one', movement: 'Our runs are hard to follow', positioning: 'We hold our positions well',
  strength: 'We are physically strong', aerial: 'We win the ball in the air', shooting: 'We finish our chances',
};
const BAD = {
  passing: 'Our passing may let us down', technique: 'We can lose the ball too easily', decisions: 'We may rush decisions',
  teamwork: 'We do not always work as a team', creativity: 'We lack a creative spark', stamina: 'We may tire before the end',
  pace: 'We are not very quick', tackling: 'We are weak in the tackle', aggression: 'We can be pushed around', crossing: 'Our crossing needs work',
  dribbling: 'We struggle to beat a man', movement: 'Our movement is easy to read', positioning: 'We lose our positions',
  strength: 'We can be outmuscled', aerial: 'We lose the ball in the air', shooting: 'We waste chances',
};
const average = (players, key) => players.reduce((sum, p) => sum + Number(p.attributes?.[key] ?? p.ovr), 0) / players.length;
const firstTeam = (squad) => squad.filter((p) => p.available && p.position !== 'GK').sort((a, b) => b.ovr - a.ovr).slice(0, 14);

// Compares each attribute with the squad's own level, so a small club still learns what it is good at
export function styleAdvice(style, squad) {
  const team = firstTeam(squad);
  if (!team.length) return { score: 0, reasons: [] };
  const level = team.reduce((sum, p) => sum + p.ovr, 0) / team.length;
  const parts = style.attributes.map((key) => ({ key, edge: average(team, key) - level, weight: style.weights[key] ?? 1 }));
  const score = parts.reduce((sum, p) => sum + p.edge * p.weight, 0) / parts.reduce((sum, p) => sum + p.weight, 0);
  const reasons = [...parts].sort((a, b) => Math.abs(b.edge) - Math.abs(a.edge)).slice(0, 3)
    .map(({ key, edge }) => ({ good: edge >= 0, text: (edge >= 0 ? GOOD : BAD)[key] }))
    .sort((a, b) => Number(b.good) - Number(a.good));
  return { score, reasons };
}

const count = (shape, ...positions) => shape.slots.filter(([, position]) => positions.includes(position)).length;
const SUITS = {
  TIKI_TAKA: (f) => count(f, 'DM', 'CM', 'AM') >= 3, VERTICAL_TIKI_TAKA: (f) => count(f, 'DM', 'CM', 'AM') >= 3,
  CONTROL_POSSESSION: (f) => count(f, 'DM', 'CM', 'AM') >= 3, GEGENPRESS: (f) => count(f, 'W', 'AM', 'ST') >= 3,
  WING_PLAY: (f) => count(f, 'W') >= 2, ROUTE_ONE: (f) => count(f, 'ST') >= 2,
  FLUID_COUNTER_ATTACK: (f) => count(f, 'W', 'AM', 'ST') >= 3, DIRECT_COUNTER_ATTACK: (f) => count(f, 'ST') >= 2 || count(f, 'W') >= 2,
  CATENACCIO: (f) => backLine(f) >= 5 || count(f, 'DM') >= 1, LOW_BLOCK: (f) => backLine(f) >= 5 || count(f, 'DM') >= 1,
};
export const backLine = (shape) => shape.slots.filter(([id]) => ['DL', 'DCL', 'DC', 'DCR', 'DR'].includes(id)).length;
const GROUP = { CB: 'central defence', FB: 'the full-back positions', DM: 'defensive midfield', CM: 'central midfield', AM: 'attacking midfield', W: 'the wings', ST: 'attack' };

// How strong our best eleven would be in this shape, and why
export function shapeAdvice(shapeId, styleId, squad) {
  const shape = formation(shapeId);
  const free = new Set(squad.filter((p) => p.available));
  let total = 0;
  for (const [, position] of shape.slots) {
    const best = rankReplacements([...free], position)[0];
    if (best) { total += best.rating; free.delete(best.player); }
  }
  const suits = SUITS[styleId]?.(shape) ?? true;
  const reasons = [suits ? { good: true, text: 'This shape suits the style you chose' } : { good: false, text: 'This shape does not suit the style very well' }];
  const depth = Object.keys(GROUP).map((position) => ({
    position, need: count(shape, position), have: squad.filter((p) => p.available && p.position === position).length,
  })).filter((d) => d.need);
  for (const d of depth.filter((x) => x.have < x.need).slice(0, 2)) reasons.push({ good: false, text: `We are short of players in ${GROUP[d.position]}` });
  for (const d of depth.filter((x) => x.have >= x.need + 2).sort((a, b) => (b.have - b.need) - (a.have - a.need)).slice(0, 4 - reasons.length)) {
    reasons.push({ good: true, text: `We have good depth in ${GROUP[d.position]}` });
  }
  return { score: total / shape.slots.length + (suits ? 1.5 : 0), reasons: reasons.sort((a, b) => Number(b.good) - Number(a.good)) };
}

export const shapes = () => readyShapes().map((s) => ({ ...s, back: backLine(formation(s.id)) }));
// The best three get a star
export const recommended = (scored) => new Set([...scored].sort((a, b) => b.score - a.score).slice(0, 3).map((x) => x.id));

// One sentence each on what the current settings mean on the pitch
export function defenceSummary(oop) {
  const line = { DEEP: 'We defend close to our own goal', BALANCED: 'We hold a normal line', HIGH: 'We push up the pitch' }[oop.defensiveLine];
  const press = { SIT_BACK: 'and wait for them to come to us.', OWN_HALF: 'and close them down in our half.', ALL_OVER: 'and chase the ball everywhere.' }[oop.lineEngagement];
  const risks = [];
  if (oop.defensiveLine === 'HIGH') risks.push('fast strikers can run in behind');
  if (oop.defensiveLine === 'DEEP') risks.push('they get more time on the ball');
  if (oop.tackling === 'COMMITTED') risks.push('more fouls and cards');
  if (oop.offsideTrap && oop.defensiveLine !== 'HIGH') risks.push('the offside trap works best with a high line');
  return { text: `${line} ${press}`, risk: risks.length ? `Watch out: ${risks.join('; ')}.` : null };
}

const PASS = { SHORT: 'Short, safe passes', MIXED: 'A mix of passes', DIRECT: 'Quick forward passes', LONG: 'Long balls' };
const FOCUS = { LEFT: 'down the left', CENTRE: 'through the middle', RIGHT: 'down the right', BOTH_FLANKS: 'down both sides', MIXED: 'wherever there is space' };
export function attackSummary(ip) {
  const risks = [];
  if (ip.passingStyle === 'LONG') risks.push('we give the ball away more often');
  if (ip.finalThird.includes('SHOOT_ON_SIGHT') && ip.finalThird.includes('WORK_INTO_BOX')) risks.push('Shoot On Sight and Work Into Box pull in opposite directions');
  if (ip.finalThird.length > 3) risks.push('too many orders at once are harder to follow');
  return { text: `${PASS[ip.passingStyle]}, ${FOCUS[ip.passingFocus]}.`, risk: risks.length ? `Watch out: ${risks.join('; ')}.` : null };
}

export function cornerSummary(c) {
  const aim = { NEAR_POST: 'the near post', CENTRAL: 'the middle of the box', FAR_POST: 'the far post' }[c.aim];
  const kind = c.delivery === 'INSWINGER' ? 'An inswinger to' : 'An outswinger to';
  const effect = c.delivery === 'INSWINGER' ? 'Harder to win, but more dangerous.' : 'Easier to win, but the header is harder to score.';
  const men = { DEFEND_TRANSITION: 'Players stay back in case of a counter.', BALANCED: '', STAY_HIGH: 'More players join in, which leaves space behind.' }[c.commitment];
  return `${kind} ${aim}. ${effect}${men ? ` ${men}` : ''}`;
}
export function cornerDefenceSummary(d) {
  const marking = { ZONAL: 'Each player guards a zone: strong in the middle, weaker at the posts.', HYBRID: 'Some guard zones, some follow a man.',
    PLAYER: 'Everyone follows a man: strong at the posts, weaker in the middle.' }[d.marking];
  const posts = { NONE: '', NEAR: 'One man clears shots off the line at the near post.', BOTH: 'Both posts are covered, with fewer players to win the header.' }[d.posts];
  const men = { DEFEND_BOX: 'Everybody comes back.', BALANCED: '', COUNTER: 'Two quick players stay up for the break.' }[d.commitment];
  return [marking, posts, men].filter(Boolean).join(' ');
}
