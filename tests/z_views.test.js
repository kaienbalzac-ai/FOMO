'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../server/api/app');
const { createSeason, scheduleLeagues, drawCupRound } = require('../server/src/schedule');
const { runDue } = require('../server/src/runner');
const { drawUlc } = require('../server/src/ulc');
const { seedClub } = require('../server/src/squad');
const { grade } = require('../server/src/views');
const { pickLineup } = require('../engine/lineup');
const { defaultInstructions } = require('../shared/tactics');
const { createTestPool } = require('./support/pool');

let pool, server, base, me, seasonId, clock = new Date('2041-01-01T00:30:00Z');
const q = async (sql, p) => (await pool.query(sql, p)).rows;
const wipe = () => q('TRUNCATE users, clubs, seasons CASCADE');
const at = (s) => new Date(`${s}Z`);

async function post(path, body, headers = {}) {
  const res = await fetch(base + path, { method: 'POST', headers, body: JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
}
async function put(path, body) {
  const res = await fetch(base + path, {
    method: 'PUT', headers: { authorization: `Bearer ${me.token}`, 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}
async function get(path, user = me) {
  const res = await fetch(base + path, { headers: user ? { authorization: `Bearer ${user.token}` } : {} });
  return { status: res.status, body: await res.json() };
}
const register = async (username) => (await post('/auth/register',
  { username, password: 'correct horse', clubName: `${username} FC`, continent: 'ASIA' })).body;

test.before(async () => {
  pool = createTestPool();
  await wipe();
  server = createApp({ pool, now: () => clock });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  me = await register('viewer');
});
test.after(async () => { server.close(); await wipe(); await pool.end(); });

test('grade bands', () => {
  assert.deepStrictEqual([100, 90, 89, 80, 79, 70, 69, 60, 59, 50, 49, 40, 39, 1].map(grade).join(''), 'SSAABBCCDDEEFF');
});

test('every read route needs a login', async () => {
  for (const path of ['/me', '/squad', '/lineup', '/tactics', '/league', '/cup', '/ulc', '/competitions', '/results', '/matches/1/data-hub']) {
    assert.strictEqual((await get(path, null)).status, 401, path);
  }
});

test('before a season exists the screens get empty states, not errors', async () => {
  assert.deepStrictEqual((await get('/league')).body, { league: null, table: [] });
  assert.strictEqual((await get('/cup')).body.yourStatus, 'NOT_ENTERED');
  assert.strictEqual((await get('/ulc')).body.held, false);
  assert.deepStrictEqual((await get('/results')).body, { results: [] });
  assert.strictEqual((await get('/competitions')).body.league, null);
});

test('/me: claim and streak status follow the server clock', async () => {
  let s = (await get('/me')).body;
  assert.strictEqual(s.clubName, 'viewer FC');
  assert.strictEqual(s.xpForNextLevel > 0, true);
  assert.deepStrictEqual([s.daily.claimedToday, s.daily.streakStatus, s.daily.seasonDay], [false, 'NONE', 1]);
  assert.deepStrictEqual(Object.keys(s.daily.choices), ['cr', 'fans', 'xp']);
  assert.strictEqual(s.daily.nextMilestone.day, 7);
  assert.strictEqual(s.daily.nextResetUtc, '2041-01-02T00:00:00.000Z');

  assert.strictEqual((await post('/daily/claim', { choice: 'cr' },
    { authorization: `Bearer ${me.token}`, 'x-idempotency-key': 'v1' })).status, 200);
  const status = async () => (await get('/me')).body.daily.streakStatus;
  assert.strictEqual(await status(), 'CLAIMED');
  clock = at('2041-01-02T09:00:00');
  assert.strictEqual(await status(), 'DUE');
  clock = at('2041-01-03T09:00:00');
  assert.strictEqual(await status(), 'BROKEN');
  await q('UPDATE users SET freezes_earned=1 WHERE id=$1', [me.userId]);
  assert.strictEqual(await status(), 'FREEZE_WILL_COVER');
  clock = at('2041-01-07T09:00:00');
  s = (await get('/me')).body;
  assert.strictEqual(s.daily.fixedReward.cr, 100000);
  assert.strictEqual(s.daily.choices, null);
  clock = at('2041-01-01T00:30:00');
});

test('/squad: morale and grades, availability, never hidden attributes', async () => {
  const { players, staff } = (await get('/squad')).body;
  assert.strictEqual(players.length, 25);
  assert.strictEqual(staff.length, 4);
  for (const p of players) {
    assert.deepStrictEqual([p.grade, p.morale, p.available], [grade(p.ovr), 50, true]);
    assert.deepStrictEqual(Object.keys(p.attributeGrades), Object.keys(p.attributes));
    assert.ok(Array.isArray(p.traits) && Array.isArray(p.traitDetails));
    assert.ok(p.tacticalFit.rating >= 0 && p.tacticalFit.rating <= 100);
    assert.ok(p.tacticalFit.stars >= 0 && p.tacticalFit.stars <= 5);
  }
  assert.doesNotMatch(JSON.stringify(players), /consistency|dirtiness|injury_proneness|versatility|important_matches/);

  // morale 70 from yesterday has been pulled 20% of the way back to 50
  await q("UPDATE players SET morale=70, morale_date='2040-12-31' WHERE id=$1", [players[0].id]);
  await q('UPDATE players SET suspended_matches=1 WHERE id=$1', [players[1].id]);
  const after = new Map((await get('/squad')).body.players.map((p) => [p.id, p]));
  assert.strictEqual(after.get(players[0].id).morale, 66);
  assert.deepStrictEqual([after.get(players[1].id).available, after.get(players[1].id).suspendedMatches], [false, 1]);
});

test('/lineup: eleven in a 4-3-3 and a bench, leaving out the suspended player', async () => {
  const banned = (await q('SELECT id FROM players WHERE suspended_matches > 0'))[0].id;
  const l = (await get('/lineup')).body;
  assert.deepStrictEqual([l.formation, l.starters.length, l.bench.length, l.problem], ['4-3-3', 11, 9, null]);
  assert.strictEqual(l.starters[0].slot, 'GK');
  assert.ok(![...l.starters, ...l.bench].some((p) => p.id === banned));
  await q('UPDATE players SET suspended_matches=0, morale=50, morale_date=NULL');
});

test('/tactics: save a custom formation, style and coordinates; reject duplicates and unavailable players', async () => {
  const before = (await get('/tactics')).body;
  assert.ok(before.formations.some((item) => item.id === '3-5-2'));
  assert.ok(before.styles.some((item) => item.id === 'LOW_BLOCK'));
  assert.strictEqual(before.rosterPlayerTactics.length, before.players.length);
  assert.ok(['LEFT', 'RIGHT'].includes(before.players[0].preferredFoot));
  assert.deepStrictEqual([before.starters.length, before.styleFit.rating > 0, before.depthWarnings.length], [11, true, 0]);
  assert.deepStrictEqual([before.tacticSlots.length, before.tacticSlots.filter((item) => item.isPrimary).length], [3, 1]);
  assert.deepStrictEqual([before.inPossession.starters.length, before.outOfPossession.starters.length], [11, 11]);

  const formationId = '5-4-1', formationOopId = '4-2-3-1';
  const players = before.players.map((p) => ({ ...p, unavailable: !p.available }));
  const picked = pickLineup(players, formationId);
  const defending = pickLineup(picked.starters, formationOopId);
  const slots = picked.starters.map((p, index) => ({
    slotId: p.slot,
    playerId: p.id,
    x: index === 1 ? 31 : p.x,
    y: index === 1 ? 9 : p.y,
  }));
  const oopSlots = defending.starters.map((p, index) => ({
    slotId: p.slot,
    playerId: p.id,
    x: index === 2 ? 18 : p.x,
    y: index === 2 ? 35 : p.y,
  }));
  const ipPositions = new Map(before.formations.find((item) => item.id === formationId)
    .slots.map(([slotId, position]) => [slotId, position]));
  const oopPositions = new Map(before.formations.find((item) => item.id === formationOopId)
    .slots.map(([slotId, position]) => [slotId, position]));
  const playerTactics = slots.map((slot) => ({
    playerId: slot.playerId,
    ipRoleId: before.defaultRoles.IP[ipPositions.get(slot.slotId)],
    oopRoleId: before.defaultRoles.OOP[oopPositions.get(oopSlots.find((other) => other.playerId === slot.playerId).slotId)],
    instructions: [],
  }));
  const reserve = before.players.find((player) => player.available
    && player.position !== 'GK' && !slots.some((slot) => slot.playerId === player.id));
  const reserveRecord = before.rosterPlayerTactics.find((player) => player.playerId === reserve.id);
  const striker = playerTactics.find((player) => ipPositions.get(slots.find((slot) => slot.playerId === player.playerId).slotId) === 'ST');
  striker.instructions = ['DRIBBLE_MORE'];
  playerTactics.push({ ...reserveRecord, instructions: ['TIGHT_MARKING'] });
  const instructions = defaultInstructions();
  instructions.inPossession.finalThird = ['WHIPPED_CROSSES', 'THROUGH_BALLS'];
  instructions.outOfPossession.offsideTrap = true;
  const body = {
    slotIndex: 2,
    primary: true,
    styleId: 'GEGENPRESS',
    oppositionInstructions: [
      { targetPosition: 'ST', instructionId: 'ALWAYS_PRESS' },
      { targetPosition: 'W', instructionId: 'SHOW_WEAKER_FOOT' },
    ],
    setPiecePlan: {
      ...before.defaultSetPiecePlan,
      attackingCorner: ['CREATOR', 'AERIAL_THREAT', 'EDGE_OF_BOX', 'STAY_BACK'],
      cornerTaker: 'EDGE_OF_BOX',
    },
    captainPriority: before.players.slice(0, 4).map((player) => player.id),
    instructions,
    inPossession: { formationId, slots },
    outOfPossession: { formationId: formationOopId, slots: oopSlots },
    playerTactics,
  };
  const saved = await put('/tactics', body);
  assert.strictEqual(saved.status, 200);
  assert.deepStrictEqual([
    saved.body.inPossession.formationId,
    saved.body.outOfPossession.formationId,
    saved.body.styleId,
    saved.body.inPossession.starters.length,
  ], [formationId, formationOopId, 'GEGENPRESS', 11]);
  assert.strictEqual(saved.body.instructions.inPossession.finalThird.includes('WHIPPED_CROSSES'), true);
  assert.deepStrictEqual(saved.body.oppositionInstructions, body.oppositionInstructions);
  assert.deepStrictEqual(saved.body.setPiecePlan, body.setPiecePlan);
  assert.deepStrictEqual(saved.body.captainPriority, body.captainPriority);
  assert.strictEqual(saved.body.playerTactics.find((player) => player.playerId === striker.playerId).instructions[0], 'DRIBBLE_MORE');
  assert.deepStrictEqual(
    saved.body.rosterPlayerTactics.find((player) => player.playerId === reserve.id).instructions,
    ['TIGHT_MARKING'],
  );
  assert.strictEqual(saved.body.complexity.score > before.complexity.score, true);
  assert.deepStrictEqual(
    [saved.body.inPossession.starters[1].slot, Number(saved.body.inPossession.starters[1].x), Number(saved.body.inPossession.starters[1].y)],
    [slots[1].slotId, 31, 9],
  );
  assert.deepStrictEqual(
    [Number(saved.body.outOfPossession.starters[2].x), Number(saved.body.outOfPossession.starters[2].y)],
    [18, 35],
  );
  const persisted = (await get('/tactics?slot=2')).body;
  assert.deepStrictEqual([persisted.formationId, persisted.formationOopId, persisted.styleId], [formationId, formationOopId, 'GEGENPRESS']);
  assert.strictEqual(persisted.primary, true);
  assert.ok(persisted.complexity.score > 0 && persisted.effectiveness.tacticalUnderstanding > 0);
  assert.deepStrictEqual(persisted.oppositionInstructions, body.oppositionInstructions);
  assert.deepStrictEqual(persisted.setPiecePlan, body.setPiecePlan);
  assert.deepStrictEqual(persisted.captainPriority, body.captainPriority);
  assert.strictEqual((await get('/tactics?slot=1')).body.primary, false);
  assert.strictEqual((await get('/tactics?slot=0')).status, 400);

  const lockedPI = structuredClone(body);
  const lockedStriker = lockedPI.playerTactics.find((player) => player.playerId === striker.playerId);
  lockedStriker.ipRoleId = 'TARGET_FORWARD';
  lockedStriker.instructions = ['HOLD_UP_BALL'];
  assert.deepStrictEqual(await put('/tactics', lockedPI), { status: 400, body: { error: 'BAD_TACTICS' } });

  const badOI = structuredClone(body);
  badOI.oppositionInstructions.push({ targetPosition: 'GK', instructionId: 'ALWAYS_PRESS' });
  assert.deepStrictEqual(await put('/tactics', badOI), { status: 400, body: { error: 'BAD_TACTICS' } });
  const badCaptain = structuredClone(body);
  badCaptain.captainPriority[0] = '00000000-0000-0000-0000-000000000000';
  assert.deepStrictEqual(await put('/tactics', badCaptain), { status: 400, body: { error: 'BAD_TACTICS' } });

  const duplicate = structuredClone(body);
  duplicate.inPossession.slots[1].playerId = duplicate.inPossession.slots[2].playerId;
  assert.deepStrictEqual(await put('/tactics', duplicate), { status: 400, body: { error: 'BAD_TACTICS' } });

  const mismatch = structuredClone(body);
  mismatch.outOfPossession.slots[0].playerId = before.players.find((p) => p.available && p.position !== 'GK'
    && !slots.some((slot) => slot.playerId === p.id)).id;
  assert.deepStrictEqual(await put('/tactics', mismatch), { status: 400, body: { error: 'BAD_TACTICS' } });

  const unavailablePlayer = slots.find((slot) => slot.slotId !== 'GK').playerId;
  await q('UPDATE players SET suspended_matches=1 WHERE id=$1', [unavailablePlayer]);
  assert.deepStrictEqual(await put('/tactics', body), { status: 409, body: { error: 'PLAYER_UNAVAILABLE' } });
  await q('UPDATE players SET suspended_matches=0 WHERE id=$1', [unavailablePlayer]);
});

test('league, cup and results during a season', async () => {
  seasonId = await createSeason(pool, 2041, 1);
  await scheduleLeagues(pool, seasonId, 'ASIA');
  await drawCupRound(pool, seasonId, 'ASIA');

  let league = (await get('/league')).body;
  assert.deepStrictEqual([league.league.divisionName, league.table.length], ['Terra', 14]);
  assert.strictEqual(league.table.filter((r) => r.isYou).length, 1);
  assert.deepStrictEqual(league.table.map((r) => r.zone).filter(Boolean), ['PROMOTION', 'PROMOTION', 'PLAYOFF']);
  const next = (await get('/fixtures')).body.fixtures[0];
  assert.ok(['home', 'away'].includes(next.side));

  let cup = (await get('/cup')).body;
  assert.deepStrictEqual([cup.totalRounds, cup.rounds.length, cup.rounds[0].ties.length], [4, 1, 6]);
  assert.ok(cup.rounds[0].ties.every((t) => t.score === null && t.winnerClubId === null));

  assert.deepStrictEqual((await runDue(pool, at('2041-01-03T23:59:00'))).failed, []);
  clock = at('2041-01-03T23:59:00');
  league = (await get('/league')).body;
  const mine = league.table.find((r) => r.isYou);
  assert.strictEqual(mine.played, 3);
  cup = (await get('/cup')).body;
  assert.strictEqual(cup.rounds[0].ties.every((t) => t.score && t.winnerClubId), true);

  const { results } = (await get('/results')).body;
  assert.strictEqual(results.filter((r) => r.competition === 'LEAGUE').length, 3);
  for (const r of results) {
    assert.ok(['W', 'D', 'L'].includes(r.outcome));
    assert.ok(r.rewards.xp >= 0 && r.rewards.matchCr >= 0);
  }
  const dataHub = (await get(`/matches/${results[0].fixtureId}/data-hub`)).body.dataHub;
  assert.ok(dataHub.players.length > 0);
  assert.deepStrictEqual([dataHub.zoneColumns, dataHub.zoneRows], [5, 4]);
  assert.ok(dataHub.players.some((player) => player.inPossession.samples + player.outOfPossession.samples > 0));
  assert.ok(Array.isArray(dataHub.passing) && Array.isArray(dataHub.losses));
  const summary = (await get('/competitions')).body;
  assert.deepStrictEqual(summary.league, { rank: mine.rank, divisionName: 'Terra' });
});

test('a match in progress shows no score on the read routes', async () => {
  // any cup tie in the continent for /cup; one of our own league matches for /results
  const [{ id: cupId }] = await q("SELECT id FROM fixtures WHERE competition='LOC_CUP' AND status='FINISHED' LIMIT 1");
  const [{ id: ownId }] = await q(
    `SELECT f.id FROM fixtures f JOIN clubs c ON c.id IN (f.home_club_id, f.away_club_id)
      WHERE c.user_id=$1 AND f.status='FINISHED' AND f.competition='LEAGUE' LIMIT 1`, [me.userId]);
  await q("UPDATE fixtures SET status='LIVE' WHERE id IN ($1,$2)", [cupId, ownId]);
  const tie = (await get('/cup')).body.rounds[0].ties.find((t) => t.fixtureId === String(cupId));
  assert.deepStrictEqual([tie.status, tie.score, tie.penalties, tie.winnerClubId], ['LIVE', null, null, null]);
  assert.ok(!(await get('/results')).body.results.some((r) => r.fixtureId === String(ownId)));
  await q("UPDATE fixtures SET status='FINISHED' WHERE id IN ($1,$2)", [cupId, ownId]);
});

test('/ulc: six groups of four, then the knockout; unfinished matches do not count', async () => {
  // 24 Apex managers, four per continent, ranked in an earlier settled season
  const previous = await createSeason(pool, 2040, 13);
  await q('UPDATE seasons SET settled_at_utc=now() WHERE id=$1', [previous]);
  const continents = ['OCEANIA', 'ASIA', 'AFRICA', 'EUROPE', 'SOUTH_AMERICA', 'NORTH_AMERICA'];
  for (const continent of continents) {
    const [{ id: league }] = await q(
      "INSERT INTO leagues(season_id, continent, division, group_no) VALUES ($1,$2,'DIV_APEX',1) RETURNING id", [previous, continent]);
    for (let rank = 1; rank <= 4; rank++) {
      const name = `apex_${continent}_${rank}`;
      const [{ id: userId }] = await q('INSERT INTO users(username) VALUES ($1) RETURNING id', [name]);
      const [{ id: clubId }] = await q(
        "INSERT INTO clubs(user_id, name, continent, current_division) VALUES ($1,$2,$3,'DIV_APEX') RETURNING id", [userId, name, continent]);
      await seedClub(pool, clubId);
      await q('INSERT INTO league_entries(league_id, season_id, continent, club_id, slot) VALUES ($1,$2,$3,$4,$5)',
        [league, previous, continent, clubId, rank]);
      await q(
        `INSERT INTO season_results(season_id, club_id, rank, division_from, division_to, prize_cr)
         VALUES ($1,$2,$3,'DIV_APEX','DIV_APEX',0)`, [previous, clubId, rank]);
    }
  }
  assert.strictEqual(await drawUlc(pool, seasonId), 24);

  let ulc = (await get('/ulc')).body;
  assert.deepStrictEqual([ulc.held, ulc.qualified, ulc.groups.length, ulc.knockout.length], [true, false, 6, 0]);
  assert.ok(ulc.groups.every((g) => g.table.length === 4 && g.matches.length === 6 && g.table.every((r) => r.played === 0)));

  // a match in progress has a saved row at 0-0 and must not count as a draw
  const live = ulc.groups[0].matches[0].fixtureId;
  await q(`INSERT INTO matches(fixture_id, seed, engine_version, config_version, setup) VALUES ($1,'\\x00','t','t','{}')`, [live]);
  await q("UPDATE fixtures SET status='LIVE' WHERE id=$1", [live]);
  ulc = (await get('/ulc')).body;
  assert.ok(ulc.groups[0].table.every((r) => r.played === 0 && r.points === 0));
});
