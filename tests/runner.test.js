'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createSeason, scheduleLeagues, drawCupRound, cupDay } = require('../server/src/schedule');
const { runDue, replayFixture, leagueTable, prepareFixture, recordInjuries } = require('../server/src/runner');
const { transaction } = require('../server/src/db');
const { seedClub } = require('../server/src/squad');
const { pickLineup } = require('../engine/lineup');
const { config } = require('../shared/rules');
const { defaultRole } = require('../shared/tactics');
const { createTestPool } = require('./support/pool');

// Uses OCEANIA only, so it does not collide with the other test files.
let pool, seasonId, leagueId, clubId;
const q = async (sql, params) => (await pool.query(sql, params)).rows;
const count = async (sql, params) => Number((await q(`SELECT count(*) AS n FROM ${sql}`, params))[0].n);
// matchday d of this season at the given UTC time
const day = (d, time = '23:00') => {
  const [h, m] = time.split(':').map(Number);
  return new Date(Date.UTC(2027, 0, 28 + d, h, m));
};

test.before(async () => {
  pool = createTestPool();
  clubId = (await q("INSERT INTO clubs(name, continent) VALUES ('Runner FC','OCEANIA') RETURNING id"))[0].id;
  await seedClub(pool, clubId);
  seasonId = await createSeason(pool, 2027, 2); // starts 29 January 2027
  assert.strictEqual(await scheduleLeagues(pool, seasonId, 'OCEANIA'), 1);
  assert.strictEqual(await drawCupRound(pool, seasonId, 'OCEANIA'), 6); // 14 clubs: 2 byes
  leagueId = (await q('SELECT id FROM leagues WHERE season_id=$1', [seasonId]))[0].id;
});
test.after(async () => { await pool.end(); });

test('schedule: 14 clubs, 26 matchdays, every ordered pair once; reruns are refused', async () => {
  assert.strictEqual(await count('league_entries WHERE league_id=$1', [leagueId]), 14);
  assert.strictEqual(await count("fixtures WHERE league_id=$1", [leagueId]), 182);
  const pairs = await count('(SELECT DISTINCT home_club_id, away_club_id FROM fixtures WHERE league_id=$1) x', [leagueId]);
  assert.strictEqual(pairs, 182);
  assert.strictEqual(await count("fixtures WHERE league_id=$1 AND (home_club_id=$2 OR away_club_id=$2)", [leagueId, clubId]), 26);
  await assert.rejects(scheduleLeagues(pool, seasonId, 'OCEANIA'));
  assert.strictEqual(await drawCupRound(pool, seasonId, 'OCEANIA'), 0); // round not finished
});

test('a hurt player misses the next matches, his manager is told once, and bots bring their own plan', async () => {
  const [f] = await q(`SELECT * FROM fixtures WHERE home_club_id=$1 AND competition='LEAGUE' ORDER BY kickoff_utc LIMIT 1`, [clubId]);
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    await db.query('SAVEPOINT before');
    const setup = await prepareFixture(db, f, f.kickoff_utc);
    await db.query('ROLLBACK TO before'); // as if not started
    assert.deepStrictEqual(setup.home.orders, config.assistant.bots); // nobody owns Runner FC
    const id = setup.home.starters[3].id, result = { events: [{ type: 'INJURY', side: 'home', playerId: id }] };
    await recordInjuries(db, f, { home: clubId, away: f.away_club_id }, result);
    const [p] = (await db.query('SELECT injured_until_utc AS until FROM players WHERE id=$1', [id])).rows;
    const hours = (p.until - f.kickoff_utc) / 3600000;
    assert.ok([36, 60, 84].includes(hours), String(hours));
    const tomorrow = await prepareFixture(db, { ...f, kickoff_utc: new Date(f.kickoff_utc.getTime() + 86400000) }, f.kickoff_utc);
    assert.ok(![...tomorrow.home.starters, ...tomorrow.home.bench].some((x) => x.id === id));
  } finally { await db.query('ROLLBACK'); db.release(); }
});

test('runner snapshots dual-phase shapes, player roles, staff ratings and instructions', async () => {
  const [fixture] = await q(
    `SELECT id, competition, home_club_id, away_club_id, kickoff_utc
       FROM fixtures WHERE (home_club_id=$1 OR away_club_id=$1) AND status='SCHEDULED'
       ORDER BY kickoff_utc LIMIT 1`, [clubId]);
  const squad = await q('SELECT id, position, ovr FROM players WHERE club_id=$1', [clubId]);
  const lineup = pickLineup(squad, '5-4-1');
  const defensive = pickLineup(lineup.starters, '4-2-3-1');
  const winger = lineup.starters.find((player) => player.position === 'W');
  const oopWinger = defensive.starters.find((player) => player.id === winger.id);
  const playerTactics = {
    [winger.id]: {
      ipRoleId: 'INSIDE_FORWARD',
      oopRoleId: oopWinger.slotPosition === 'W' ? 'TRACKING_WINGER' : defaultRole('OOP', oopWinger.slotPosition),
      instructions: [],
    },
  };
  const oppositionInstructions = [{ targetPosition: 'ST', instructionId: 'ALWAYS_PRESS' }];
  const setPiecePlan = {
    attackingCorner: ['CREATOR', 'AERIAL_THREAT', 'EDGE_OF_BOX', 'STAY_BACK'],
    defendingCorner: ['STAY_BACK', 'AERIAL_THREAT', 'EDGE_OF_BOX', 'CREATOR'],
    cornerTaker: 'EDGE_OF_BOX',
    freeKickTaker: 'CREATOR',
    penaltyTaker: 'EDGE_OF_BOX',
  };
  const captainPriority = lineup.starters.slice(1, 5).map((player) => player.id);
  const slots = lineup.starters.map((p, index) => ({
    slot_id: p.slot,
    player_id: p.id,
    x: index === 1 ? 32 : p.x,
    y: index === 1 ? 8 : p.y,
    phase: 'IP',
  })).concat(defensive.starters.map((p, index) => ({
    slot_id: p.slot,
    player_id: p.id,
    x: index === 1 ? 22 : p.x,
    y: index === 1 ? 13 : p.y,
    phase: 'OOP',
  })));
  let setup;
  await transaction(pool, async (db) => {
    await db.query(
      `INSERT INTO club_tactic_slots(club_id, slot_index, formation_ip_id, formation_oop_id, style_id, is_primary, instructions,
         player_tactics, opposition_instructions, set_piece_plan, captain_priority)
       VALUES ($1, 2, '5-4-1', '4-2-3-1', 'LOW_BLOCK', TRUE,
         '{"inPossession":{"passingStyle":"DIRECT","finalThird":["WHIPPED_CROSSES"]},"outOfPossession":{"offsideTrap":true}}',
         $2::jsonb, $3::jsonb, $4::jsonb, $5::jsonb)`,
      [clubId, JSON.stringify(playerTactics), JSON.stringify(oppositionInstructions),
        JSON.stringify(setPiecePlan), JSON.stringify(captainPriority)]);
    await db.query(
      `INSERT INTO club_lineup_slots(club_id, slot_index, phase, slot_id, player_id, x, y)
       SELECT $1, 2, phase, slot_id, player_id, x, y
         FROM jsonb_to_recordset($2::jsonb) AS r(phase varchar(3), slot_id text, player_id uuid, x numeric, y numeric)`,
      [clubId, JSON.stringify(slots)]);
    const prepared = await prepareFixture(db, fixture, fixture.kickoff_utc);
    setup = prepared[fixture.home_club_id === clubId ? 'home' : 'away'];
    await db.query('DELETE FROM match_lineups WHERE fixture_id=$1', [fixture.id]);
    await db.query('DELETE FROM matches WHERE fixture_id=$1', [fixture.id]);
    await db.query('DELETE FROM club_tactic_slots WHERE club_id=$1', [clubId]);
  });
  assert.deepStrictEqual([
    setup.tactics.slotIndex,
    setup.tactics.inPossession.formationId,
    setup.tactics.outOfPossession.formationId,
    setup.tactics.styleId,
  ], [2, '5-4-1', '4-2-3-1', 'LOW_BLOCK']);
  assert.deepStrictEqual([
    setup.starters[1].slot,
    Number(setup.starters[1].ip.x),
    Number(setup.starters[1].ip.y),
    Number(setup.starters[1].oop.x),
    Number(setup.starters[1].oop.y),
  ], [
    slots[1].slot_id, 32, 8,
    22, 13,
  ]);
  assert.strictEqual(setup.starters[1].familiarityPenaltyPct, 0);
  assert.strictEqual(setup.tactics.style.modifiers.lineShift, -3);
  assert.strictEqual(setup.tactics.instructions.inPossession.finalThird[0], 'WHIPPED_CROSSES');
  assert.strictEqual(setup.tactics.instructions.outOfPossession.offsideTrap, true);
  assert.strictEqual(setup.tactics.inPossession.slots.length, 11);
  assert.strictEqual(setup.tactics.outOfPossession.slots.length, 11);
  assert.deepStrictEqual([
    setup.tactics.playerTactics.find((player) => player.playerId === winger.id).ipRoleId,
    setup.tactics.playerTactics.find((player) => player.playerId === winger.id).oopRoleId,
  ], ['INSIDE_FORWARD', playerTactics[winger.id].oopRoleId]);
  assert.strictEqual(setup.tactics.staffContributions.firstTeamCoach.tier, 1);
  assert.strictEqual(setup.tactics.nextMatchInfo.preparationModifier, 1.006);
  assert.strictEqual(setup.tactics.pillars.nextMatchInfo, 20);
  assert.deepStrictEqual(setup.tactics.oppositionInstructions, oppositionInstructions);
  assert.deepStrictEqual(setup.tactics.setPiecePlan, setPiecePlan);
  assert.deepStrictEqual(setup.tactics.captainPriority, captainPriority);
  assert.strictEqual(setup.starters.find((player) => player.id === winger.id).oop.position, oopWinger.slotPosition);
  assert.ok(['LEFT', 'RIGHT'].includes(setup.starters.find((player) => player.id === winger.id).preferredFoot));
  assert.strictEqual(config.match.engineVersion, '0.22.0');
});

test('nothing runs before kickoff', async () => {
  assert.deepStrictEqual(await runDue(pool, day(1, '08:29')), { played: [], failed: [] });
});

test('matchday 1: two runners in parallel play each fixture exactly once', async () => {
  const [a, b] = await Promise.all([runDue(pool, day(1)), runDue(pool, day(1))]);
  assert.deepStrictEqual([...a.failed, ...b.failed], []);
  assert.strictEqual(a.played.length + b.played.length, 7);
  assert.strictEqual(new Set([...a.played, ...b.played].map(String)).size, 7);
  assert.strictEqual((await leagueTable(pool, leagueId)).reduce((s, r) => s + r.wins + r.draws + r.losses, 0), 14);
});

test('saved match has lineups, data hub and partnerships, replays exactly, and moved morale', async () => {
  const [m] = await q(
    `SELECT f.id, f.home_club_id, f.away_club_id, m.home_goals, m.away_goals, m.data_hub
      FROM fixtures f JOIN matches m ON m.fixture_id=f.id
      WHERE f.home_club_id=$1 OR f.away_club_id=$1`, [clubId]);
  const replayed = await replayFixture(pool, m.id);
  assert.deepStrictEqual(replayed.score, { home: m.home_goals, away: m.away_goals });
  assert.deepStrictEqual(m.data_hub, replayed.dataHub);
  assert.ok(m.data_hub.players.length > 0);
  assert.ok(m.data_hub.players.some((player) => player.inPossession.samples + player.outOfPossession.samples > 0));
  assert.ok(await count('club_player_partnerships WHERE club_id=$1', [clubId]) > 0);
  const saved = await q('SELECT tick, event_type FROM match_events WHERE fixture_id=$1 ORDER BY seq', [m.id]);
  assert.deepStrictEqual(saved.map((e) => [e.tick, e.event_type]), replayed.events.map((e) => [e.tick, e.type]));
  assert.strictEqual(await count('match_lineups WHERE fixture_id=$1', [m.id]), 40);

  const mine = m.home_club_id === clubId ? m.home_goals - m.away_goals : m.away_goals - m.home_goals;
  const expected = mine > 0 ? 56 : mine < 0 ? 44 : 51; // no user, so no stand bonus
  const morale = await q(
    `SELECT p.morale, l.player_id IS NOT NULL AS picked FROM players p
       LEFT JOIN match_lineups l ON l.player_id=p.id AND l.fixture_id=$2 WHERE p.club_id=$1`, [clubId, m.id]);
  assert.strictEqual(morale.length, 25);
  for (const p of morale) assert.strictEqual(Number(p.morale), p.picked ? expected : 49);
});

test('a club that cannot field a team is reported and does not block the others', async () => {
  const [f] = await q(
    `SELECT id, home_club_id FROM fixtures WHERE league_id=$1 AND matchday=2 AND home_club_id<>$2 AND away_club_id<>$2 LIMIT 1`, [leagueId, clubId]);
  await q('UPDATE players SET suspended_matches=1 WHERE club_id=$1', [f.home_club_id]);
  const r = await runDue(pool, day(4, '09:00'));
  // only that club's own fixtures fail; every other match through day 4 is still played
  assert.ok(r.failed.length >= 1 && r.failed.some((x) => String(x.id) === String(f.id)));
  assert.strictEqual(await count(
    `fixtures WHERE season_id=$1 AND status='SCHEDULED' AND kickoff_utc <= $2 AND home_club_id<>$3 AND away_club_id<>$3`,
    [seasonId, day(4, '09:00').toISOString(), f.home_club_id]), 0);
  assert.strictEqual(await count('matches WHERE fixture_id=$1', [f.id]), 0);
  await q('UPDATE players SET suspended_matches=0 WHERE club_id=$1', [f.home_club_id]);
});

test('full season: every league match is played and the cup produces one winner', async () => {
  const r = await runDue(pool, day(28));
  assert.deepStrictEqual(r.failed, []);
  assert.strictEqual(await count("fixtures WHERE season_id=$1 AND status<>'FINISHED'", [seasonId]), 0);
  for (const row of await leagueTable(pool, leagueId)) {
    assert.strictEqual(row.wins + row.draws + row.losses, 26);
    assert.strictEqual(row.points, row.wins * 3 + row.draws);
  }
  const cup = await q("SELECT f.matchday, m.winner_club_id FROM fixtures f JOIN matches m ON m.fixture_id=f.id WHERE f.season_id=$1 AND f.competition='LOC_CUP'", [seasonId]);
  assert.strictEqual(cup.length, 13);
  assert.ok(cup.every((f) => f.winner_club_id));
  assert.deepStrictEqual([...new Set(cup.map((f) => f.matchday))].sort((a, b) => a - b), [1, 2, 3, 4].map((n) => cupDay(n, 4)));
});
