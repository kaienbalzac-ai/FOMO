'use strict';
// Read-only data for the app screens. Nothing here writes, locks or exposes hidden attributes.
const { config, utcDate, daysBetween, seasonDay, xpForLevel } = require('../../shared/rules');
const { pickLineup, SHAPE } = require('../../engine/lineup');
const { dailyDrift } = require('../../engine/morale');
const { leagueTable } = require('./runner');
const { groupTables } = require('./ulc');

const DIVISIONS = config.pyramid.divisions; // Apex first
const PLAYOFFS = config.pyramid.playoffs;

const grade = (value) => Object.entries(config.grades).find(([, min]) => value >= min)[0];
const rows = async (db, sql, params) => (await db.query(sql, params)).rows;
const myClub = async (db, userId) => (await rows(db, 'SELECT id, name, continent, current_division FROM clubs WHERE user_id=$1', [userId]))[0];

// Home: club name, XP needed, claim and streak status
async function homeStatus(db, userId, now) {
  const [u] = await rows(db,
    `SELECT u.level, u.streak_count, u.last_streak_date::text AS last_date, u.freezes_earned + u.freezes_bought AS freezes,
            u.discord_id IS NOT NULL AS discord, c.name AS club_name
       FROM users u JOIN clubs c ON c.user_id = u.id WHERE u.id=$1`, [userId]);
  const today = utcDate(now);
  const gap = u.last_date ? daysBetween(u.last_date, today) : null;
  const claimedToday = gap === 0;
  let streakStatus = 'NONE';
  if (claimedToday) streakStatus = 'CLAIMED';
  else if (gap === 1) streakStatus = 'DUE';
  else if (gap === config.streak.maxGapDaysCoveredByFreeze && u.freezes > 0) streakStatus = 'FREEZE_WILL_COVER';
  else if (gap !== null) streakStatus = 'BROKEN';

  const day = seasonDay(now);
  const { milestones, standardChooseOne } = config.dailyTrack;
  const ahead = day === null ? undefined : Object.keys(milestones).map(Number).find((d) => d > day);
  return {
    clubName: u.club_name,
    xpForNextLevel: u.level >= config.xp.maxLevel ? null : xpForLevel(u.level),
    daily: {
      claimedToday,
      streakStatus,
      seasonDay: day,
      baseXp: config.xp.dailyLogin,
      discordXp: u.discord ? config.xp.dailyDiscord : 0,
      fixedReward: day === null ? null : milestones[day] ?? null,
      choices: day === null || milestones[day] ? null : standardChooseOne,
      nextMilestone: ahead ? { day: ahead, reward: milestones[ahead] } : null,
      nextResetUtc: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)).toISOString(),
    },
  };
}

// Morale as it would be on `date`, after the daily pull toward neutral
function moraleOn(value, from, date) {
  let morale = Number(value);
  for (let d = from ? daysBetween(from, date) : 0; d > 0; d--) morale = dailyDrift(morale);
  return Math.round(morale * 10) / 10;
}

async function squadView(db, userId, now) {
  const players = await rows(db,
    `SELECT p.id, p.name, p.position, p.ovr, p.potential, p.attributes, p.avatar, p.morale, p.energy,
            p.morale_date::text AS morale_date, p.injured_until_utc, p.suspended_matches,
            t.task_type AS active_task, t.finishes_at AS task_finishes_at
       FROM players p JOIN clubs c ON c.id = p.club_id
       LEFT JOIN LATERAL (
         SELECT task_type, finishes_at FROM player_tasks
          WHERE player_id=p.id AND status='IN_PROGRESS' AND finishes_at > $2
          ORDER BY started_at DESC LIMIT 1
       ) t ON TRUE
      WHERE c.user_id=$1 ORDER BY p.ovr DESC, p.name`, [userId, now.toISOString()]);
  const today = utcDate(now);
  return players.map(({ morale_date: from, injured_until_utc: injured, suspended_matches: banned,
    active_task: activeTask, task_finishes_at: taskFinishesAt, ...p }) => {
    const injuredUntilUtc = injured && injured > now ? injured.toISOString() : null;
    return {
      ...p,
      grade: grade(p.ovr),
      attributeGrades: Object.fromEntries(Object.entries(p.attributes).map(([k, v]) => [k, grade(v)])),
      morale: moraleOn(p.morale, from, today),
      activeTask,
      taskFinishesAt: taskFinishesAt?.toISOString() ?? null,
      injuredUntilUtc,
      suspendedMatches: banned,
      available: !injuredUntilUtc && banned === 0,
    };
  });
}

// The team the server would field for the next match
async function lineupView(db, userId, now) {
  const club = await myClub(db, userId);
  const [next] = await rows(db,
    `SELECT kickoff_utc FROM fixtures WHERE (home_club_id=$1 OR away_club_id=$1) AND status='SCHEDULED'
      ORDER BY kickoff_utc LIMIT 1`, [club.id]);
  const players = await rows(db,
    `SELECT id, name, position, ovr, (suspended_matches > 0 OR COALESCE(injured_until_utc > $2, FALSE)) AS unavailable
       FROM players WHERE club_id=$1`, [club.id, (next?.kickoff_utc ?? now).toISOString()]);
  const show = ({ unavailable, ...p }) => ({ ...p, grade: grade(p.ovr) });
  const base = { formation: '4-3-3', automatic: true, pitch: { length: 105, width: 68 } };
  let picked;
  try { picked = pickLineup(players); } catch { return { ...base, starters: [], bench: [], problem: 'NOT_ENOUGH_ELIGIBLE' }; }
  return {
    ...base,
    starters: picked.starters.map((p, i) => ({ ...show(p), slot: SHAPE[i][0], x: SHAPE[i][1], y: SHAPE[i][2] })),
    bench: picked.bench.map(show),
    problem: null,
  };
}

// The club's running season, or its next one if it has not started yet
async function myLeague(db, clubId, now) {
  return (await rows(db,
    `SELECT l.id, l.season_id, l.continent, l.division, l.group_no, s.year, s.number
       FROM league_entries e JOIN leagues l ON l.id = e.league_id JOIN seasons s ON s.id = l.season_id
      WHERE e.club_id=$1
      ORDER BY (s.starts_utc <= $2::timestamptz) DESC,
               CASE WHEN s.starts_utc <= $2::timestamptz THEN s.starts_utc END DESC, s.starts_utc
      LIMIT 1`, [clubId, now.toISOString()]))[0];
}

function zoneOf(divisionIndex, rank) {
  const d = DIVISIONS[divisionIndex];
  if (d.autoPromoteRanks.includes(rank)) return 'PROMOTION';
  if (d.autoRelegateRanks.includes(rank)) return 'RELEGATION';
  if (PLAYOFFS.enabled && divisionIndex < DIVISIONS.length - 1 && rank === PLAYOFFS.upperRank) return 'PLAYOFF';
  if (PLAYOFFS.enabled && divisionIndex > 0 && rank === PLAYOFFS.lowerRank) return 'PLAYOFF';
  return null;
}

async function leagueView(db, userId, now) {
  const club = await myClub(db, userId);
  const league = await myLeague(db, club.id, now);
  if (!league) return { league: null, table: [] };
  const info = new Map((await rows(db,
    `SELECT c.id, c.name, c.user_id IS NULL AS bot FROM clubs c JOIN league_entries e ON e.club_id = c.id
      WHERE e.league_id=$1`, [league.id])).map((c) => [c.id, c]));
  const tier = DIVISIONS.findIndex((d) => d.id === league.division);
  let ulcPlaces = tier === 0 ? 4 : 0; // only human managers qualify
  const table = (await leagueTable(db, league.id)).map((r, i) => {
    const c = info.get(r.club_id);
    let zone = zoneOf(tier, i + 1);
    if (!zone && ulcPlaces > 0 && !c.bot) { zone = 'ULC'; ulcPlaces -= 1; }
    return {
      rank: i + 1, clubId: r.club_id, name: c.name, isYou: r.club_id === club.id, isBot: c.bot,
      played: r.wins + r.draws + r.losses, wins: r.wins, draws: r.draws, losses: r.losses,
      goalsFor: r.goals_for, goalsAgainst: r.goals_against, goalDifference: r.goals_for - r.goals_against,
      points: r.points, zone,
    };
  });
  return {
    league: {
      season: { year: league.year, number: league.number }, continent: league.continent,
      division: league.division, divisionName: DIVISIONS[tier].name, group: league.group_no,
    },
    table,
  };
}

// Scores appear only once a match is finished: a live match is watched, not read here.
const TIE_COLUMNS = `f.id, f.matchday, f.kickoff_utc, f.status, f.home_club_id, f.away_club_id, h.name AS home_name, a.name AS away_name,
  m.home_goals, m.away_goals, m.home_pens, m.away_pens, m.winner_club_id`;
const TIE_JOINS = `JOIN clubs h ON h.id = f.home_club_id JOIN clubs a ON a.id = f.away_club_id
  LEFT JOIN matches m ON m.fixture_id = f.id`;

function tie(r, clubId, divisions) {
  const done = r.status === 'FINISHED';
  const side = (id, name) => ({ clubId: id, name, isYou: id === clubId, ...(divisions && { division: divisions.get(id) }) });
  return {
    fixtureId: String(r.id), matchday: r.matchday, kickoffUtc: r.kickoff_utc.toISOString(), status: r.status,
    home: side(r.home_club_id, r.home_name), away: side(r.away_club_id, r.away_name),
    score: done ? { home: r.home_goals, away: r.away_goals } : null,
    penalties: done && r.home_pens !== null ? { home: r.home_pens, away: r.away_pens } : null,
    winnerClubId: done ? r.winner_club_id : null,
  };
}

const roundName = (round, total) => ['FINAL', 'SF', 'QF'][total - round] ?? `R${round}`;

async function cupView(db, userId, now) {
  const club = await myClub(db, userId);
  const league = await myLeague(db, club.id, now);
  const empty = { totalRounds: 0, rounds: [], yourStatus: 'NOT_ENTERED', outInRound: null, prizesCr: config.locCup.prizesCr };
  if (!league) return empty;
  const divisions = new Map((await rows(db,
    `SELECT e.club_id, l.division FROM league_entries e JOIN leagues l ON l.id = e.league_id
      WHERE e.season_id=$1 AND e.continent=$2`, [league.season_id, league.continent])).map((e) => [e.club_id, e.division]));
  const ties = await rows(db,
    `SELECT ${TIE_COLUMNS} FROM fixtures f ${TIE_JOINS}
      WHERE f.season_id=$1 AND f.competition='LOC_CUP' AND h.continent=$2 ORDER BY f.matchday, f.id`,
    [league.season_id, league.continent]);
  const totalRounds = Math.ceil(Math.log2(divisions.size));
  const rounds = [...new Set(ties.map((t) => t.matchday))].map((matchday, i) => ({
    round: i + 1, name: roundName(i + 1, totalRounds), matchday,
    ties: ties.filter((t) => t.matchday === matchday).map((t) => tie(t, club.id, divisions)),
  }));
  let yourStatus = 'IN', outInRound = null;
  for (const r of rounds) {
    for (const t of r.ties) {
      if (!t.winnerClubId || !(t.home.isYou || t.away.isYou)) continue;
      if (t.winnerClubId !== club.id) { yourStatus = 'OUT'; outInRound = r.name; } else if (r.name === 'FINAL') yourStatus = 'WINNER';
    }
  }
  return { totalRounds, rounds, yourStatus, outInRound, prizesCr: config.locCup.prizesCr };
}

const KNOCKOUT = ['R16', 'QF', 'SF', 'FINAL'];

// Global competition, so every club sees the same draw
async function ulcView(db, userId, now) {
  const club = await myClub(db, userId);
  const league = await myLeague(db, club.id, now);
  const seasonId = league?.season_id ?? (await rows(db,
    'SELECT id FROM seasons WHERE starts_utc <= $1 ORDER BY starts_utc DESC LIMIT 1', [now.toISOString()]))[0]?.id;
  const entries = seasonId ? await rows(db,
    'SELECT e.club_id, e.group_no, c.name, c.continent FROM ulc_entries e JOIN clubs c ON c.id = e.club_id WHERE e.season_id=$1',
    [seasonId]) : [];
  const info = new Map(entries.map((e) => [e.club_id, e]));
  const ties = entries.length ? await rows(db,
    `SELECT u.stage, u.slot, ${TIE_COLUMNS} FROM ulc_fixtures u JOIN fixtures f ON f.id = u.fixture_id ${TIE_JOINS}
      WHERE u.season_id=$1 ORDER BY f.matchday, u.slot`, [seasonId]) : [];
  const grouped = entries.some((e) => e.group_no !== null);
  const tables = grouped ? await groupTables(db, seasonId) : [];
  return {
    held: entries.length > 0,
    qualified: info.has(club.id),
    groups: tables.map((t, g) => ({
      group: String.fromCharCode(65 + g),
      table: t.map((r, i) => ({
        rank: i + 1, clubId: r.club_id, name: info.get(r.club_id).name, continent: info.get(r.club_id).continent,
        isYou: r.club_id === club.id, played: r.played, goalDifference: r.gd, goalsFor: r.gf, points: r.points,
      })),
      matches: ties.filter((x) => x.stage === 'GROUP' && info.get(x.home_club_id).group_no === g + 1).map((x) => tie(x, club.id)),
    })),
    knockout: KNOCKOUT.map((stage) => ({ stage, ties: ties.filter((x) => x.stage === stage).map((x) => tie(x, club.id)) }))
      .filter((k) => k.ties.length),
    prizesCr: config.ulc.prizesCr,
  };
}

// The club's finished matches, newest first, with what each one paid
async function resultsView(db, userId) {
  const club = await myClub(db, userId);
  // A club taken over from a bot shows only matches since the new manager arrived
  const list = await rows(db,
    `SELECT f.competition, ${TIE_COLUMNS}, r.match_cr, r.ticket_cr, r.prize_cr, r.xp
       FROM fixtures f ${TIE_JOINS}
       JOIN clubs me ON me.id=$1
       LEFT JOIN match_rewards r ON r.fixture_id = f.id AND r.club_id = $1
      WHERE (f.home_club_id=$1 OR f.away_club_id=$1) AND f.status='FINISHED'
        AND (me.managed_since_utc IS NULL OR f.kickoff_utc >= me.managed_since_utc)
      ORDER BY f.kickoff_utc DESC, f.id DESC LIMIT 20`, [club.id]);
  return list.map((r) => {
    const t = tie(r, club.id);
    const own = t.home.isYou ? r.home_goals - r.away_goals : r.away_goals - r.home_goals;
    let outcome = own > 0 ? 'W' : own < 0 ? 'L' : 'D';
    if (r.winner_club_id) outcome = r.winner_club_id === club.id ? 'W' : 'L';
    return {
      ...t, competition: r.competition, outcome,
      rewards: r.xp === null ? null
        : { matchCr: Number(r.match_cr), ticketCr: Number(r.ticket_cr), prizeCr: Number(r.prize_cr), xp: r.xp },
    };
  });
}

// The three lines on the Home competitions card
async function competitionsSummary(db, userId, now) {
  const league = await leagueView(db, userId, now);
  const cup = await cupView(db, userId, now);
  const ulc = await ulcView(db, userId, now);
  return {
    league: league.league && { rank: league.table.find((r) => r.isYou).rank, divisionName: league.league.divisionName },
    cup: { status: cup.yourStatus, round: cup.outInRound ?? cup.rounds.at(-1)?.name ?? null },
    ulc: { held: ulc.held, qualified: ulc.qualified },
  };
}

module.exports = { grade, homeStatus, squadView, lineupView, leagueView, cupView, ulcView, resultsView, competitionsSummary };
