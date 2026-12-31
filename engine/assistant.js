'use strict';
// Follows the manager's written rules during a match. It only sends the same commands a manager could send
// himself, so a match it helped in replays from its log like any other.
const { config } = require('../shared/rules');
const { familiarity } = require('../shared/tactics');
const { createMatch } = require('./match');

const HZ = config.match.tickHz, ASK_EVERY = HZ, AGAIN = 60 * HZ;

const holds = (w, s) => (w.behind === undefined || s.lead <= -w.behind) && (w.ahead === undefined || s.lead >= w.ahead) && (!w.level || s.lead === 0)
  && (w.minute === undefined || s.minute >= w.minute) && (!w.ourRed || s.ourReds > 0) && (!w.theirRed || s.theirReds > 0) && (!w.theirShape || s.theirShape === w.theirShape)
  && (!w.losingBall || s.ball < 40) && (!w.overrun || !!s.overrun);

// The man with the least energy goes off for the substitute who fits his place best
function tiredSwap(s) {
  if (s.subsLeft < 1) return null;
  const tired = s.pitch.filter((p) => p.position !== 'GK').sort((a, b) => a.energy - b.energy || String(a.id).localeCompare(String(b.id)))[0];
  if (!tired || tired.energy > config.assistant.tiredBelow) return null;
  const fit = (p) => p.ovr * (1 - familiarity(p.position, tired.place).penaltyPercent / 100);
  const fresh = s.bench.filter((p) => p.position !== 'GK').sort((a, b) => fit(b) - fit(a) || String(a.id).localeCompare(String(b.id)))[0];
  return fresh ? { type: 'SUB', out: tired.id, in: fresh.id } : null;
}

// A man taken off by name, for the one he named or else the best fit
function namedSwap(s, { out, in: on }) {
  const off = s.pitch.find((p) => p.id === out);
  if (!off || s.subsLeft < 1) return null;
  const fit = (p) => p.ovr * (1 - familiarity(p.position, off.place).penaltyPercent / 100), same = s.bench.filter((p) => (p.position === 'GK') === (off.position === 'GK'));
  const next = on ? same.find((p) => p.id === on) : [...same].sort((a, b) => fit(b) - fit(a) || String(a.id).localeCompare(String(b.id)))[0];
  return next ? { type: 'SUB', out: off.id, in: next.id } : null;
}
// Single orders last a short spell, so they are given again while the rule holds; never more than the match allows
function jobsFor(s, action, given) {
  const free = config.match.playerOrders.maxActive - s.pitch.filter((p) => p.ordered || given.has(p.id)).length;
  return s.pitch.filter((p) => p.position !== 'GK' && !p.ordered && !given.has(p.id) && (action.players ? action.players.includes(p.id) : action.places.includes(p.place)))
    .slice(0, Math.max(0, free)).map((p) => { given.add(p.id); return { type: 'PLAYER_ORDER', player: p.id, value: action.value, by: 'AI' }; });
}

function createAssistant(rules, side) {
  const memory = rules.map(() => ({ on: false, at: -Infinity }));
  return (engine, tick) => {
    if (tick % ASK_EVERY) return [];
    const s = engine.situation(side), commands = [], given = new Set(), swapped = new Set();
    if (s.phase === 'PENALTIES' || s.phase === 'FULL_TIME' || s.phase === 'VAR_CHECK') return [];
    rules.forEach((rule, i) => {
      const m = memory[i], now = holds(rule.when, s);
      const started = now && !m.on;
      m.on = now;
      // Resting tired men goes on for as long as the rule holds; everything else is said once when it starts to
      for (const action of rule.then) {
        if (action.type === 'PLAYER_ORDER') { if (now) commands.push(...jobsFor(s, action, given)); }
        else if (action.type === 'SUB_PLAYER') {
          const swap = started ? namedSwap({ ...s, subsLeft: s.subsLeft - swapped.size, bench: s.bench.filter((p) => !swapped.has(p.id)) }, action) : null;
          if (swap) { commands.push({ ...swap, by: 'AI' }); swapped.add(swap.in); }
        } else if (action.type === 'SUB_TIRED') {
          if (!now || tick - m.at < AGAIN / 3) continue;
          const swap = swapped.size ? null : tiredSwap(s);
          if (swap) { commands.push({ ...swap, by: 'AI' }); swapped.add(swap.in); m.at = tick; }
        } else if (action.type === 'GUARD_FLANK') { // the full-back on the side they keep coming down stays at home
          const back = started && s.pitch.find((p) => p.place === 'FB' && p.wing === s.overrun && !p.jobs.includes('HOLD_POSITION'));
          if (back) commands.push({ type: 'JOB', player: back.id, value: 'HOLD_POSITION', by: 'AI' });
        } else if (started && !(action.type === 'STRATEGY' && s.strategy === action.value) && !(action.type === 'FORMATION' && s.shape === action.value)) commands.push({ ...action, by: 'AI' });
      }
    });
    // Nobody gets a job in the moment he goes off, and nobody goes off twice
    const off = new Map(commands.filter((c) => c.type === 'SUB').reverse().map((c) => [c.out, c]));
    return commands.filter((c) => (c.type === 'SUB' ? off.get(c.out) === c : c.type !== 'PLAYER_ORDER' || !off.has(c.player)));
  };
}
const assistantsOf = (setup) => ['home', 'away'].filter((side) => setup[side].orders?.length).map((side) => ({ side, ask: createAssistant(setup[side].orders, side) }));

// The whole match at once, with the assistants at work
function runMatch(setup) {
  const engine = createMatch(setup), helpers = assistantsOf(setup);
  let tick = 0;
  while (engine.step()) { tick += 1; for (const h of helpers) for (const c of h.ask(engine, tick)) engine.submit(h.side, c); }
  return engine.result();
}

module.exports = { createAssistant, assistantsOf, runMatch };
