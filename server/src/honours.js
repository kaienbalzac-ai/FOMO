'use strict';
// What a club and its players have won, what each season earned or lost, and where players shoot.
const { config } = require('../../shared/rules');
const { HttpError } = require('./db');
const { post } = require('./inbox');

const RULES = config.goldenBall;
const DIVISIONS = config.pyramid.divisions; // Apex first
const rows = async (db, sql, params) => (await db.query(sql, params)).rows;
const label = (s) => `${s.year} · Season ${s.number}`;
const short = (s) => `${String(s.year).slice(2)}·S${s.number}`;
const divisionName = (id) => DIVISIONS.find((d) => d.id === id).name;

async function clubOf(db, userId) {
  const [club] = await rows(db, 'SELECT id, name, managed_since_utc, logo_data FROM clubs WHERE user_id=$1', [userId]);
  if (!club) throw new HttpError(404, 'CLUB_NOT_FOUND');
  return { ...club, since: (club.managed_since_utc ?? new Date(0)).toISOString() };
}

// --- trophies ---------------------------------------------------------------
async function clubHistory(db, userId, now) {
  const club = await clubOf(db, userId);
  const seasons = await rows(db,
    `SELECT DISTINCT s.id, s.year, s.number, s.starts_utc, r.rank, r.division_from, r.division_to, e.division AS playing
       FROM seasons s
       LEFT JOIN season_results r ON r.season_id=s.id AND r.club_id=$1 AND r.matches_managed > 0
       LEFT JOIN (SELECT x.season_id, l.division FROM league_entries x JOIN leagues l ON l.id=x.league_id WHERE x.club_id=$1) e ON e.season_id=s.id
      WHERE r.rank IS NOT NULL OR (s.settled_at_utc IS NULL AND e.division IS NOT NULL AND s.starts_utc <= $2)
      ORDER BY s.starts_utc`, [club.id, now.toISOString()]);
  // A cup final is the only tie of the last round that has been drawn
  const cups = new Set((await rows(db,
    `SELECT f.season_id FROM fixtures f JOIN matches m ON m.fixture_id=f.id JOIN clubs h ON h.id=f.home_club_id
      WHERE f.competition='LOC_CUP' AND f.status='FINISHED' AND m.winner_club_id=$1 AND f.kickoff_utc >= $2
        AND NOT EXISTS (SELECT 1 FROM fixtures g JOIN clubs k ON k.id=g.home_club_id
          WHERE g.competition='LOC_CUP' AND g.season_id=f.season_id AND k.continent=h.continent AND g.matchday >= f.matchday AND g.id<>f.id)`,
    [club.id, club.since])).map((r) => r.season_id));
  const ulc = new Set((await rows(db,
    `SELECT u.season_id FROM ulc_fixtures u JOIN fixtures f ON f.id=u.fixture_id JOIN matches m ON m.fixture_id=f.id
      WHERE u.stage='FINAL' AND f.status='FINISHED' AND m.winner_club_id=$1 AND f.kickoff_utc >= $2`, [club.id, club.since])).map((r) => r.season_id));
  const tier = (id) => DIVISIONS.findIndex((d) => d.id === id);
  const list = seasons.map((s) => ({
    label: label(s), short: short(s), finished: s.rank !== null, rank: s.rank, division: divisionName(s.division_from ?? s.playing),
    league: s.rank === 1, promoted: s.rank !== null && tier(s.division_to) < tier(s.division_from), cup: cups.has(s.id), ulc: ulc.has(s.id),
  }));
  // Cups of one day, and how often the club came second or third
  const [day] = await rows(db,
    `SELECT count(*) FILTER (WHERE e.place=1 AND c.kind='OPEN')::int AS daily, count(*) FILTER (WHERE e.place=1 AND c.kind='INVITE')::int AS invite, count(*) FILTER (WHERE e.place IN (2,3))::int AS medals
       FROM cup_entries e JOIN cups c ON c.id=e.cup_id WHERE e.club_id=$1 AND c.kind IN ('OPEN','INVITE')`, [club.id]);
  const count = (key) => list.filter((s) => s[key]).length;
  const awards = await rows(db,
    `SELECT a.award_name AS award, a.season_label AS season, p.id AS "playerId", p.name AS player FROM player_awards a JOIN players p ON p.id=a.player_id
      WHERE p.club_id=$1 AND a.category='INDIVIDUAL' AND a.awarded_at_utc >= $2 ORDER BY a.awarded_at_utc DESC, a.id DESC LIMIT 20`, [club.id, club.since]);
  return { club: club.name, seasons: list, totals: { league: count('league'), promoted: count('promoted'), cup: count('cup'), ulc: count('ulc'), ...day }, awards };
}

// --- awards night -----------------------------------------------------------
async function standings(db, seasonId) {
  const list = (await rows(db,
    `SELECT p.id, p.name, p.position, p.age, c.name AS club, max(l.division::text) AS division, count(*)::int AS apps, sum(s.goals)::int AS goals,
            COALESCE(sum(s.assists),0)::int AS assists, COALESCE(sum(s.saves),0)::int AS saves, round(avg(s.rating),2)::float AS rating
       FROM player_match_stats s JOIN fixtures f ON f.id=s.fixture_id JOIN players p ON p.id=s.player_id JOIN clubs c ON c.id=s.club_id
       LEFT JOIN leagues l ON l.id=f.league_id
      WHERE f.season_id=$1 AND s.rating IS NOT NULL GROUP BY p.id, p.name, p.position, p.age, c.id, c.name`, [seasonId]));
  // A player who moved during the season is one player, at the club where he played most
  const byPlayer = new Map();
  for (const line of list.map((r) => ({ ...r, rating: Number(r.rating) }))) {
    const old = byPlayer.get(line.id);
    if (!old) { byPlayer.set(line.id, line); continue; }
    const main = line.apps > old.apps ? line : old, apps = line.apps + old.apps;
    byPlayer.set(line.id, { ...main, apps, goals: line.goals + old.goals, assists: line.assists + old.assists, saves: line.saves + old.saves,
      rating: (line.rating * line.apps + old.rating * old.apps) / apps });
  }
  const all = [...byPlayer.values()], most = Math.max(0, ...all.map((p) => p.apps));
  const regular = all.filter((p) => p.apps >= most * RULES.minAppsShare).map((p) => {
    const tier = DIVISIONS.findIndex((d) => d.id === p.division);
    const level = tier < 0 ? 0 : DIVISIONS.length - 1 - tier; // the same numbers mean more in a higher division
    return { ...p, score: Math.round((p.rating * 10 + (p.goals * RULES.goal + p.assists * RULES.assist) / p.apps * 10 + level * RULES.perDivision) * 10) / 10 };
  });
  const best = (from, key, n) => [...from].sort((a, b) => b[key] - a[key] || b.score - a.score || a.id.localeCompare(b.id)).slice(0, n)
    .map((p, i) => ({ place: i + 1, playerId: p.id, player: p.name, position: p.position, club: p.club, division: p.division ? divisionName(p.division) : null,
      apps: p.apps, goals: p.goals, assists: p.assists, saves: p.saves, rating: Math.round(p.rating * 10) / 10, score: p.score }));
  return {
    GOLDEN_BALL: best(regular, 'score', RULES.nominees),
    TOP_SCORER: best(regular.filter((p) => p.goals > 0), 'goals', 3),
    YOUNG_PLAYER: best(regular.filter((p) => p.age <= RULES.youngAge), 'score', 3),
    KEEPER: best(regular.filter((p) => p.position === 'GK'), 'score', 3),
  };
}

const TITLES = { GOLDEN_BALL: 'FOMO Golden Ball', TOP_SCORER: 'World Top Scorer', YOUNG_PLAYER: 'World Young Player', KEEPER: 'World Goalkeeper' };

// Runs once, inside the transaction that settles the season
async function holdAwardsNight(db, seasonId, now) {
  const [season] = await rows(db, 'SELECT year, number FROM seasons WHERE id=$1', [seasonId]);
  for (const [award, list] of Object.entries(await standings(db, seasonId))) {
    for (const { place, playerId, ...line } of list) {
      await db.query('INSERT INTO season_awards(season_id, award, place, player_id, line) VALUES ($1,$2,$3,$4,$5)', [seasonId, award, place, playerId, JSON.stringify(line)]);
    }
    if (!list[0]) continue;
    await db.query("INSERT INTO player_awards(player_id, award_name, category, season_label, awarded_at_utc) VALUES ($1,$2,'INDIVIDUAL',$3,$4)",
      [list[0].playerId, TITLES[award], label(season), now.toISOString()]);
    const [owner] = await rows(db, 'SELECT c.user_id FROM players p JOIN clubs c ON c.id=p.club_id WHERE p.id=$1', [list[0].playerId]);
    await post(db, owner?.user_id, 'AWARD', `world:${seasonId}:${award}`, { player: list[0].player, playerId: list[0].playerId, award: TITLES[award], season: label(season) }, now);
  }
}

async function awardsView(db, now) {
  const [current] = await rows(db, "SELECT id, year, number FROM seasons WHERE settled_at_utc IS NULL AND status='ACTIVE' AND starts_utc <= $1 ORDER BY starts_utc DESC LIMIT 1", [now.toISOString()]);
  const past = await rows(db,
    `SELECT s.id, s.year, s.number, a.award, a.place, a.player_id, a.line FROM season_awards a JOIN seasons s ON s.id=a.season_id
      WHERE s.id IN (SELECT season_id FROM season_awards GROUP BY season_id ORDER BY season_id DESC LIMIT $1) ORDER BY s.starts_utc DESC, a.award, a.place`, [RULES.nightsShown]);
  const nights = new Map();
  for (const r of past) {
    if (!nights.has(r.id)) nights.set(r.id, { season: label(r), final: true, awards: { GOLDEN_BALL: [], TOP_SCORER: [], YOUNG_PLAYER: [], KEEPER: [] } });
    nights.get(r.id).awards[r.award].push({ place: r.place, playerId: r.player_id, ...r.line });
  }
  const race = current ? { season: label(current), final: false, awards: await standings(db, current.id) } : null;
  return { nights: [...(race?.awards.GOLDEN_BALL.length ? [race] : []), ...nights.values()] };
}

// --- money by season --------------------------------------------------------
// The day or two between the last season of a year and the next one belong to the season before
const SEASON_AT = (time) => `(SELECT x.id FROM seasons x WHERE x.starts_utc <= ${time} ORDER BY x.starts_utc DESC LIMIT 1)`;
async function seasonReport(db, userId) {
  const club = await clubOf(db, userId);
  const money = await rows(db,
    `SELECT s.id, s.year, s.number, s.settled_at_utc IS NOT NULL AS finished, k.reason, sum(k.amount)::text AS amount
       FROM cr_ledger k JOIN seasons s ON s.id=${SEASON_AT('k.created_at_utc')}
      WHERE k.club_id=$1 AND k.created_at_utc >= $2 AND k.reason <> 'STARTER_KIT'
      GROUP BY s.id, s.year, s.number, s.settled_at_utc, s.starts_utc, k.reason, CASE WHEN k.reason='AUCTION_BID' THEN 0 ELSE sign(k.amount) END HAVING sum(k.amount) <> 0 ORDER BY s.starts_utc DESC`, [club.id, club.since]);
  const moves = await rows(db,
    `SELECT t.*, s.id AS season_id FROM transfers t JOIN seasons s ON s.id=${SEASON_AT('t.at_utc')}
      WHERE (t.from_club_id=$1 OR t.to_club_id=$1) AND t.at_utc >= $2 AND t.kind<>'LOAN' ORDER BY t.at_utc, t.id`, [club.id, club.since]);
  const seasons = new Map();
  const get = (r) => {
    if (!seasons.has(r.id)) seasons.set(r.id, { label: label(r), short: short(r), finished: r.finished, incomeCr: 0, spentCr: 0, lines: [], sales: [], boughtCr: 0 });
    return seasons.get(r.id);
  };
  for (const r of money) {
    const s = get(r), amount = Number(r.amount);
    if (amount > 0) s.incomeCr += amount; else s.spentCr -= amount;
    s.lines.push({ reason: r.reason, amountCr: amount });
  }
  for (const t of moves) {
    const s = seasons.get(t.season_id);
    if (!s) continue; // free moves only, in a season without any money
    if (t.from_club_id === club.id) {
      s.sales.push({ playerId: t.player_id, player: t.player_name, position: t.position, buyer: t.to_name, feeCr: Number(t.fee_cr),
        costCr: t.cost_cr === null ? null : Number(t.cost_cr), jackpot: t.jackpot, atUtc: t.at_utc.toISOString() });
    } else s.boughtCr += Number(t.fee_cr);
  }
  return { club: club.name, seasons: [...seasons.values()].slice(0, 6).map((s) => ({ ...s, netCr: s.incomeCr - s.spentCr, lines: s.lines.sort((a, b) => b.amountCr - a.amountCr) })) };
}

// --- shots ------------------------------------------------------------------
async function saveShots(db, f, result) {
  const shots = result.dataHub?.shots ?? [];
  if (!shots.length) return;
  await db.query(
    `INSERT INTO player_shots(fixture_id, n, player_id, keeper_id, kind, x, y, hit_y, hit_z, quality, result)
     SELECT * FROM jsonb_to_recordset($1::jsonb)
       AS r(fixture_id bigint, n smallint, player_id uuid, keeper_id uuid, kind text, x numeric, y numeric, hit_y numeric, hit_z numeric, quality numeric, result text)`,
    [JSON.stringify(shots.map((s, i) => ({ fixture_id: f.id, n: i + 1, player_id: s.playerId, keeper_id: s.keeperId ?? null, kind: s.kind ?? null,
      x: s.x, y: s.y, hit_y: s.hitY ?? null, hit_z: s.hitZ ?? null, quality: s.quality, result: s.result })))]);
}

// His last shots, or for a goalkeeper the shots he has faced
async function shotRecord(db, playerId) {
  const [player] = await rows(db, 'SELECT p.id, p.name, p.position, c.name AS club FROM players p LEFT JOIN clubs c ON c.id=p.club_id WHERE p.id=$1', [playerId]);
  if (!player) throw new HttpError(404, 'PLAYER_NOT_FOUND');
  const keeper = player.position === 'GK';
  const list = await rows(db,
    `SELECT kind, x::float, y::float, hit_y::float AS "hitY", hit_z::float AS "hitZ", quality::float, result FROM player_shots
      WHERE ${keeper ? 'keeper_id' : 'player_id'}=$1 ORDER BY fixture_id DESC, n DESC LIMIT $2`, [playerId, RULES.shotsShown]);
  const number = (v) => (v === null ? null : Number(v));
  const shots = list.map((s) => ({ ...s, x: Number(s.x), y: Number(s.y), hitY: number(s.hitY), hitZ: number(s.hitZ), quality: Number(s.quality) }))
    .filter((s) => !keeper || s.result === 'GOAL' || s.result === 'SAVED');
  const goals = shots.filter((s) => s.result === 'GOAL').length, penalties = shots.filter((s) => s.kind === 'PENALTY');
  return {
    playerId, player: player.name, position: player.position, club: player.club, keeper, shots,
    total: shots.length, goals, saved: shots.filter((s) => s.result === 'SAVED').length,
    chances: Math.round(shots.filter((s) => s.kind !== 'PENALTY').reduce((t, s) => t + s.quality, 0) * 10) / 10,
    penalties: { taken: penalties.length, goals: penalties.filter((s) => s.result === 'GOAL').length, saved: penalties.filter((s) => s.result === 'SAVED').length },
  };
}

// What both managers see of each other before kick-off
async function clubCard(db, clubId) {
  const [club] = await rows(db,
    `SELECT c.id, c.name, c.current_division, c.logo_data, c.manager_photo, u.username FROM clubs c LEFT JOIN users u ON u.id=c.user_id WHERE c.id=$1`, [clubId]);
  if (!club) throw new HttpError(404, 'CLUB_NOT_FOUND');
  const [coach] = await rows(db, "SELECT name FROM staff WHERE club_id=$1 ORDER BY (role='TACTICAL_COACH') DESC, role LIMIT 1", [clubId]);
  const top = await rows(db, 'SELECT id, name, position FROM players WHERE club_id=$1 ORDER BY ovr DESC, id LIMIT 3', [clubId]);
  return { clubId, name: club.name, division: divisionName(club.current_division), logoData: club.logo_data,
    manager: { name: club.username ?? coach?.name ?? 'Coach', photo: club.manager_photo, bot: !club.username }, top };
}

module.exports = { clubHistory, standings, holdAwardsNight, awardsView, seasonReport, saveShots, shotRecord, clubCard };
