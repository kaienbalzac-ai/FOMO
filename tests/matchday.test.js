'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { createApp } = require('../server/api/app');
const { createLive } = require('../server/realtime/live');
const { createSeason, insertFixture } = require('../server/src/schedule');
const { runDue } = require('../server/src/runner');
const { seedClub } = require('../server/src/squad');
const { createMatch, replay } = require('../engine/match');
const { buildReplay } = require('../engine/replay');
const { giveNumbers } = require('../shared/shirtNumbers');
const { WEATHER, weatherOf } = require('../shared/weather');
const { config } = require('../shared/rules');
const { generateSquad } = require('../shared/starter');
const { pickDualLineup } = require('../engine/lineup');
const { createTestPool } = require('./support/pool');

const load = (name) => import(pathToFileURL(path.join(__dirname, '../app/src', name)).href);
const team = () => pickDualLineup(generateSquad().map((p) => ({ id: crypto.randomUUID(), morale: 50, energy: 100, ...p })), { formationId: '4-3-3', slots: null }, { formationId: '4-3-3', slots: null });
const setup = (n, extra) => ({ matchId: `md${n}`, seed: `seed${n}`, home: team(), away: team(), ...extra });

test('view: watching a match never changes it, and nothing on the pitch jumps', () => {
  for (let n = 0; n < 6; n++) {
    const s = setup(n), seen = createMatch(s, { view: true });
    let last = null, bounced = false, inNet = 0;
    while (seen.step()) {
      const now = seen.snapshot();
      if (last && now.phase !== 'VAR_CHECK') {
        for (const p of now.players) {
          const q = last.players.find((x) => x.id === p.id);
          if (q) assert.ok(Math.hypot(p.x - q.x, p.y - q.y) <= 0.8, 'a player runs, he does not jump');
        }
        if (now.ball.z > 0.3) bounced = true;
        if (Math.abs(now.ball.x - 52.5) > 52.9 && Math.abs(now.ball.y - 34) < 3.6) inNet += 1;
      }
      last = now;
    }
    const plain = createMatch(s).run();
    assert.deepEqual(seen.result().events, plain.events);
    assert.ok(bounced, 'the ball leaves the ground');
    if (plain.score.home + plain.score.away) assert.ok(inNet > 20, 'a goal can be seen in the net');
  }
});

test('engine: a new shape, a swap and a free change before kick-off', () => {
  const s = setup(20), m = createMatch(s), [out, on] = [s.home.starters.find((p) => p.position === 'ST'), s.home.bench.find((p) => p.position !== 'GK')];
  m.submit('home', { type: 'SUB', out: out.id, in: on.id });
  m.submit('home', { type: 'FORMATION', value: '4-4-2' });
  m.settle();
  assert.equal(m.shape('home').formation, '4-4-2');
  assert.ok(m.shape('home').places.some((p) => p.id === on.id) && !m.shape('home').places.some((p) => p.id === out.id));
  const [a, b] = m.shape('home').places.filter((p) => p.position !== 'GK');
  m.submit('home', { type: 'SWAP', out: a.id, in: b.id });
  while (m.snapshot().phase !== 'FIRST_HALF') m.step();
  const place = (id) => m.shape('home').places.find((p) => p.id === id);
  assert.deepEqual([place(a.id).x, place(a.id).y], [b.x, b.y]);
  const r = m.run();
  assert.equal(r.events.filter((e) => e.type === 'SUBSTITUTION' && !r.events.some((x) => x.type === 'INJURY')).length, 0, 'a change before kick-off costs nothing');
  assert.equal(r.events.filter((e) => e.type === 'COIN_TOSS').length, 1);
  assert.deepEqual(replay(s, r.inputs).events, r.events);
  assert.throws(() => createMatch(s).submit('home', { type: 'FORMATION', value: '9-0-1' }));
});

test('engine: the VAR says why, and only after the check', () => {
  const saved = structuredClone(config.var.triggers);
  try {
    for (const t of Object.values(config.var.triggers)) { t.review = 1; t.overturn = 0.5; }
    let seen = 0;
    for (let n = 0; n < 8; n++) {
      const { events } = createMatch(setup(40 + n)).run();
      for (const e of events.filter((x) => x.type === 'VAR_CHECK')) {
        const next = events[e.seq + 1];
        assert.equal(next.type, 'VAR_DECISION');
        assert.ok(next.detail.reason && next.detail.overturned === e.detail.overturned);
        seen += 1;
      }
    }
    assert.ok(seen > 3);
  } finally { Object.assign(config.var.triggers, saved); }
});

test('weather: known before the match, the same for both, and heat tires players', () => {
  const kinds = new Set(Array.from({ length: 200 }, (_, i) => weatherOf(i + 1)));
  assert.deepEqual([...kinds].sort(), Object.keys(WEATHER).sort());
  assert.equal(weatherOf('77'), weatherOf(77));
  const s = setup(60), energy = (weather) => { const m = createMatch({ ...s, weather }); m.run(); return m.dataHub().players.reduce((t, p) => t + (p.energy ?? 0), 0); };
  assert.ok(energy('HOT') < energy('CLEAR'));
});

test('replay: the whole match plays back as it was seen, with VAR decisions held until the referee decides', async () => {
  const { openReplay, replayState, moments } = await load('replay.js');
  const saved = structuredClone(config.var.triggers);
  try {
    for (const t of Object.values(config.var.triggers)) t.review = 1;
    const s = setup(80), result = createMatch(s).run(), data = buildReplay(s, result.inputs);
    const match = openReplay(JSON.parse(JSON.stringify({ ...data, clubs: { home: 'A', away: 'B' }, lineups: { home: [], away: [] }, yourSide: null })));
    assert.ok(JSON.stringify(data).length < 1.2e6);
    const end = replayState(match, 1e9);
    assert.deepEqual([end.score, end.phase, end.over, end.frame.players.length > 14], [result.score, 'FULL_TIME', true, true]);
    for (let i = 0; i < match.frames.length; i++) {
      const at = replayState(match, i);
      if (at.phase === 'VAR_CHECK') { assert.equal(at.events.at(-1).type, 'VAR_CHECK'); assert.equal(at.events.at(-1).detail.overturned, undefined); }
      assert.ok(at.frame.players.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)));
    }
    assert.ok(moments(match).some((m) => m.mark === 'HT'));
  } finally { Object.assign(config.var.triggers, saved); }
});

test('numbers: usual numbers for each position, each once', () => {
  const squad = generateSquad().map((p, i) => ({ id: String(i), position: p.position, ovr: p.ovr, starter: 0, number: null }));
  const given = giveNumbers(squad);
  assert.equal(new Set(Object.values(given)).size, squad.length);
  assert.equal(squad.find((p) => given[p.id] === 1).position, 'GK');
  assert.equal(squad.find((p) => given[p.id] === 9).position, 'ST');
});

test('app: officials follow play, the coin comes back down, and the crowd wakes up for a goal', async () => {
  const { moveOfficials } = await load('officials.js');
  const { coinAt, COIN_SECONDS } = await load('walkout.js');
  const { crowdMood, crowdText, bowlLook, PALETTES, roomLook } = await load('ground.js');
  const { SKINS } = require('../shared/stadiumSkins');
  const m = createMatch(setup(90), { view: true });
  let at = null, last = null;
  for (let i = 0; i < 3000; i++) {
    m.step();
    if (i % 2) continue;
    at = moveOfficials(at, m.snapshot());
    if (last?.tick !== undefined && m.snapshot().phase === 'FIRST_HALF' && last.phase === 'FIRST_HALF') assert.ok(Math.hypot(at.referee.x - last.referee.x, at.referee.y - last.referee.y) < 1);
    last = { ...at, phase: m.snapshot().phase };
  }
  assert.ok(coinAt(COIN_SECONDS / 2).size > coinAt(0).size && coinAt(COIN_SECONDS / 2).up > 0.9 && coinAt(9).up === 0);
  assert.equal(crowdMood({ tick: 100, phase: 'FIRST_HALF', ball: { x: 52 } }, [{ type: 'GOAL', tick: 60 }]), 2);
  const people = (fill) => crowdText(40, 5, fill, 3).join('').replace(/[^•]/g, '').length;
  assert.ok(people(1) > people(0.5) && people(0.5) > people(0.1));
  for (const { id } of SKINS) { assert.ok(PALETTES[id]); assert.equal(new Set([1, 2, 3, 4, 5].map((n) => JSON.stringify(bowlLook(n, id)))).size, 5); }
  assert.ok(roomLook(5).lamps > roomLook(3).lamps);
});

// --- with a database ---------------------------------------------------------
let clock = new Date('2025-05-02T12:00:00Z'), pool, server, base, a, b, seasonId, leagueId, botIds;
const q = async (sql, p) => (await pool.query(sql, p)).rows;
const call = async (user, method, url, body) => {
  const res = await fetch(base + url, { method, headers: user ? { authorization: `Bearer ${user.token}` } : {}, body: body && JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
};
async function register(name) {
  const { body } = await call(null, 'POST', '/auth/register', { username: name, password: 'correct horse', clubName: `${name} FC`, continent: 'AFRICA' });
  return { ...body, clubId: (await q('SELECT id FROM clubs WHERE user_id=$1', [body.userId]))[0].id };
}

test.before(async () => {
  pool = createTestPool();
  server = createApp({ pool, now: () => clock });
  server.keepAliveTimeout = 0; // the long matches above must not close the line
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  a = await register('matchday_a'); b = await register('matchday_b');
  botIds = [];
  for (const n of [1, 2]) {
    const [{ id }] = await q("INSERT INTO clubs(name, continent) VALUES ($1,'AFRICA') RETURNING id", [`Matchday Bot ${n}`]);
    await seedClub(pool, id); botIds.push(id);
  }
  seasonId = await createSeason(pool, 2025, 5);
  [{ id: leagueId }] = await q("INSERT INTO leagues(season_id, continent, division, group_no) VALUES ($1,'AFRICA','DIV_ALLOY',1) RETURNING id", [seasonId]);
  for (const [i, id] of botIds.entries()) await q("INSERT INTO league_entries(league_id, season_id, continent, club_id, slot) VALUES ($1,$2,'AFRICA',$3,$4)", [leagueId, seasonId, id, i + 1]);
});
test.after(async () => {
  await q('DELETE FROM friendly_challenges');
  const old = "SELECT id FROM fixtures WHERE competition='FRIENDLY' OR season_id=$1";
  await q(`DELETE FROM match_replays WHERE fixture_id IN (${old})`, [seasonId]);
  for (const t of ['player_match_stats', 'club_match_stats', 'player_shots', 'match_highlights', 'match_events', 'match_inputs', 'match_lineups', 'match_rewards', 'matches']) await q(`DELETE FROM ${t} WHERE fixture_id IN (${old})`, [seasonId]);
  await q(`DELETE FROM fixtures WHERE id IN (${old})`, [seasonId]);
  for (const t of ['league_entries', 'leagues']) await q(`DELETE FROM ${t} WHERE season_id=$1`, [seasonId]);
  await q('DELETE FROM seasons WHERE id IN ($1, $1 + 1)', [seasonId]);
  server.close();
  await pool.end();
});

test('shirt numbers: everyone has one, taking one swaps, and it stays behind when he leaves', async () => {
  const { players } = (await call(a, 'GET', '/squad/numbers')).body;
  assert.equal(new Set(players.map((p) => p.number)).size, players.length);
  const [x, y] = players;
  const after = (await call(a, 'POST', '/squad/numbers', { playerId: x.id, number: y.number })).body.players;
  assert.deepEqual([after.find((p) => p.id === x.id).number, after.find((p) => p.id === y.id).number], [y.number, x.number]);
  assert.equal((await call(a, 'POST', '/squad/numbers', { playerId: x.id, number: 100 })).body.error, 'BAD_NUMBER');
  assert.equal((await call(b, 'POST', '/squad/numbers', { playerId: x.id, number: 50 })).status, 404);
  assert.equal((await call(a, 'POST', '/squad/numbers/auto', {})).status, 200);
  await q('UPDATE players SET club_id=$2 WHERE id=$1', [x.id, b.clubId]);
  assert.equal((await q('SELECT shirt_number FROM players WHERE id=$1', [x.id]))[0].shirt_number, null);
  await q('UPDATE players SET club_id=$2 WHERE id=$1', [x.id, a.clubId]);
});

test('stadium looks: one you own can be worn, nothing else', async () => {
  await pool.query("INSERT INTO user_looks(user_id, look) SELECT id, 'INFERNO' FROM users WHERE id=$1", [a.userId]);
  assert.equal((await call(a, 'PUT', '/stadium/skin', { skin: 'INFERNO' })).body.skin, 'INFERNO');
  assert.equal((await call(a, 'GET', '/stadium')).body.skin, 'INFERNO');
  assert.equal((await call(a, 'PUT', '/stadium/skin', { skin: 'GOLD_PLATED' })).body.error, 'BAD_SKIN');
});

test('quick match: finds a bot, starts at once, waits for READY, then presents the teams', async () => {
  const f = (await call(a, 'POST', '/friendlies/quick')).body;
  assert.ok(f.opponent.isBot && f.fixtureId);
  assert.equal((await call(a, 'POST', '/friendlies/quick')).body.id, f.id, 'the same match is offered again');
  const { fixture, weather } = (await call(a, 'GET', `/preparation?fixture=${f.fixtureId}`)).body;
  assert.ok(fixture.isBot && fixture.friendlyId === f.id && weather.text);
  assert.equal((await call(b, 'POST', `/friendlies/${f.id}/start`)).status, 404);
  assert.equal((await call(a, 'POST', `/friendlies/${f.id}/start`)).status, 200);

  const live = createLive({ pool, now: () => clock, log: (x) => logged.push(x) }), logged = [];
  live.attach(server);
  assert.equal(await live.startDue(), 1);
  const socket = new WebSocket(`${base.replace('http', 'ws')}/live`), got = [];
  const until = async (type, test = () => true) => { for (let i = 0; i < 2000; i++) { const m = got.find((x) => x.type === type && test(x)); if (m) return m; await new Promise((r) => setTimeout(r, 20)); } throw new Error(`no ${type}: ${logged} ${JSON.stringify(got.at(-1)).slice(0, 200)}`); };
  socket.onmessage = ({ data }) => got.push(JSON.parse(data));
  await new Promise((r) => { socket.onopen = r; });
  const say = (x) => socket.send(JSON.stringify(x));
  say({ type: 'AUTH', token: a.token }); await until('AUTHED');
  say({ type: 'SUBSCRIBE', fixtureId: f.fixtureId });
  const joined = await until('JOINED');
  assert.deepEqual([joined.lobby.setMs, joined.lobby.bots, joined.frame], [config.live.lobbySeconds * 1000, { home: false, away: true }, null]);
  assert.ok(joined.lineups.home.every((p) => p.number) && joined.ground.skin === 'INFERNO');
  say({ type: 'COMMAND', fixtureId: f.fixtureId, command: { type: 'FORMATION', value: '3-5-2' } });
  assert.equal((await until('SHAPE')).shape.formation, '3-5-2');
  const cm = got.findLast((x) => x.type === 'SHAPE').shape.places.find((p) => p.position === 'CM');
  say({ type: 'COMMAND', fixtureId: f.fixtureId, command: { type: 'MOVE', player: cm.id, value: 'AMCL' } });
  await until('SHAPE', (x) => x.shape.places.find((p) => p.id === cm.id).position === 'AM');
  say({ type: 'COMMAND', fixtureId: f.fixtureId, command: { type: 'SUB', out: cm.id, in: joined.lineups.home.find((p) => p.position === 'GK' && !p.starter).id } });
  await until('ERROR', (x) => x.code === 'KEEPER_MUST_REPLACE_KEEPER'); // refused at once, not after kick-off
  clock = new Date(clock.getTime() + 3000);
  await live.pump();
  assert.equal(live.matches.get(f.fixtureId).engine.snapshot().tick, 0, 'the clock waits in the lobby');
  say({ type: 'READY', fixtureId: f.fixtureId });
  assert.deepEqual([(await until('LOBBY')).lobby.setMs, got.find((x) => x.type === 'LOBBY').lobby.startMs], [0, config.live.introSeconds * 1000]);
  clock = new Date(clock.getTime() + (config.live.introSeconds + 2) * 1000);
  await live.pump();
  assert.equal(live.matches.get(f.fixtureId).engine.snapshot().tick, 40);
  await until('FRAME');
  for (let i = 0; i < 75 && live.matches.size; i++) { clock = new Date(clock.getTime() + 10000); await live.pump(); await new Promise((r) => setTimeout(r, 15)); }
  await until('FULL_TIME');
  socket.close(); live.stop();
  const replayed = await call(a, 'GET', `/matches/${f.fixtureId}/replay`);
  assert.equal(replayed.status, 200);
  assert.ok(replayed.body.frames.length > 2500 && replayed.body.events.some((e) => e.type === 'FORMATION'));
  assert.equal((await call(b, 'GET', `/matches/${f.fixtureId}/replay`)).status, 404, 'a friendly belongs to its two managers');
});

test('world: other leagues can be watched; replays go with the season, finals stay', async () => {
  const at = new Date(clock.getTime() + 60000).toISOString();
  const league = await insertFixture(pool, { seasonId, competition: 'LEAGUE', leagueId, matchday: 3, home: botIds[0], away: botIds[1], kickoffUtc: at });
  const cup = await insertFixture(pool, { seasonId, competition: 'LOC_CUP', matchday: require('../server/src/schedule').cupDay(1, 1), home: botIds[1], away: botIds[0], kickoffUtc: at });
  clock = new Date(clock.getTime() + 120000);
  assert.deepEqual((await runDue(pool, clock)).failed, []);
  const list = async (what) => (await call(b, 'GET', `/world/matches?continent=AFRICA&what=${what}`)).body;
  const [m] = (await list('DIV_ALLOY')).finished;
  assert.deepEqual([m.fixtureId, m.replay], [String(league), true]);
  const seen = (await call(b, 'GET', `/matches/${league}/replay`)).body;
  assert.equal(seen.yourSide, null);
  assert.ok(!seen.events.some((e) => e.type === 'STRATEGY'));
  assert.equal((await list('FINALS')).finished[0].fixtureId, String(cup));
  assert.equal((await call(b, 'GET', '/world/matches?what=NOPE')).body.error, 'BAD_FILTER');

  const next = await createSeason(pool, 2025, 6);
  clock = new Date((await q('SELECT starts_utc FROM seasons WHERE id=$1', [next]))[0].starts_utc.getTime() + 1000);
  assert.equal((await call(b, 'GET', `/matches/${league}/replay`)).body.error, 'REPLAY_GONE');
  assert.equal((await call(b, 'GET', `/matches/${cup}/replay`)).status, 200, 'a final is kept');
  await q('DELETE FROM seasons WHERE id=$1', [next]);
});
