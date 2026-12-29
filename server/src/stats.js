'use strict';
// Season numbers for clubs and players. Only official matches that were really played count.
const { config } = require('../../shared/rules');
const { HttpError } = require('./db');
const { post } = require('./inbox');
const { saveShots } = require('./honours');

const rows = async (db, sql, params) => (await db.query(sql, params)).rows;
const oneDecimal = (value) => Math.round(value * 10) / 10;
const seasonLabel = (s) => `${s.year} · Season ${s.number}`;

// Called with the result inside the transaction that finishes the match
async function saveMatchStats(db, f, clubs, result) {
  const hub = result.dataHub;
  if (!hub?.teamStats) return;
  await saveShots(db, f, result);
  await db.query(
    `INSERT INTO player_match_stats(fixture_id, player_id, club_id, minutes, goals, shots, assists, tackles, saves, rating)
     SELECT * FROM jsonb_to_recordset($1::jsonb)
       AS r(fixture_id bigint, player_id uuid, club_id uuid, minutes numeric, goals int, shots int, assists int, tackles int, saves int, rating numeric)`,
    [JSON.stringify(hub.players.filter((p) => p.minutesPlayed > 0).map((p) => ({
      fixture_id: f.id, player_id: p.playerId, club_id: clubs[p.side], minutes: p.minutesPlayed,
      goals: p.goals, shots: p.shots, assists: p.assists, tackles: p.tackles, saves: p.saves, rating: p.rating,
    })))]);
  const ball = hub.teamStats.home.possessionTicks + hub.teamStats.away.possessionTicks;
  const chances = (side) => Math.round(hub.shots.filter((x) => x.side === side).reduce((t, x) => t + x.quality, 0) * 100) / 100;
  await db.query(
    `INSERT INTO club_match_stats(fixture_id, club_id, goals, conceded, on_target, possession_pct, pass_pct, chances, chances_against, tackles)
     SELECT * FROM jsonb_to_recordset($1::jsonb)
       AS r(fixture_id bigint, club_id uuid, goals int, conceded int, on_target int, possession_pct numeric, pass_pct numeric,
            chances numeric, chances_against numeric, tackles int)`,
    [JSON.stringify([['home', 'away'], ['away', 'home']].map(([side, foe]) => {
      const team = hub.players.filter((p) => p.side === side);
      const sum = (key) => team.reduce((t, p) => t + p[key], 0);
      return {
        fixture_id: f.id, club_id: clubs[side], goals: result.score[side], conceded: result.score[foe],
        on_target: hub.teamStats[side].onTarget,
        possession_pct: ball ? oneDecimal(hub.teamStats[side].possessionTicks / ball * 100) : 50,
        pass_pct: sum('passesAttempted') ? oneDecimal(sum('passesCompleted') / sum('passesAttempted') * 100) : 0,
        chances: chances(side), chances_against: chances(foe), tackles: sum('tackles'),
      };
    }))]);
}

const TOTALS = `count(*)::int AS apps, sum(s.goals)::int AS goals, COALESCE(sum(s.assists),0)::int AS assists,
  COALESCE(sum(s.saves),0)::int AS saves, round(sum(s.minutes))::int AS minutes, round(avg(s.rating),1)::float AS rating`;

// Decimals can arrive from the database as text
const withRating = (row) => ({ ...row, rating: row.rating === null ? null : Number(row.rating) });

// The career of one player: this season by competition, then every season by club
async function playerHistory(db, playerId, now) {
  const season = (await rows(db,
    'SELECT id, year, number FROM seasons WHERE starts_utc <= $1 ORDER BY starts_utc DESC LIMIT 1', [now.toISOString()]))[0];
  const thisSeason = season ? await rows(db,
    `SELECT f.competition, ${TOTALS} FROM player_match_stats s JOIN fixtures f ON f.id=s.fixture_id
      WHERE s.player_id=$1 AND f.season_id=$2 GROUP BY f.competition ORDER BY count(*) DESC, f.competition`, [playerId, season.id]) : [];
  const career = await rows(db,
    `SELECT se.year, se.number, c.name AS club, ${TOTALS}
       FROM player_match_stats s JOIN fixtures f ON f.id=s.fixture_id
       JOIN seasons se ON se.id=f.season_id JOIN clubs c ON c.id=s.club_id
      WHERE s.player_id=$1 GROUP BY se.year, se.number, c.id, c.name ORDER BY se.year DESC, se.number DESC, max(f.kickoff_utc) DESC`, [playerId]);
  return {
    seasonLabel: season ? seasonLabel(season) : null, thisSeason: thisSeason.map(withRating),
    career: career.map(({ year, number, ...line }) => ({ season: seasonLabel({ year, number }), ...withRating(line) })),
  };
}

// What each player of a club has done this season and won in his career: enough to give him a name
async function titlesOf(db, clubId, now) {
  const [season] = await rows(db, 'SELECT id FROM seasons WHERE starts_utc <= $1 ORDER BY starts_utc DESC LIMIT 1', [now.toISOString()]);
  const found = new Map();
  const get = (id) => { if (!found.has(id)) found.set(id, { season: null, awards: [] }); return found.get(id); };
  if (season) {
    for (const r of await rows(db,
      `SELECT s.player_id, ${TOTALS} FROM player_match_stats s JOIN fixtures f ON f.id=s.fixture_id JOIN players p ON p.id=s.player_id
        WHERE p.club_id=$1 AND f.season_id=$2 GROUP BY s.player_id`, [clubId, season.id])) get(r.player_id).season = withRating(r);
  }
  for (const r of await rows(db,
    `SELECT a.player_id, a.award_name FROM player_awards a JOIN players p ON p.id=a.player_id WHERE p.club_id=$1 AND a.category='INDIVIDUAL'`, [clubId])) get(r.player_id).awards.push(r.award_name);
  return found;
}

// id, how to read it, whether less is better, and the number it comes from
const METRICS = [
  ['goals', false, (r) => r.goals], ['chances', false, (r) => r.chances], ['onTarget', false, (r) => r.on_target],
  ['possession', false, (r) => r.possession_pct], ['passing', false, (r) => r.pass_pct], ['tackles', false, (r) => r.tackles],
  ['conceded', true, (r) => r.conceded], ['chancesAgainst', true, (r) => r.chances_against],
];

async function clubStats(db, userId) {
  const club = (await rows(db, 'SELECT id, name FROM clubs WHERE user_id=$1', [userId]))[0];
  if (!club) throw new HttpError(404, 'CLUB_NOT_FOUND');
  const league = (await rows(db,
    `SELECT l.id, l.division, s.id AS season_id, s.year, s.number FROM league_entries e
       JOIN leagues l ON l.id=e.league_id JOIN seasons s ON s.id=l.season_id
      WHERE e.club_id=$1 AND EXISTS (SELECT 1 FROM club_match_stats x JOIN fixtures f ON f.id=x.fixture_id WHERE f.league_id=l.id AND x.club_id=$1)
      ORDER BY s.starts_utc DESC LIMIT 1`, [club.id]))[0];
  if (!league) return { league: null, played: 0, metrics: [], squad: [] };
  const games = (await rows(db,
    `SELECT x.* FROM club_match_stats x JOIN fixtures f ON f.id=x.fixture_id WHERE f.league_id=$1`, [league.id]));
  const byClub = new Map();
  for (const game of games) byClub.set(game.club_id, [...(byClub.get(game.club_id) ?? []), game]);
  const metrics = METRICS.map(([id, lessIsBetter, read]) => {
    const means = new Map([...byClub].map(([clubId, list]) => [clubId, list.reduce((t, r) => t + Number(read(r)), 0) / list.length]));
    const mine = means.get(club.id), all = [...means.values()];
    const better = all.filter((v) => (lessIsBetter ? v < mine : v > mine)).length;
    return {
      id, lessIsBetter, value: oneDecimal(mine), average: oneDecimal(all.reduce((t, v) => t + v, 0) / all.length),
      best: oneDecimal(lessIsBetter ? Math.min(...all) : Math.max(...all)), rank: better + 1, of: all.length,
    };
  });
  const squad = await rows(db,
    `SELECT p.id, p.name, p.position, ${TOTALS} FROM player_match_stats s
       JOIN fixtures f ON f.id=s.fixture_id JOIN players p ON p.id=s.player_id
      WHERE s.club_id=$1 AND f.season_id=$2 GROUP BY p.id, p.name, p.position ORDER BY p.name`, [club.id, league.season_id]);
  return {
    league: { division: config.pyramid.divisions.find((d) => d.id === league.division).name, season: seasonLabel(league) },
    played: byClub.get(club.id).length, metrics, squad: squad.map(withRating),
  };
}

// Medals for the champions of every league, and one top scorer and one best player each
async function giveSeasonAwards(db, seasonId, leagueId, championId, now) {
  const { minAppsForMedal, minAppsForBestPlayer } = config.awards;
  const season = (await rows(db, 'SELECT year, number FROM seasons WHERE id=$1', [seasonId]))[0];
  const players = (await rows(db,
    `SELECT s.player_id, ${TOTALS} FROM player_match_stats s JOIN fixtures f ON f.id=s.fixture_id
      WHERE f.league_id=$1 GROUP BY s.player_id ORDER BY s.player_id`, [leagueId])).map(withRating);
  const inChampions = new Set((await rows(db,
    `SELECT s.player_id FROM player_match_stats s JOIN fixtures f ON f.id=s.fixture_id
      WHERE f.league_id=$1 AND s.club_id=$2 GROUP BY s.player_id HAVING count(*) >= $3`, [leagueId, championId, minAppsForMedal])).map((r) => r.player_id));
  const awards = [...inChampions].map((id) => [id, 'League Champion', 'TEAM']);
  const top = (list, key) => [...list].sort((a, b) => b[key] - a[key] || b.assists - a.assists || a.minutes - b.minutes)[0];
  const scorer = top(players.filter((p) => p.goals > 0), 'goals');
  if (scorer) awards.push([scorer.player_id, `Top Scorer (${scorer.goals})`, 'INDIVIDUAL']);
  const best = top(players.filter((p) => p.rating !== null && p.apps >= minAppsForBestPlayer), 'rating');
  if (best) awards.push([best.player_id, `Player of the Season (${best.rating.toFixed(1)})`, 'INDIVIDUAL']);
  for (const [playerId, name, category] of awards) {
    await db.query('INSERT INTO player_awards(player_id, award_name, category, season_label, awarded_at_utc) VALUES ($1,$2,$3,$4,$5)',
      [playerId, name, category, seasonLabel(season), now.toISOString()]);
    if (category !== 'INDIVIDUAL') continue; // the season message already says who won the league
    const [owner] = await rows(db, 'SELECT c.user_id, p.name FROM players p JOIN clubs c ON c.id=p.club_id WHERE p.id=$1', [playerId]);
    await post(db, owner?.user_id, 'AWARD', `award:${leagueId}:${name.slice(0, 10)}:${playerId}`, { player: owner?.name, playerId, award: name, season: seasonLabel(season) }, now);
  }
}

module.exports = { titlesOf, saveMatchStats, playerHistory, clubStats, giveSeasonAwards };
