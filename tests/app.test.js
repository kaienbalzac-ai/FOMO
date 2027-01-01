'use strict';
// The app's pure logic, and the static serving used by the web preview.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { serveWeb } = require('../server/static');

const load = (file) => import(path.join(__dirname, '../app/src', file));

test('app: formatting', async () => {
  const f = await load('format.js');
  assert.deepStrictEqual([f.num(1025000), f.num('500'), f.short(1500000), f.short(600000)], ['1,025,000', '500', '1.5M', '600k']);
  assert.deepStrictEqual([f.countdown(-5), f.countdown(3723000), f.countdown(90061000)], ['00:00:00', '01:02:03', '1d 01:01:01']);
  assert.match(f.when('2027-01-10T12:00:00Z', new Date('2027-01-04T12:00:00Z')), /^10 Jan \d\d:\d\d$/);
  assert.deepStrictEqual([f.localKickoff(1, '25:00'), f.localKickoff(1, '8pm')], [null, null]);
  const next = new Date(f.localKickoff(1, '20:30', new Date(2027, 0, 31, 9)));
  assert.deepStrictEqual([next.getMonth(), next.getDate(), next.getHours(), next.getMinutes()], [1, 1, 20, 30]);
  assert.strictEqual(f.rewardText({ cr: 200000, freezes: 1 }), '200,000 CR + 1 freeze');
});

test('every squad, recruitment and friendly error has a clear app message', async () => {
  const f = await load('format.js');
  const files = ['../server/src/squad.js', '../server/src/recruitment.js', '../server/src/friendlies.js', '../server/src/preparation.js', '../server/src/loans.js', '../server/src/understanding.js'];
  const codes = new Set();
  for (const file of files) {
    const source = fs.readFileSync(path.join(__dirname, file), 'utf8');
    for (const [, code] of source.matchAll(/new HttpError\(\s*\d+\s*,\s*'([A-Z][A-Z0-9_]*)'/g)) codes.add(code);
  }
  assert.ok(codes.size > 0);
  for (const code of codes) {
    const message = f.errorText(code);
    assert.ok(message && message !== code && message !== 'Something went wrong. Try again.', code);
  }
});

// A missing import builds without a warning and then blanks the screen when it is opened
test('app: every component a screen draws is imported or defined there', () => {
  const src = path.join(__dirname, '../app/src');
  const files = ['App.js', 'ui.js', ...fs.readdirSync(path.join(src, 'screens')).map((f) => `screens/${f}`)];
  for (const file of files) {
    const source = fs.readFileSync(path.join(src, file), 'utf8');
    for (const [, name] of source.matchAll(/<([A-Z]\w*)[\s/>]/g)) {
      const known = new RegExp(`import[^;]*\\b${name}\\b[^;]*from|(function|const) ${name}\\b|\\[[^\\]=]*\\b${name}\\] =|: ${name}\\b`).test(source);
      assert.ok(known, `${file} draws <${name}> but never imports it`);
    }
  }
});

test('app: talent skills cover every node once, in order, and say what is missing', async () => {
  const { skillBranches, skillState } = await load('talentTree.js');
  const tree = require('../config/balance.json').talents;
  const branches = skillBranches(tree);
  const nodes = branches.flatMap((b) => b.skills.flatMap((x) => x.levels.map((l) => l.node)));
  assert.deepStrictEqual([...nodes].sort((a, b) => a - b), Array.from({ length: tree.count }, (_, i) => i + 1));
  const [first] = branches;
  const watchlist = first.skills.find((x) => x.id === 'WATCHLIST_SLOT');
  assert.strictEqual(skillState(first, watchlist, new Set(), 5).blocked, 'Upgrade Squad Slots to level 1 first');
  assert.deepStrictEqual([skillState(first, watchlist, new Set([1]), 5).canUpgrade, skillState(first, watchlist, new Set([1]), 0).canUpgrade], [true, false]);
  const { EXTRA } = await load('talentTree.js');
  const rules = require('../config/balance.json');
  assert.deepStrictEqual(Object.keys(EXTRA).map(Number), [...rules.preparation.hintTalentNodes, rules.contracts.fairValue.talentNode]);
  assert.ok(rules.preparation.hintTalentNodes.every((n) => watchlist.levels.some((l) => l.node === n)));
  assert.match(first.skills.find((x) => x.id === 'SCOUT_TIME').levels.at(-1).text, /^-35% scouting time$/);
});

test('app: replacements are ranked by fit; players move between fixed places, swap, and the goalkeeper stays', async () => {
  const { rankReplacements, movePlayer, toGrid, placeOf, nearestCell } = await load('lineupHelp.js');
  const p = (id, position, ovr) => ({ id, name: id, position, ovr, energy: 90, morale: 50 });
  const ranked = rankReplacements([p('st', 'ST', 70), p('gk', 'GK', 99), p('fb', 'FB', 68), p('cb', 'CB', 64)], 'CB');
  assert.deepStrictEqual(ranked.map((r) => [r.player.id, r.tag, r.rating]), [['cb', 'NATURAL', 64], ['fb', 'ACCOMPLISHED', 61], ['st', 'UNFAMILIAR', 53]]);
  assert.deepStrictEqual(rankReplacements([p('gk', 'GK', 50), p('cb', 'CB', 90)], 'GK').map((r) => r.player.id), ['gk']);


  // Older 4-3-3 tactics land in matching cells, then players move between cells
  const { formation } = require('../shared/tactics');
  const preset = formation('4-3-3').slots.map(([slotId, , x, y]) => ({ slotId, playerId: slotId, x, y }));
  const phase = toGrid({ formationId: '4-3-3', slots: preset });
  assert.strictEqual(phase.formationId, 'GRID:DL,DCL,DCR,DR,DMC,MCL,MCR,AML,AMR,STC');
  assert.strictEqual(toGrid(phase), phase);
  const who = (next, cell) => next.slots.find((x) => x.slotId === cell)?.playerId;
  const pushed = movePlayer(phase, 'DL', 'ML');
  assert.deepStrictEqual([who(pushed, 'ML'), who(pushed, 'DL'), placeOf('ML').position, pushed.slots.length], ['LB', undefined, 'W', 11]);
  const swapped = movePlayer(phase, 'AML', 'STC');
  assert.deepStrictEqual([who(swapped, 'AML'), who(swapped, 'STC'), swapped.formationId], ['ST', 'LW', phase.formationId]);
  assert.strictEqual(movePlayer(phase, 'GK', 'MC'), null);
  assert.strictEqual(movePlayer(phase, 'STC', 'GK'), null);
  const three = movePlayer(movePlayer(phase, 'DL', 'ML'), 'DR', 'MR');
  assert.strictEqual(movePlayer(three, 'DCL', 'DMCL'), null, 'two defenders stay back');
  assert.strictEqual(nearestCell(12, 80).id, 'DL');
  const { CELLS, MIDFIELD } = await load('lineupHelp.js');
  for (const [name, top] of MIDFIELD) assert.strictEqual(CELLS.filter((c) => c.name === name && c.top === top).length, 3, `${name} has its own row`);
  assert.deepStrictEqual(MIDFIELD.map(([name]) => name), ['AMF', 'CMF', 'DMF']);
  for (const c of CELLS) assert.strictEqual(nearestCell(c.left, c.top), c);
  const { clock, priceIdeas, readPrice } = await load('auction.js');
  assert.deepStrictEqual([clock(60000), clock(59001), clock(-5), clock(3600000 * 5 + 60000)], ['1:00', '1:00', '0:00', '5h 01m']);
  assert.deepStrictEqual([readPrice('1,250 CR'), readPrice(''), priceIdeas(59000)[0][0]], [1250, 0, 35400]);
});

test('app: pictures over the pitch wait for each other and for the VAR, and players stand as the match says', async () => {
  const { pictureNow, silentCheck, poses, wordNow } = await load('matchArt.js');
  const { varNow, varResult } = await load('liveState.js');
  const e = (seq, type, tick, detail = {}, playerId = 'a', side = 'home') => ({ seq, type, tick, detail, playerId, side });
  const players = [{ id: 'a', side: 'home', x: 1, y: 1 }, { id: 'b', side: 'away', x: 1, y: 1 }], lineups = { home: [{ id: 'a', name: 'A One' }, { id: 'c', name: 'C Three' }], away: [{ id: 'b', name: 'B Two' }] };
  const at = (tick, events, phase = 'FIRST_HALF', moment = null) => ({ phase, events, lineups, frame: { tick, players, moment } });
  // One foul gives a card and a penalty: first the whistle, then the card, then the penalty
  const foul = [e(0, 'FOUL', 100, { victimId: 'b' }), e(1, 'YELLOW_CARD', 100), e(2, 'PENALTY_AWARDED', 100, {}, 'b', 'away')];
  assert.deepStrictEqual([101, 135, 187, 229, 231].map((t) => pictureNow(at(t, foul))?.type ?? null), ['FOUL', 'YELLOW_CARD', 'PENALTY_AWARDED', 'PENALTY_AWARDED', null]);
  assert.deepStrictEqual([silentCheck(at(120, foul)), silentCheck(at(150, foul))], [null, 'Penalty']);
  assert.deepStrictEqual([...poses(at(105, foul).frame, foul)], [['b', 'DOWN'], ['a', 'SLIDE']]);
  // A goal that is checked: no picture during the check, the result after it, and no party for a goal that is taken away
  const goal = [e(0, 'GOAL', 100), e(1, 'VAR_CHECK', 100, { kind: 'goal', way: 'FACT', ticks: 110 }), e(2, 'VAR_DECISION', 100, { kind: 'goal', overturned: true, reason: 'OFFSIDE', metres: 0.3, playerId: 'a', way: 'FACT' }), e(3, 'GOAL_DISALLOWED', 100)];
  const checking = at(100, goal.slice(0, 2), 'VAR_CHECK');
  assert.deepStrictEqual([pictureNow(checking), varNow(checking).way, varNow(checking).goal, varNow(checking).ms], [null, 'FACT', true, 5500]);
  assert.strictEqual(varResult(at(212, goal)).title, 'NO GOAL');
  assert.strictEqual(varResult(at(280, goal)), null);
  assert.deepStrictEqual([pictureNow(at(212, goal)), poses(at(212, goal).frame, goal).get('a'), silentCheck(at(290, goal))], [null, 'HEAD', null]);
  // The VAR can also give a penalty, and find the right man
  const given = [e(0, 'VAR_CHECK', 50, { kind: 'penalty', way: 'MONITOR', ticks: 90 }), e(1, 'VAR_DECISION', 50, { kind: 'penalty', overturned: true, given: true, reason: 'FOUL_MISSED', way: 'MONITOR' }), e(2, 'PENALTY_AWARDED', 50)];
  assert.strictEqual(varResult(at(145, given)).title, 'PENALTY');
  assert.strictEqual(pictureNow(at(210, given)).type, 'PENALTY_AWARDED');
  const identity = [e(0, 'VAR_CHECK', 50, { kind: 'identity', way: 'FACT', ticks: 90 }), e(1, 'VAR_DECISION', 50, { kind: 'identity', overturned: true, reason: 'WRONG_PLAYER', playerId: 'a', wrongId: 'c', way: 'FACT' })];
  assert.match(varResult(at(145, identity)).text, /^It was A One, not C Three\./);
  // Words: one at a time, with quiet between them
  const word = wordNow(at(105, [], 'FIRST_HALF', { type: 'TACKLE', tick: 100, playerId: 'a', slide: true }).frame, null);
  assert.strictEqual(word.text, 'SLIDE TACKLE');
  assert.strictEqual(wordNow({ tick: 125, moment: { type: 'LONG', tick: 124, playerId: 'b' } }, word), null);
  assert.strictEqual(wordNow({ tick: 125, moment: { type: 'SAVE', tick: 124, playerId: 'b' } }, word).text, 'SAVE');
});

test('app: tactic advice covers every style and shape and recommends three of each', async () => {
  const advice = await load('tacticAdvice.js');
  const { generateSquad } = require('../shared/starter');
  const { definitions, normalizeInstructions } = require('../shared/tactics');
  const squad = generateSquad().map((p, i) => ({ ...p, id: `p${i}`, available: true, energy: 100, morale: 50 }));
  for (const style of definitions.styles) {
    const { score, reasons } = advice.styleAdvice(style, squad);
    assert.ok(Number.isFinite(score) && reasons.length === 3 && reasons.every((r) => r.text), style.id);
    assert.ok(style.description && ['PROACTIVE', 'BALANCED', 'REACTIVE'].includes(style.approach));
    const { inPossession: ip, outOfPossession: oop } = normalizeInstructions(style.instructions); // throws if a preset is misspelt
    assert.ok(advice.attackSummary(ip).text && advice.defenceSummary(oop).text);
  }
  const shapes = advice.shapes();
  assert.ok(shapes.every((x) => [3, 4, 5].includes(x.back)) && new Set(shapes.map((x) => x.name)).size === shapes.length);
  const scored = shapes.map((x) => ({ id: x.id, ...advice.shapeAdvice(x.id, 'LOW_BLOCK', squad) }));
  assert.ok(scored.every((x) => x.reasons.length >= 1 && x.score > 30));
  assert.strictEqual(advice.recommended(scored).size, 3);
  const noStrikers = squad.map((p) => ({ ...p, available: p.position !== 'ST' }));
  assert.ok(advice.shapeAdvice(shapes.find((x) => x.name === '4-4-2').id, 'ROUTE_ONE', noStrikers).reasons.some((r) => !r.good && /attack$/.test(r.text)));
});

test('squad release uses a web-compatible confirmation and explicitly posts', () => {
  const source = fs.readFileSync(path.join(__dirname, '../app/src/screens/Squad.js'), 'utf8');
  assert.match(source, /<Modal\b/);
  assert.doesNotMatch(source, /Alert\.alert/);
  assert.match(source, /api\(`\/squad\/players\/\$\{confirmReleasePlayer\.id\}\/release`,\s*\{\s*method:\s*'POST'\s*\}\)/);
});

test('Recruitment exposes cancellation for pending agreements', () => {
  const source = fs.readFileSync(path.join(__dirname, '../app/src/screens/Recruitment.js'), 'utf8');
  assert.match(source, /\/recruitment\/agreements\/\$\{id\}\/cancel/);
  assert.match(source, /CANCEL AGREEMENT/);
});

test('app: live state tracks substitutions, red cards, strategy and cooldown', async () => {
  const s = await load('liveState.js');
  const player = (id, starter) => ({ id, name: id, position: 'CM', starter });
  const join = {
    type: 'JOINED', yourSide: 'home', clubs: { home: 'A', away: 'B' }, score: { home: 0, away: 0 }, frame: { tick: 200 }, events: [],
    lineups: { home: [player('a', true), player('b', true), player('c', false)], away: [player('z', true)] },
  };
  let state = s.liveReducer(s.initialLive, join);
  const send = (seq, type, extra) => { state = s.liveReducer(state, { type: 'EVENT', event: { seq, type, side: 'home', tick: 100, minute: 3, ...extra } }); };
  send(1, 'SUBSTITUTION', { playerId: 'c', detail: { out: 'a' } });
  send(1, 'SUBSTITUTION', { playerId: 'c', detail: { out: 'a' } }); // the same event twice counts once
  send(2, 'RED_CARD', { playerId: 'b' });
  send(3, 'STRATEGY', { detail: { value: 'ATTACKING' } });
  send(4, 'MENTALITY', { detail: { value: 'VERY_ATTACKING' } });
  send(5, 'TWEAK', { detail: { value: 'DISRUPT' } });
  const sheet = s.teamSheet(state, 'home');
  assert.deepStrictEqual([sheet.pitch.map((p) => p.id), sheet.bench, sheet.subs], [['c'], [], 1]);
  assert.strictEqual(s.currentStrategy(state), 'ATTACKING');
  assert.strictEqual(s.currentMentality(state), 'VERY_ATTACKING');
  assert.deepStrictEqual([s.cooldownLeft(state, 'DISRUPT'), s.cooldownLeft(state, 'ALL_OUT')], [55, 0]);
  const hub = { players: [], passing: [], losses: [] };
  state = s.liveReducer(state, { type: 'FRAME', tick: 300, phase: 'SECOND_HALF', minute: 46, score: { home: 1, away: 0 }, dataHub: hub });
  assert.strictEqual(state.dataHub, hub);
  const full = { type: 'FULL_TIME', score: { home: 1, away: 0 }, dataHub: { ...hub, keyEvents: [] } };
  state = s.liveReducer(state, full);
  assert.deepStrictEqual(state.over, full);
  assert.deepStrictEqual(state.dataHub, full.dataHub);
  state = s.liveReducer(state, { type: 'ERROR', code: 'NOT_LIVE' });
  assert.ok(state.over);
});

test('web preview: serves its files and never anything outside them', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fomo-web-'));
  const dir = path.join(tmp, 'dist');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'index.html'), 'app');
  fs.writeFileSync(path.join(tmp, 'secret'), 'secret');
  const server = http.createServer((req, res) => { res.writeHead(404); res.end('api'); });
  assert.strictEqual(serveWeb(server, dir), true);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const get = (p) => new Promise((resolve) => http.get({ port: server.address().port, host: '127.0.0.1', path: p }, (res) => {
    let body = '';
    res.on('data', (d) => { body += d; });
    res.on('end', () => resolve(body));
  }));
  const head = (p) => new Promise((resolve) => {
    const req = http.request({ method: 'HEAD', port: server.address().port, host: '127.0.0.1', path: p }, (res) => {
      res.resume();
      res.on('end', () => resolve({ status: res.statusCode, body: '' }));
    });
    req.end();
  });
  assert.strictEqual(await get('/'), 'app');
  assert.deepStrictEqual(await head('/'), { status: 200, body: '' });
  assert.strictEqual(await get('/me'), 'api');
  for (const p of ['/../secret', '/%2e%2e/secret', '/%2e%2e%2fsecret']) assert.strictEqual(await get(p), 'api', p);
  server.close();
  fs.rmSync(tmp, { recursive: true });
});

test('app: the match report adds up, names the best player and skips goals ruled out', async () => {
  const r = await load('matchReport.js');
  const { createMatch } = require('../engine/match');
  const { setup } = require('../scripts/fixtures');
  const people = (t) => [...t.starters, ...t.bench].map((p) => ({ id: p.id, name: p.name ?? p.id, position: p.position }));
  for (let seed = 1; seed < 9; seed++) {
    const s = setup(seed), result = createMatch(s).run(), hub = result.dataHub;
    const lineups = { home: people(s.home), away: people(s.away) };
    const lines = r.statLines(hub);
    assert.strictEqual(parseInt(lines[0].home, 10) + parseInt(lines[0].away, 10), 100);
    assert.ok(lines.every((x) => x.share >= 0 && x.share <= 100));
    assert.ok(r.momentumBars(hub).length >= 16 && r.momentumBars(hub).every((b) => Math.abs(b.value) <= 100));
    const best = r.playerOfTheMatch(hub, lineups);
    assert.ok(hub.players.every((p) => p.rating === null || p.rating <= best.rating));
    assert.strictEqual(r.storyLines(hub, lineups).filter((x) => x.icon === '⚽').length, result.score.home + result.score.away);
    assert.ok(r.headline(result.score, hub, { home: 'A', away: 'B' }).length > 10);
  }
  assert.deepStrictEqual([r.isStruggling(null), r.isStruggling(undefined), r.isStruggling(6), r.isStruggling(7)], [false, false, true, false]);
  assert.deepStrictEqual([r.statLines({ players: [] }), r.momentumBars({}), r.headline({ home: 0, away: 0 }, {}, {})], [[], [], null]); // older matches
});

test('app: shape warnings find open sides, missing midfields and shared space, and stay quiet for ready shapes', async () => {
  const { gridPhase, shapeWarnings, shapeMoves, toGrid } = await load('lineupHelp.js');
  const { formation } = require('../shared/tactics');
  const make = (cells) => gridPhase({}, new Map([['GK', 'gk'], ...cells.map((c, i) => [c, `p${i}`])]));
  const ready = (id) => toGrid({ formationId: id, slots: formation(id).slots.map(([slotId, , x, y]) => ({ slotId, playerId: slotId, x, y })) });
  for (const id of ['4-3-3', '4-4-2', '4-2-3-1']) assert.deepStrictEqual(shapeWarnings(ready(id), ready(id)), [], id);
  const narrow = make(['DCL', 'DC', 'DCR', 'DMCL', 'DMC', 'DMCR', 'MCL', 'MC', 'MCR', 'STC']);
  const texts = shapeWarnings(narrow, narrow).map((w) => w.text);
  assert.ok(texts.includes('The left side is open when you defend.') && texts.includes('The right side is open when you defend.'));
  assert.ok(texts.some((t) => /4 players stand in one line/.test(t)));
  const noMidfield = make(['DL', 'DCL', 'DC', 'DCR', 'DR', 'AML', 'AMCL', 'AMCR', 'AMR', 'STC']);
  assert.ok(shapeWarnings(noMidfield, noMidfield).some((w) => w.level === 'BAD' && /Too few midfielders/.test(w.text)));
  assert.ok(shapeWarnings(noMidfield, noMidfield, (id) => (id === 'p5' ? 'INSIDE_FORWARD' : null)).some((w) => w.text === "p5 cuts inside into p6's space."));
  assert.deepStrictEqual(shapeMoves(narrow, narrow), []);
});

test('app: commentary covers every public event, keeps the running score and reports real pressure', async () => {
  const { commentary } = await load('commentary.js');
  const { createMatch } = require('../engine/match');
  const { setup } = require('../scripts/fixtures');
  const people = (t) => [...t.starters, ...t.bench].map((p) => ({ id: p.id, name: `N${p.id}`, position: p.position }));
  const quiet = new Set(['SHOT', 'CORNER_TAKEN', 'INPUT_REJECTED']);
  for (let seed = 1; seed < 9; seed++) {
    const s = setup(seed), match = createMatch({ ...s, knockout: true });
    match.submit('home', { type: 'PLAYER_ORDER', player: s.home.starters[5].id, value: 'TAKE_RISKS' });
    match.submit('home', { type: 'TWEAK', value: 'GO_NARROWER' });
    const { events, dataHub, score } = match.run();
    const lines = commentary({ events, dataHub, minute: 90, clubs: { home: 'Reds', away: 'Blues' }, lineups: { home: people(s.home), away: people(s.away) } });
    for (const e of events) assert.ok(quiet.has(e.type) || lines.some((x) => x.key === `e${e.seq}`), e.type);
    assert.ok(lines.every((x) => !/undefined|null|the player|a team-mate/.test(x.text)), lines.map((x) => x.text).join('\n'));
    assert.strictEqual(lines.find((x) => /^Full time/.test(x.text)).text, `Full time! Reds ${score.home}, Blues ${score.away}.`);
    assert.ok(lines.some((x) => x.key.startsWith('m')));
    assert.ok(lines.every((x, i) => !i || lines[i - 1].minute >= x.minute));
  }
});

test('app: the market groups players by role, cheapest first, and agents bring the best fit first', async () => {
  const m = await load('market.js');
  const p = (name, squadRole, askingFeeCr, agentDeal = false) => ({ name, squadRole, askingFeeCr, minimumWageCr: 100, agentDeal });
  const list = [p('A', 'SQUAD', 5, true), p('B', 'STAR', 9, true), p('C', 'STAR', 7), p('D', 'IMPORTANT', 0)];
  assert.deepStrictEqual(m.inRole(list, 'STAR').map((x) => x.name), ['C', 'B']);
  assert.deepStrictEqual(m.roleCounts(list), { ALL: 4, STAR: 2, IMPORTANT: 1, SQUAD: 1 });
  assert.deepStrictEqual(m.agentFeed(list).map((x) => x.name), ['B', 'A']);
});

test('app: club stats findings and radar follow the league places', async () => {
  const s = await load('clubStats.js');
  const m = (id, rank) => ({ id, rank, of: 14, value: 1, average: 1, best: 2 });
  assert.deepStrictEqual([s.standing(m('goals', 1)), s.standing(m('goals', 14)), s.standing({ rank: 1, of: 1 })], [100, 0, 50]);
  const found = s.findings([m('goals', 1), m('chances', 2), m('passing', 3), m('possession', 7), m('tackles', 13), m('conceded', 14)]);
  assert.deepStrictEqual(found.map((x) => [x.id, x.good]), [['goals', true], ['chances', true], ['conceded', false], ['tackles', false]]);
  assert.deepStrictEqual(s.findings([m('goals', 7)]), []);
  const [top, , , bottom] = s.radarPoints([100, 0, 0, 100, 0, 0]);
  assert.deepStrictEqual([top, bottom].map((p) => p.map(Math.round)), [[50, 0], [50, 100]]);
  const p = (name, goals, rating) => ({ name, goals, assists: 0, rating, apps: 1 });
  assert.deepStrictEqual(s.leaders([p('A', 1, null), p('B', 3, 7), p('C', 0, 8)]).map(([, l]) => l.map(([x]) => x.name)), [['B', 'A'], [], ['C', 'B']]);
});

test('app: shortcuts keep at most three known screens and survive bad saved data', async () => {
  const s = await load('shortcuts.js');
  assert.deepStrictEqual(s.readShortcuts(null), s.DEFAULTS);
  assert.deepStrictEqual(s.readShortcuts('{broken'), s.DEFAULTS);
  assert.deepStrictEqual(s.readShortcuts('{"pins":["squad","nope","squad","prep","stats","talent"],"start":"nope"}'), { pins: ['squad', 'prep', 'stats'], start: 'home' });
  assert.deepStrictEqual(s.togglePin(['a', 'b', 'c'], 'd'), ['a', 'b', 'c']);
  assert.deepStrictEqual([s.togglePin(['a', 'b'], 'b'), s.togglePin(['a'], 'd')], [['a'], ['a', 'd']]);
  const app = fs.readFileSync(path.join(__dirname, '../app/src/App.js'), 'utf8');
  for (const place of s.PLACES) assert.ok(app.includes(`route.name === '${place.go[0]}'`), place.id);
});

test('app: every player instruction has a picture and every shout has words', async () => {
  const cards = fs.readFileSync(path.join(__dirname, '../app/src/screens/InstructionCards.js'), 'utf8');
  for (const item of require('../shared/tactics').playerInstructions) assert.ok(cards.includes(`  ${item.id}: [`), item.id);
  const { commentary } = await load('commentary.js');
  for (const value of require('../config/balance.json').match.focus.shouts) {
    const [line] = commentary({ events: [{ seq: 1, type: 'SHOUT', side: 'home', minute: 5, detail: { value, up: 3, down: 1, same: 7 } }], clubs: { home: 'A', away: 'B' }, lineups: null });
    assert.match(line.text, /3 players lift their game\. 1 did not like it\./);
    assert.doesNotMatch(line.text, /undefined/);
  }
  const { SHOUT_COOLDOWN_SECONDS } = await load('liveState.js');
  assert.strictEqual(SHOUT_COOLDOWN_SECONDS, require('../config/balance.json').match.focus.shoutCooldownSeconds);
});
