'use strict';
// Watching other matches: every league, cup and ULC match can be followed live, or in full afterwards.
// A full replay lasts until the next season starts. Finals are kept for ever.
const zlib = require('node:zlib');
const { promisify } = require('node:util');
const { config } = require('../../shared/rules');
const { buildReplay } = require('../../engine/replay');
const { HttpError } = require('./db');
const { clubSongs } = require('./songs');
const { numbersOf } = require('./numbers');
const { cupStage } = require('./rewards');
const { groundOf } = require('./ground');

const gzip = promisify(zlib.gzip);
const PRIVATE = new Set(['PLAN_WAITING', 'STRATEGY', 'MENTALITY', 'TWEAK', 'SHOUT', 'PLAYER_ORDER', 'INPUT_REJECTED', 'FORMATION', 'SWAP', 'MOVE', 'LINEUP_CHANGE', 'ASSISTANT', 'ROLE', 'JOB', 'TEAM', 'MARK', 'COVER']); // only the owner sees these
const rows = async (db, sql, params) => (await db.query(sql, params)).rows;

const seasonNow = async (db, now) => (await rows(db,
  'SELECT id, year, number, starts_utc FROM seasons WHERE starts_utc <= $1 ORDER BY starts_utc DESC LIMIT 1', [now.toISOString()]))[0] ?? null;

async function isFinal(db, f) {
  if (f.competition === 'ULC') return f.stage === 'FINAL';
  if (f.cup_stage) return f.cup_stage === 'FINAL';
  return f.competition === 'LOC_CUP' && await cupStage(db, f) === 'final';
}

// A match can be shown again when its season is still running and the rules have not changed since
const canReplay = (m, season) => m.kept || (m.engine_version === config.match.engineVersion && m.config_version === config.version
  && (m.season_id !== null ? season !== null && String(m.season_id) === String(season.id) : !season || m.kickoff_utc >= season.starts_utc));

async function build(db, fixtureId) {
  const [m] = await rows(db, 'SELECT setup FROM matches WHERE fixture_id=$1', [fixtureId]);
  const inputs = (await rows(db, 'SELECT tick, command FROM match_inputs WHERE fixture_id=$1 ORDER BY seq', [fixtureId]))
    .map(({ tick, command: { side, ...command } }) => ({ tick, side, command }));
  const [f] = await rows(db, `SELECT f.home_club_id AS h, f.away_club_id AS a, hc.name AS home, ac.name AS away
    FROM fixtures f JOIN clubs hc ON hc.id=f.home_club_id JOIN clubs ac ON ac.id=f.away_club_id WHERE f.id=$1`, [fixtureId]);
  const [home, away] = await clubSongs(db, [f.h, f.a]);
  const numbers = await numbersOf(db, [f.h, f.a]);
  const names = (team) => [...team.starters, ...team.bench].map((p, i) => (
    { id: p.id, name: p.name, position: p.position, starter: i < team.starters.length, number: numbers.get(p.id) ?? null }));
  return {
    ...buildReplay(m.setup, inputs), fixtureId: String(fixtureId), clubIds: { home: f.h, away: f.a }, clubs: { home: f.home, away: f.away },
    songs: { home, away }, ground: await groundOf(db, f.h, fixtureId), weather: m.setup.weather ?? 'CLEAR', lineups: { home: names(m.setup.home), away: names(m.setup.away) },
  };
}

// In the transaction that finishes a match: a final is stored the way it was seen
async function keepFinal(db, f) {
  if (!await isFinal(db, f)) return;
  const data = (await gzip(JSON.stringify(await build(db, f.id)))).toString('base64');
  await db.query('INSERT INTO match_replays(fixture_id, data) VALUES ($1,$2) ON CONFLICT (fixture_id) DO UPDATE SET data=EXCLUDED.data', [f.id, data]);
}

// The last few replays, so that friends watching the same match do not make the server play it again
const recent = new Map();
async function replayView(db, userId, fixtureId, now) {
  const [m] = await rows(db,
    `SELECT f.id, f.status, f.season_id, f.competition, f.kickoff_utc, f.home_club_id, f.away_club_id, m.engine_version, m.config_version,
            EXISTS (SELECT 1 FROM match_replays r WHERE r.fixture_id=f.id) AS kept, h.user_id AS home_user, a.user_id AS away_user
       FROM fixtures f JOIN matches m ON m.fixture_id=f.id JOIN clubs h ON h.id=f.home_club_id JOIN clubs a ON a.id=f.away_club_id WHERE f.id=$1`, [fixtureId]);
  const side = m?.home_user === userId ? 'home' : m?.away_user === userId ? 'away' : null;
  // A friendly is private to the two managers
  if (!m || (m.competition === 'FRIENDLY' && !side)) throw new HttpError(404, 'MATCH_NOT_FOUND');
  if (m.status !== 'FINISHED') throw new HttpError(409, 'MATCH_NOT_FINISHED');
  if (!canReplay(m, await seasonNow(db, now))) throw new HttpError(410, 'REPLAY_GONE');
  const id = String(m.id);
  if (!recent.has(id)) {
    const kept = m.kept ? (await rows(db, 'SELECT data FROM match_replays WHERE fixture_id=$1', [id]))[0].data : null;
    recent.set(id, kept ? JSON.parse(zlib.gunzipSync(Buffer.from(kept, 'base64'))) : await build(db, id));
    if (recent.size > 6) recent.delete(recent.keys().next().value);
  }
  const { clubIds, ...data } = recent.get(id);
  return { ...data, yourSide: side, events: data.events.filter((e) => !PRIVATE.has(e.type) || e.side === side) };
}

const LIST = 30;
// The matches of one competition: live now, finished this season, and next. `what`: a division, LOC_CUP, ULC or FINALS.
async function worldView(db, userId, query, now) {
  const [club] = await rows(db, 'SELECT id, continent, current_division FROM clubs WHERE user_id=$1', [userId]);
  if (!club) throw new HttpError(404, 'CLUB_NOT_FOUND');
  const continent = query.get('continent') ?? club.continent, what = query.get('what') ?? club.current_division;
  const divisions = config.pyramid.divisions.map(({ id, name }) => ({ id, name }));
  if (!config.continents.some((c) => c.id === continent) || !['LOC_CUP', 'ULC', 'WORLD_CUP', 'QUICK', 'FINALS', ...divisions.map((d) => d.id)].includes(what)) throw new HttpError(400, 'BAD_FILTER');
  const season = await seasonNow(db, now);
  const options = { continents: config.continents.map((c) => c.id), divisions };
  const base = { continent, what, options, season: season && { year: season.year, number: season.number } };
  if (!season) return { ...base, live: [], finished: [], next: [] };
  const outside = what === 'WORLD_CUP' || what === 'QUICK'; // these follow the calendar, not a season
  const params = what === 'FINALS' ? [] : outside ? [what, season.starts_utc.toISOString()] : [season.id];
  let where = 'f.season_id=$1';
  if (what === 'FINALS') where = 'r.fixture_id IS NOT NULL';
  else if (outside) where = 'f.competition=$1 AND f.kickoff_utc >= $2';
  else if (what === 'ULC') where += " AND f.competition='ULC'";
  else if (what === 'LOC_CUP') { params.push(continent); where += " AND f.competition='LOC_CUP' AND h.continent=$2"; }
  else { params.push(continent, what); where += " AND f.competition='LEAGUE' AND l.continent=$2 AND l.division=$3"; }
  const select = (status, order) => rows(db,
    `SELECT f.id, f.season_id, f.competition, f.matchday, f.kickoff_utc, f.status, h.name AS home, a.name AS away, h.continent AS continent, l.group_no,
            COALESCE(u.stage, ct.stage) AS stage, s.year, s.number, m.home_goals, m.away_goals, m.home_pens, m.away_pens, m.engine_version, m.config_version, r.fixture_id IS NOT NULL AS kept
       FROM fixtures f JOIN clubs h ON h.id=f.home_club_id JOIN clubs a ON a.id=f.away_club_id
       LEFT JOIN leagues l ON l.id=f.league_id LEFT JOIN ulc_fixtures u ON u.fixture_id=f.id LEFT JOIN cup_ties ct ON ct.fixture_id=f.id LEFT JOIN seasons s ON s.id=f.season_id
       LEFT JOIN matches m ON m.fixture_id=f.id LEFT JOIN match_replays r ON r.fixture_id=f.id
      WHERE ${where} AND f.status='${status}' ORDER BY f.kickoff_utc ${order}, f.id LIMIT ${LIST}`, params);
  const show = (f) => {
    const done = f.status === 'FINISHED';
    return {
      fixtureId: String(f.id), competition: f.competition, matchday: f.matchday, stage: f.stage, group: f.group_no, continent: f.continent,
      season: f.year ? { year: f.year, number: f.number } : null, kickoffUtc: f.kickoff_utc.toISOString(), status: f.status, home: f.home, away: f.away,
      // A live score is watched, not read here
      score: done ? { home: f.home_goals, away: f.away_goals } : null,
      penalties: done && f.home_pens !== null ? { home: f.home_pens, away: f.away_pens } : null,
      replay: done && canReplay(f, season),
    };
  };
  return {
    ...base, live: (await select('LIVE', 'ASC')).map(show), finished: (await select('FINISHED', 'DESC')).map(show),
    next: what === 'FINALS' ? [] : (await select('SCHEDULED', 'ASC')).slice(0, 10).map(show),
  };
}

module.exports = { PRIVATE, keepFinal, replayView, worldView, canReplay, seasonNow };
