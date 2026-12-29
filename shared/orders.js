'use strict';
// Reads what a manager writes, in Malay or English, and turns it into rules the assistant can follow:
// "Kalau kalah lepas minit 70, tukar 4-2-4 dan serang habis-habisan". Nothing is guessed: a sentence it
// cannot read is given back, so the manager can say it another way.
const { readyShapes } = require('./tactics');

const MAX_RULES = 8;
const shapes = new Map(readyShapes().map((s) => [s.name, s.id]));
const SHAPE = /\b\d(?:\s?-\s?\d){2,3}\b/g;
const shapesIn = (text) => (text.match(SHAPE) ?? []).map((s) => s.replace(/\s/g, ''));
const THEM = /\b(lawan|musuh|pihak sana|opponent'?s?|opposition|enemy|they|their|them|dia ?orang|diorang)\b/;

// What must be true
function readWhen(text) {
  const when = {}, said = [];
  const them = THEM.test(text);
  const goals = Number(/\b(\d) (?:gol|goals?)\b/.exec(text)?.[1] ?? /\bby (\d)\b/.exec(text)?.[1] ?? 1);
  if (/\b(kalah|ketinggalan|losing|lose|behind|trailing)\b/.test(text)) { when.behind = goals; said.push(goals > 1 ? `losing by ${goals} or more` : 'losing'); }
  else if (/\b(menang|mendahului|leading|winning|win|ahead)\b/.test(text)) { when.ahead = goals; said.push(goals > 1 ? `leading by ${goals} or more` : 'leading'); }
  else if (/\b(seri|draw|drawing|level|tied)\b/.test(text)) { when.level = true; said.push('level'); }
  const last = /\b(\d{1,2}) (?:minit|minutes?|min) (?:terakhir|akhir|left)\b/.exec(text) ?? /\blast (\d{1,2}) (?:minutes?|min)\b/.exec(text);
  const minute = last ? 90 - Number(last[1]) : Number((/\b(?:minit|minute|min)\s*(?:ke-?\s?)?(\d{1,3})\b/.exec(text) ?? /\b(\d{1,3})\s*(?:minit|minutes?|min|')/.exec(text) ?? /\b(?:lepas|selepas|after)\s+(\d{2})\b/.exec(text))?.[1] ?? NaN);
  if (/\b(separuh masa kedua|babak kedua|second half)\b/.test(text)) { when.minute = 46; said.push('in the second half'); }
  else if (/\b(half ?time|separuh masa|waktu rehat|masa rehat)\b/.test(text)) { when.minute = 45; said.push('from half time'); }
  else if (minute >= 1 && minute <= 119) { when.minute = minute; said.push(`from minute ${minute}`); }
  if (/\b(kad merah|red card|sent off|buang padang)\b/.test(text)) { when[them ? 'theirRed' : 'ourRed'] = true; said.push(them ? 'they have a man sent off' : 'you have a man sent off'); }
  const [shape] = shapesIn(text);
  if (shape) {
    if (!shapes.has(shape)) return { unknownShape: shape };
    when.theirShape = shapes.get(shape); said.push(`they play ${shape}`);
  }
  return { when, said };
}

const VERY = /\b(habis-habisan|habis habisan|all[- ]out|semua naik|sangat|gila-gila|overload)\b/;
const TWEAKS = [
  ['SHUT_UP_SHOP', /\b(kunci|parkir? bas|park the bus|shut up shop|bertahan habis)\b/, 'lock the defence'],
  ['PRESS_AGGRESSIVELY', /\b(press|pressing|tekan lawan|tekan|kejar bola)\b/, 'press hard'],
  ['BREATHER', /\b(perlahan(?:kan)?|slow(?: down)?|jimat tenaga|save energy|breather)\b/, 'slow the game down'],
  ['GO_NARROWER', /\b(sempit(?:kan)?|narrow(?:er)?|main tengah)\b/, 'play narrower'],
  ['SWAP_WINGS', /\b(tukar winger|swap (?:the )?wing(?:er)?s?|tukar sayap)\b/, 'swap the wingers'],
  ['PLAY_OUT_FROM_BACK', /\b(main dari belakang|from the back|bina dari belakang)\b/, 'play out from the back'],
];
const SHOUTS = [
  ['ENCOURAGE', /\b(beri semangat|bagi semangat|semangat(?:kan)?|encourage)\b/, 'encourage the team'], ['PRAISE', /\b(puji|praise)\b/, 'praise the team'],
  ['CALM_DOWN', /\b(tenang(?:kan)?|bertenang|calm(?: down)?)\b/, 'calm the team down'], ['DEMAND_MORE', /\b(marah(?:kan)?|demand more|tegas)\b/, 'demand more'],
];

// Who should do it: a line of the team, or one man by name
const GROUPS = [
  ['ATTACK', /\b(strikers?|penyerang|forwards?|centre forward)\b/, 'the strikers', ['ST']],
  ['WINGS', /\b(wingers?|sayap|pemain sayap)\b/, 'the wingers', ['W']],
  ['MIDFIELD', /\b(midfield(?:ers?)?|pemain tengah|gelandang)\b/, 'the midfielders', ['DM', 'CM', 'AM']],
  ['DEFENCE', /\b(defenders?|full ?backs?|centre backs?|bek|pemain pertahanan)\b/, 'the defenders', ['CB', 'FB']],
];
const JOBS = [
  ['PRESS_HARD', /\b(press|pressing|tekan|kejar)\b/, 'press hard'],
  ['TAKE_RISKS', /\b(risiko|risks?|rembat|tembak|shoot|berani|naik|serang|attack|dribble|gelecek)\b/, 'take risks'],
  ['KEEP_SIMPLE', /\b(mudah|simple|selamat|safe|hantar pendek|short pass(?:es)?|jaga posisi)\b/, 'keep it simple'],
];
const OFF = /\b(tukar|ganti|gantikan|keluarkan|rehatkan|sub|take off|replace|masukkan|bring on|rest)\b/;
const clean = (name) => name.toLowerCase().replace(/[’‘`]/g, "'").replace(/\s+/g, ' ').trim();
const COMMON = /^(kunci|press|attack|defend|change|play|swap|slow|main|guna|win|draw|long|after|last|half|red|bin|binti|the|and|dan)$/;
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
  for (const part of text.split(/,|\b(?:dan|and|serta|then|lepas tu)\b/).map((x) => x.trim()).filter(Boolean)) {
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
    const [first, second] = men, comesIn = /\b(masukkan|bring on)\b/.test(text);
    if (comesIn && !second) return { then, said }; // for whom?
    const out = comesIn ? second : first, on = comesIn ? first : second;
    return { then: [{ type: 'SUB_PLAYER', out: out.id, ...(on && { in: on.id }) }], said: [on ? `bring on ${on.name} for ${out.name}` : `take off ${out.name}`] };
  }
  const group = !/\b(tukar|swap)\b/.test(text) && GROUPS.find(([, words]) => words.test(text));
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
  if (/\b(penat|letih|tired|exhausted)\b/.test(text) && /\b(tukar|ganti|keluarkan|sub|subs|substitute|replace|change|rehatkan)\b/.test(text)) add({ type: 'SUB_TIRED' }, 'replace the most tired player');
  if (/\b(bertahan|defend|defensive|defence|jaga gawang|jaga kelebihan|protect)\b/.test(text)) add({ type: 'STRATEGY', value: 'DEFENSIVE' }, 'defend');
  else if (/\b(serang|menyerang|attack|attacking|cari gol|push forward)\b/.test(text) || VERY.test(text)) add({ type: 'STRATEGY', value: VERY.test(text) ? 'OVERLOAD' : 'ATTACKING' }, VERY.test(text) ? 'attack with everyone' : 'attack');
  else if (/\b(seimbang|balanced?|main biasa|normal)\b/.test(text)) add({ type: 'STRATEGY', value: 'BALANCED' }, 'play balanced');
  for (const [value, words, name] of TWEAKS) if (words.test(text)) add({ type: 'TWEAK', value }, name);
  for (const [value, words, name] of SHOUTS) if (words.test(text)) add({ type: 'SHOUT', value }, name);
  return { then, said };
}

// "Jangan serang" must never be read as "serang"
const NOT = /\b(jangan|jgn|tak payah|tak perlu|usah|don'?t|do not|never|stop|berhenti|avoid|elakkan|without|tanpa)\b/;
const IF = /\b(kalau|kalu|klu|jika|jikalau|apabila|bila|sekiranya|andai(?: ?kata)?|if|when|once)\b/;
const sentence = (said) => { const s = said.join(' and '); return /^(from|in) /.test(s) ? s[0].toUpperCase() + s.slice(1) : `When ${s}`.replace(' and from minute', ' from minute').replace(' and in the', ' in the').replace(' and from half', ' from half'); };
// { rules: [{ when, then, text }], unread: [{ text, why }] }
function readOrders(input, players = []) {
  const book = nameBook(players);
  const rules = [], unread = [];
  const sentences = String(input ?? '').replace(/[’‘`]/g, "'").replace(/[–—]/g, '-').split(/[\n;.!?]+/).map((s) => s.trim()).filter(Boolean);
  for (const original of sentences) {
    const text = original.toLowerCase().replace(/\s+/g, ' ');
    const mark = IF.exec(text), after = !mark && /^(?:lepas|selepas|after|dari|from|masa|waktu|at)\b/.exec(text);
    let condition = '', action = text;
    if (mark && mark.index > 3) { action = text.slice(0, mark.index); condition = text.slice(mark.index + mark[0].length); } // "serang kalau kalah"
    else if (mark || after) {
      const rest = mark ? text.slice(mark[0].length) : text;
      // The action starts after the comma, after "then", or at the first word that tells the team to do something
      const cut = /,\s*(?:maka|terus|lepas tu|then)?|\b(?:maka|then|terus|lepas tu)\b/.exec(rest) ?? /\s(?=(?:tukar|guna|pakai|main|serang|bertahan|press|tekan|kunci|change|use|play|switch|attack|defend|go)\b(?!.*\b(?:lawan|musuh)\b.*,))/.exec(rest.replace(/\b(?:lawan|musuh|they|opponent)\s+(?:guna|pakai|main|play|use)\b/g, (m) => m.replace(/\s\w+$/, (w) => ' '.padEnd(w.length, '#'))));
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
