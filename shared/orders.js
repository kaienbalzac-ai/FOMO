'use strict';
// Reads what a manager writes, in English, and turns it into rules the assistant can follow:
// "If losing after minute 70, play 4-2-4 and attack with everyone". Nothing is guessed: a sentence it
// cannot read is given back, so the manager can say it another way.
const { readyShapes } = require('./tactics');

const MAX_RULES = 8;
const shapes = new Map(readyShapes().map((s) => [s.name, s.id]));
const SHAPE = /\b\d(?:\s?-\s?\d){2,3}\b/g;
const shapesIn = (text) => (text.match(SHAPE) ?? []).map((s) => s.replace(/\s/g, ''));
const THEM = /\b(opponent'?s?|opposition|enemy|they|their|them)\b/;

// What must be true
function readWhen(text) {
  const when = {}, said = [];
  const them = THEM.test(text);
  const goals = Number(/\b(\d) goals?\b/.exec(text)?.[1] ?? /\bby (\d)\b/.exec(text)?.[1] ?? 1);
  if (/\b(losing|lose|behind|trailing)\b/.test(text)) { when.behind = goals; said.push(goals > 1 ? `losing by ${goals} or more` : 'losing'); }
  else if (/\b(leading|winning|win|ahead)\b/.test(text)) { when.ahead = goals; said.push(goals > 1 ? `leading by ${goals} or more` : 'leading'); }
  else if (/\b(draw|drawing|level|tied)\b/.test(text)) { when.level = true; said.push('level'); }
  const last = /\b(\d{1,2}) (?:minutes?|min) left\b/.exec(text) ?? /\blast (\d{1,2}) (?:minutes?|min)\b/.exec(text);
  const minute = last ? 90 - Number(last[1]) : Number((/\b(?:minute|min)\s*(\d{1,3})\b/.exec(text) ?? /\b(\d{1,3})\s*(?:minutes?|min|')/.exec(text) ?? /\bafter\s+(\d{2})\b/.exec(text))?.[1] ?? NaN);
  if (/\b(second half)\b/.test(text)) { when.minute = 46; said.push('in the second half'); }
  else if (/\b(half ?time)\b/.test(text)) { when.minute = 45; said.push('from half time'); }
  else if (minute >= 1 && minute <= 119) { when.minute = minute; said.push(`from minute ${minute}`); }
  if (/\b(red card|sent off)\b/.test(text)) { when[them ? 'theirRed' : 'ourRed'] = true; said.push(them ? 'they have a man sent off' : 'you have a man sent off'); }
  const [shape] = shapesIn(text);
  if (shape) {
    if (!shapes.has(shape)) return { unknownShape: shape };
    when.theirShape = shapes.get(shape); said.push(`they play ${shape}`);
  }
  return { when, said };
}

const VERY = /\b(all[- ]out|everyone|everybody|overload|all attack)\b/;
const TWEAKS = [
  ['SHUT_UP_SHOP', /\b(park the bus|shut up shop)\b/, 'lock the defence'],
  ['PRESS_AGGRESSIVELY', /\b(press|pressing)\b/, 'press hard'],
  ['BREATHER', /\b(slow(?: down)?|save energy|breather)\b/, 'slow the game down'],
  ['GO_NARROWER', /\b(narrow(?:er)?)\b/, 'play narrower'],
  ['SWAP_WINGS', /\b(swap (?:the )?wing(?:er)?s?)\b/, 'swap the wingers'],
  ['PLAY_OUT_FROM_BACK', /\b(from the back)\b/, 'play out from the back'],
];
const SHOUTS = [
  ['ENCOURAGE', /\b(encourage)\b/, 'encourage the team'], ['PRAISE', /\b(praise)\b/, 'praise the team'],
  ['CALM_DOWN', /\b(calm(?: down)?)\b/, 'calm the team down'], ['DEMAND_MORE', /\b(demand more)\b/, 'demand more'],
];

// Who should do it: a line of the team, or one man by name
const GROUPS = [
  ['ATTACK', /\b(strikers?|forwards?|centre forward)\b/, 'the strikers', ['ST']],
  ['WINGS', /\b(wingers?)\b/, 'the wingers', ['W']],
  ['MIDFIELD', /\b(midfield(?:ers?)?)\b/, 'the midfielders', ['DM', 'CM', 'AM']],
  ['DEFENCE', /\b(defenders?|full ?backs?|centre backs?)\b/, 'the defenders', ['CB', 'FB']],
];
const JOBS = [
  ['PRESS_HARD', /\b(press|pressing|chase)\b/, 'press hard'],
  ['TAKE_RISKS', /\b(risks?|shoot|attack|dribble)\b/, 'take risks'],
  ['KEEP_SIMPLE', /\b(simple|safe|short pass(?:es)?|stay in position)\b/, 'keep it simple'],
];
const OFF = /\b(sub|swap|change|take off|replace|bring on|rest)\b/;
const clean = (name) => name.toLowerCase().replace(/[’‘`]/g, "'").replace(/\s+/g, ' ').trim();
const COMMON = /^(press|attack|defend|change|play|swap|slow|win|draw|long|after|last|half|red|bin|binti|the|and)$/;
// Full names, and every part of a name only one player has
function nameBook(players) {
  const book = new Map(), parts = new Map();
  for (const p of players) {
    const name = clean(p.name);
    book.set(name, p);
    for (const part of new Set(name.split(' '))) if (part.length >= 3 && !COMMON.test(part)) parts.set(part, parts.has(part) ? null : p);
  }
  for (const [part, p] of parts) if (p && !book.has(part)) book.set(part, p);
  return [...book].sort((a, b) => b[0].length - a[0].length);
}
function namesIn(text, book) {
  const found = [];
  let rest = ` ${text} `;
  for (const [name, p] of book) {
    const at = rest.search(new RegExp(`(?<![\\p{L}'])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}])`, 'u'));
    if (at < 0) continue;
    if (!found.some((f) => f.p.id === p.id)) found.push({ at, p });
    rest = rest.slice(0, at) + '#'.repeat(name.length) + rest.slice(at + name.length);
  }
  return { men: found.sort((a, b) => a.at - b.at).map((f) => f.p), rest };
}

// What to do then: each part between commas and "and" is one job
function readThen(text, book) {
  const then = [], said = [], unread = [];
  for (const part of text.split(/,|\b(?:and|then)\b/).map((x) => x.trim()).filter(Boolean)) {
    const r = readJob(part, book);
    if (r.unknownShape) return r;
    if (!r.then.length) unread.push(part);
    r.then.forEach((c, i) => {
      if (then.some((x) => x.type === c.type && (c.type !== 'TWEAK' || x.value === c.value) && !['PLAYER_ORDER', 'SUB_PLAYER'].includes(c.type))) return;
      then.push(c); said.push(r.said[i]);
    });
  }
  return { then, said, unread };
}
function readJob(full, book) {
  const then = [], said = [];
  const { men, rest: text } = namesIn(full, book);
  if (men.length && OFF.test(text)) {
    const [first, second] = men, comesIn = /\b(bring on)\b/.test(text);
    if (comesIn && !second) return { then, said }; // for whom?
    const out = comesIn ? second : first, on = comesIn ? first : second;
    return { then: [{ type: 'SUB_PLAYER', out: out.id, ...(on && { in: on.id }) }], said: [on ? `bring on ${on.name} for ${out.name}` : `take off ${out.name}`] };
  }
  const group = !/\b(swap)\b/.test(text) && GROUPS.find(([, words]) => words.test(text));
  if (men.length || group) {
    const job = JOBS.find(([, words]) => words.test(text));
    if (!job) return { then, said };
    return { then: [{ type: 'PLAYER_ORDER', value: job[0], ...(men.length ? { players: men.slice(0, 3).map((p) => p.id) } : { places: group[3] }) }], said: [`${men.length ? men.slice(0, 3).map((p) => p.name).join(' and ') : group[2]} ${men.length === 1 ? job[2].replace(/^\w+/, (w) => (w === 'press' ? 'presses' : `${w}s`)) : job[2]}`] };
  }
  const add = (command, words) => { then.push(command); said.push(words); };
  for (const shape of shapesIn(text).slice(0, 1)) {
    if (!shapes.has(shape)) return { unknownShape: shape };
    add({ type: 'FORMATION', value: shapes.get(shape) }, `play ${shape}`);
  }
  if (/\b(tired|exhausted)\b/.test(text) && /\b(sub|subs|substitute|replace|change|rest)\b/.test(text)) add({ type: 'SUB_TIRED' }, 'replace the most tired player');
  if (/\b(defend|defensive|defence|protect)\b/.test(text)) add({ type: 'STRATEGY', value: 'DEFENSIVE' }, 'defend');
  else if (/\b(attack|attacking|push forward)\b/.test(text) || VERY.test(text)) add({ type: 'STRATEGY', value: VERY.test(text) ? 'OVERLOAD' : 'ATTACKING' }, VERY.test(text) ? 'attack with everyone' : 'attack');
  else if (/\b(balanced?|normal)\b/.test(text)) add({ type: 'STRATEGY', value: 'BALANCED' }, 'play balanced');
  for (const [value, words, name] of TWEAKS) if (words.test(text)) add({ type: 'TWEAK', value }, name);
  for (const [value, words, name] of SHOUTS) if (words.test(text)) add({ type: 'SHOUT', value }, name);
  return { then, said };
}

// "Don't attack" must never be read as "attack"
const NOT = /\b(don'?t|do not|never|stop|avoid|without)\b/;
// The game is in English only. Without this, "kalau kalah, press" would be read as "press" from kick-off
const NOT_ENGLISH = /\b(kalau|kalu|klu|jika|jikalau|apabila|bila|sekiranya|andai|lepas|selepas|dari|waktu|kalah|ketinggalan|menang|mendahului|seri|minit|gol|lawan|musuh|jangan|jgn|usah|tanpa|berhenti|elakkan|tukar|ganti|gantikan|keluarkan|masukkan|rehatkan|guna|pakai|serang|menyerang|bertahan|tekan|kunci|penat|letih|pemain|sayap|bek|penyerang|gelandang|tengah|dan|serta|tenang|puji|semangat|perlahan|sempit|seimbang|kita|bagi|beri|suruh)\b/;
const IF = /\b(if|when|once)\b/;
const sentence = (said) => { const s = said.join(' and '); return /^(from|in) /.test(s) ? s[0].toUpperCase() + s.slice(1) : `When ${s}`.replace(' and from minute', ' from minute').replace(' and in the', ' in the').replace(' and from half', ' from half'); };
// { rules: [{ when, then, text }], unread: [{ text, why }] }
function readOrders(input, players = []) {
  const book = nameBook(players);
  const rules = [], unread = [];
  const sentences = String(input ?? '').replace(/[’‘`]/g, "'").replace(/[–—]/g, '-').split(/[\n;.!?]+/).map((s) => s.trim()).filter(Boolean);
  for (const original of sentences) {
    const text = original.toLowerCase().replace(/\s+/g, ' ');
    if (NOT_ENGLISH.test(namesIn(text, book).rest)) { unread.push({ text: original, why: 'ENGLISH_ONLY' }); continue; }
    const mark = IF.exec(text), after = !mark && /^(?:after|from|at)\b/.exec(text);
    let condition = '', action = text;
    if (mark && mark.index > 3) { action = text.slice(0, mark.index); condition = text.slice(mark.index + mark[0].length); } // "attack if losing"
    else if (mark || after) {
      const rest = mark ? text.slice(mark[0].length) : text;
      // The action starts after the comma, after "then", or at the first word that tells the team to do something
      const cut = /,\s*(?:then)?|\bthen\b/.exec(rest) ?? /\s(?=(?:press|change|use|play|switch|attack|defend|go)\b)/.exec(rest.replace(/\b(?:they|opponent)\s+(?:play|use)\b/g, (m) => m.replace(/\s\w+$/, (w) => ' '.padEnd(w.length, '#'))));
      if (!cut) { unread.push({ text: original, why: 'NO_ACTION' }); continue; }
      condition = rest.slice(0, cut.index); action = rest.slice(cut.index + cut[0].length);
    }
    const c = readWhen(condition), a = readThen(action, book), shape = c.unknownShape ?? a.unknownShape;
    if (NOT.test(text)) unread.push({ text: original, why: 'NEGATIVE' });
    else if (shape) unread.push({ text: original, why: 'UNKNOWN_SHAPE', shape });
    else if ((mark || after) && !Object.keys(c.when).length) unread.push({ text: original, why: 'NO_CONDITION' });
    else if (!a.then.length) unread.push({ text: original, why: 'NO_ACTION' });
    else if (rules.length >= MAX_RULES) unread.push({ text: original, why: 'TOO_MANY' });
    else {
      for (const part of a.unread) unread.push({ text: part, why: 'NO_ACTION' });
      rules.push({ when: c.when, then: a.then, text: `${c.said.length ? sentence(c.said) : 'From kick-off'}: ${a.said.join(', ')}` });
    }
  }
  return { rules, unread };
}

module.exports = { readOrders, MAX_RULES };
