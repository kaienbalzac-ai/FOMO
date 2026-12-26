'use strict';
// Ultimate League of Champions: qualification, groups, knockout. Knockout prizes are paid in rewards.js.
const { config } = require('../../shared/rules');
const { transaction } = require('./db');
const { creditClub } = require('./progression');
const { shuffle, kickoff, insertFixture, doubleRoundRobin } = require('./schedule');

const U = config.ulc;
const STAGE = { 16: 'R16', 8: 'QF', 4: 'SF', 2: 'FINAL' };
// Bracket order by seed: neighbouring ties meet in the next round
const BRACKET = { 8: [1, 8, 4, 5, 2, 7, 3, 6], 16: [1, 16, 8, 9, 4, 13, 5, 12, 2, 15, 7, 10, 3, 14, 6, 11] };
const lock = (db, seasonId) => db.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`ulc:${seasonId}`]);
const startOf = async (db, seasonId) => (await db.query('SELECT starts_utc FROM seasons WHERE id=$1', [seasonId])).rows[0].starts_utc;

async function addTie(db, seasonId, starts, { stage, slot, matchday, home, away }) {
  const time = stage === 'FINAL' ? U.finalKickoffUtc : U.kickoffUtc;
  const id = await insertFixture(db, { seasonId, competition: 'ULC', matchday, home, away, kickoffUtc: kickoff(starts, matchday, time) });
  await db.query('INSERT INTO ulc_fixtures(fixture_id, season_id, stage, slot) VALUES ($1,$2,$3,$4)', [id, seasonId, stage, slot]);
}

// Creates one knockout round. `clubs` is in bracket order; the first of each pair hosts.
async function knockoutRound(db, seasonId, starts, clubs) {
  const matchday = U.matchDays[U.matchDays.length - Math.log2(clubs.length)];
  for (let i = 0; i < clubs.length; i += 2) {
    await addTie(db, seasonId, starts, { stage: STAGE[clubs.length], slot: i / 2, matchday, home: clubs[i], away: clubs[i + 1] });
  }
}

// Top four human Apex managers of each continent in the season before, best first.
async function qualifiers(db, seasonId) {
  const { rows } = await db.query(
    `SELECT r.club_id, c.continent FROM season_results r
       JOIN clubs c ON c.id = r.club_id
       JOIN league_entries e ON e.season_id = r.season_id AND e.club_id = r.club_id
      WHERE r.division_from = 'DIV_APEX' AND c.user_id IS NOT NULL AND r.season_id =
        (SELECT p.id FROM seasons p, seasons s WHERE s.id = $1 AND p.starts_utc < s.starts_utc AND p.settled_at_utc IS NOT NULL
          ORDER BY p.starts_utc DESC LIMIT 1)
      ORDER BY r.rank, e.points DESC, e.goals_for - e.goals_against DESC, e.goals_for DESC, r.club_id`, [seasonId]);
  const taken = {};
  return rows.filter((q) => (taken[q.continent] = (taken[q.continent] ?? 0) + 1) <= 4);
}

// One club from each seeded pot per group, never two from the same continent.
// 24 entrants means exactly four per continent, so a valid draw always exists.
function drawGroups(clubs) {
  const groups = Array.from({ length: 6 }, () => []);
  const queue = [0, 1, 2, 3].flatMap((p) => shuffle(clubs.slice(p * 6, p * 6 + 6)).map((club) => ({ club, pot: p })));
  const place = (i) => {
    if (i === queue.length) return true;
    const { club, pot } = queue[i];
    for (const g of shuffle(groups)) {
      if (g.length !== pot || g.some((c) => c.continent === club.continent)) continue;
      g.push(club);
      if (place(i + 1)) return true;
      g.pop();
    }
    return false;
  };
  if (!place(0)) throw new Error('no valid ULC group draw');
  return groups;
}

// Draws the season's ULC once. 24 clubs: groups. 16-23: knockout of 16. 8-15: of 8. Fewer: not held.
function drawUlc(pool, seasonId) {
  return transaction(pool, async (db) => {
    await lock(db, seasonId);
    if ((await db.query('SELECT 1 FROM ulc_entries WHERE season_id=$1 LIMIT 1', [seasonId])).rows.length) return 0;
    const all = await qualifiers(db, seasonId);
    const size = [24, 16, 8].find((n) => all.length >= n);
    if (!size) return 0;
    const clubs = all.slice(0, size).map((c, i) => ({ ...c, seed: i + 1 }));
    const starts = await startOf(db, seasonId);
    const groups = size === 24 ? drawGroups(clubs) : [];
    for (const c of clubs) {
      const g = groups.findIndex((members) => members.includes(c));
      await db.query('INSERT INTO ulc_entries(season_id, club_id, seed, group_no) VALUES ($1,$2,$3,$4)',
        [seasonId, c.club_id, c.seed, g < 0 ? null : g + 1]);
    }
    if (size < 24) await knockoutRound(db, seasonId, starts, BRACKET[size].map((s) => clubs[s - 1].club_id));
    for (const [g, members] of groups.entries()) {
      const rounds = doubleRoundRobin(members.map((c) => c.club_id)).slice(0, 3); // meet once
      for (const [r, round] of rounds.entries()) {
        for (const [i, [home, away]] of round.entries()) {
          await addTie(db, seasonId, starts, { stage: 'GROUP', slot: (g * 3 + r) * 2 + i, matchday: U.matchDays[r], home, away });
        }
      }
    }
    return size;
  });
}

const better = (a, b) => b.points - a.points || b.gd - a.gd || b.gf - a.gf || a.seed - b.seed;

async function groupTables(db, seasonId) {
  const entries = (await db.query('SELECT club_id, seed, group_no FROM ulc_entries WHERE season_id=$1 AND group_no IS NOT NULL', [seasonId])).rows;
  const row = new Map(entries.map((e) => [e.club_id, { ...e, played: 0, points: 0, gd: 0, gf: 0 }]));
  const results = (await db.query(
    `SELECT f.home_club_id, f.away_club_id, m.home_goals, m.away_goals FROM ulc_fixtures u
       JOIN fixtures f ON f.id = u.fixture_id JOIN matches m ON m.fixture_id = f.id
      WHERE u.season_id=$1 AND u.stage='GROUP' AND f.status='FINISHED'`, [seasonId])).rows;
  for (const r of results) {
    for (const [id, gf, ga] of [[r.home_club_id, r.home_goals, r.away_goals], [r.away_club_id, r.away_goals, r.home_goals]]) {
      const t = row.get(id);
      t.played += 1;
      t.points += gf > ga ? config.pyramid.points.win : gf === ga ? config.pyramid.points.draw : 0;
      t.gd += gf - ga;
      t.gf += gf;
    }
  }
  return [1, 2, 3, 4, 5, 6].map((g) => [...row.values()].filter((t) => t.group_no === g).sort(better));
}

// Six winners and the two best runners-up, without rematching a group pair in the quarter-finals.
async function closeGroups(db, seasonId) {
  const tables = await groupTables(db, seasonId);
  const winners = tables.map((t) => t[0]).sort(better);
  const runners = tables.map((t) => t[1]).sort(better).slice(0, 2);
  const seeds = [...winners, ...runners];
  if (seeds[0].group_no === seeds[7].group_no || seeds[1].group_no === seeds[6].group_no) [seeds[6], seeds[7]] = [seeds[7], seeds[6]];

  const through = new Set(seeds.map((s) => s.club_id));
  const out = tables.flat().filter((t) => !through.has(t.club_id)).map((t) => t.club_id);
  const owners = (await db.query(
    `SELECT c.id AS club_id, c.user_id FROM clubs c JOIN ulc_entries e ON e.club_id = c.id
      WHERE e.season_id=$1 AND c.user_id IS NOT NULL ORDER BY c.user_id`, [seasonId])).rows.filter((o) => out.includes(o.club_id));
  for (const o of owners) await db.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [o.user_id]);
  for (const o of owners) {
    await creditClub(db, o.user_id, U.prizesCr.groupExit, 'ULC_PRIZE');
    await db.query('UPDATE ulc_entries SET exit_prize_cr=$3 WHERE season_id=$1 AND club_id=$2', [seasonId, o.club_id, U.prizesCr.groupExit]);
  }
  await knockoutRound(db, seasonId, await startOf(db, seasonId), BRACKET[8].map((s) => seeds[s - 1].club_id));
}

// Creates the next stage once the current one is finished. Safe to call repeatedly.
function advanceUlc(pool, seasonId) {
  return transaction(pool, async (db) => {
    await lock(db, seasonId);
    const ties = (await db.query(
      `SELECT u.stage, u.slot, f.status, m.winner_club_id FROM ulc_fixtures u
         JOIN fixtures f ON f.id = u.fixture_id LEFT JOIN matches m ON m.fixture_id = f.id
        WHERE u.season_id=$1 ORDER BY f.matchday, u.slot`, [seasonId])).rows;
    if (!ties.length) return false;
    const stage = ties[ties.length - 1].stage;
    const current = ties.filter((t) => t.stage === stage);
    if (stage === 'FINAL' || current.some((t) => t.status !== 'FINISHED')) return false;
    if (stage === 'GROUP') await closeGroups(db, seasonId);
    else await knockoutRound(db, seasonId, await startOf(db, seasonId), current.map((t) => t.winner_club_id));
    return true;
  });
}

module.exports = { drawUlc, advanceUlc, groupTables };
