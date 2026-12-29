'use strict';
// The World Cup: April, August and December, whatever year the game is in. 32 nations call up the best players
// of their country from every club in the world, and the best-known manager of each country coaches it.
const { config } = require('../../shared/rules');
const { NATIONS, SQUAD } = require('../../shared/nations');
const { transaction, HttpError } = require('./db');
const { shuffle, createBot, doubleRoundRobin } = require('./schedule');
const { post } = require('./inbox');
const cups = require('./cups');
const { loadStanding } = require('./reputation');

const W = config.worldCup;
const rows = async (db, sql, params) => (await db.query(sql, params)).rows;
const DAY = 86400000;
const pad = (n) => String(n).padStart(2, '0');
const firstDay = (year, month) => `${year}-${pad(month)}-${pad(W.groupDays[0])}`;
const drawTime = (day) => new Date(Date.parse(`${day}T${W.kickoffUtc}:00Z`) - W.drawDaysBefore * DAY);

// The World Cup being played, or else the next one: its first match day
function edition(now) {
  const year = now.getUTCFullYear();
  for (const [y, m] of [...W.months.map((x) => [year, x]), [year + 1, W.months[0]]]) {
    if (now < Date.parse(`${y}-${pad(m)}-${pad(W.knockoutDays.at(-1))}T00:00:00Z`) + DAY) return firstDay(y, m);
  }
  return null;
}

async function nationClub(db, { code, name, continent }) {
  await db.query('INSERT INTO clubs(name, continent, nation) VALUES ($1,$2,$3) ON CONFLICT (nation) DO NOTHING', [name, continent, code]);
  return (await rows(db, 'SELECT id FROM clubs WHERE nation=$1', [code]))[0].id;
}

// The best of each position, first his own country's
async function callUp(db, cupId, clubId, nation) {
  for (const [position, places] of Object.entries(SQUAD)) {
    await db.query(
      `INSERT INTO nation_squads(cup_id, club_id, player_id)
       SELECT $1, $2, p.id FROM players p JOIN clubs c ON c.id=p.club_id
        WHERE p.position=$3 AND p.country_code=$4 AND c.nation IS NULL AND NOT EXISTS (SELECT 1 FROM nation_squads n WHERE n.cup_id=$1 AND n.player_id=p.id)
        ORDER BY p.ovr DESC, p.id LIMIT $5`, [cupId, clubId, position, nation.code, places]);
  }
}
// Countries short of players borrow men nobody called, so that every nation has a full squad
async function topUp(db, cupId, clubId) {
  for (const [position, places] of Object.entries(SQUAD)) {
    const [{ n }] = await rows(db, 'SELECT count(*)::int AS n FROM nation_squads s JOIN players p ON p.id=s.player_id WHERE s.cup_id=$1 AND s.club_id=$2 AND p.position=$3', [cupId, clubId, position]);
    if (n < places) await db.query(
      `INSERT INTO nation_squads(cup_id, club_id, player_id)
       SELECT $1, $2, p.id FROM players p JOIN clubs c ON c.id=p.club_id
        WHERE p.position=$3 AND c.user_id IS NULL AND NOT EXISTS (SELECT 1 FROM nation_squads x WHERE x.cup_id=$1 AND x.player_id=p.id)
        ORDER BY md5(p.id::text || $4) LIMIT $5`, [cupId, clubId, position, String(cupId), places - n]);
  }
  const [{ n, gk }] = await rows(db, "SELECT count(*)::int AS n, count(*) FILTER (WHERE p.position='GK')::int AS gk FROM nation_squads s JOIN players p ON p.id=s.player_id WHERE s.cup_id=$1 AND s.club_id=$2", [cupId, clubId]);
  return n >= 14 && gk >= 1;
}

async function bestManager(db, code) {
  const people = await rows(db, 'SELECT id, user_id FROM clubs WHERE country_code=$1 AND user_id IS NOT NULL ORDER BY prestige DESC, id LIMIT 20', [code]);
  const known = await Promise.all(people.map(async (p) => ({ ...p, reputation: (await loadStanding(db, p.id)).reputation })));
  return known.sort((a, b) => b.reputation - a.reputation)[0]?.user_id ?? null;
}

// Squads, coaches, groups and the group matches. Once for each World Cup.
function drawWorldCup(pool, now) {
  const day = edition(now);
  if (!day || now < drawTime(day) || now >= Date.parse(`${day}T${W.kickoffUtc}:00Z`)) return Promise.resolve(false);
  return transaction(pool, async (db) => {
    await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`world:${day}`]);
    if ((await rows(db, "SELECT 1 FROM cups WHERE kind='WORLD' AND day=$1", [day])).length) return false;
    const [cup] = await rows(db, "INSERT INTO cups(kind, theme, day) VALUES ('WORLD','WORLD',$1) RETURNING *", [day]);
    const teams = [];
    for (const nation of NATIONS) { const clubId = await nationClub(db, nation); await callUp(db, cup.id, clubId, nation); teams.push({ ...nation, clubId }); }
    let made = 0;
    // A young world has too few players for 32 nations, so new bot clubs bring some in
    for (const t of teams) while (!await topUp(db, cup.id, t.clubId)) await createBot(db, config.continents[made++ % config.continents.length].id, 'DIV_TERRA');
    for (const t of teams) {
      const coach = await bestManager(db, t.code);
      await db.query('UPDATE clubs SET coach_user_id=$2 WHERE id=$1', [t.clubId, coach]);
      await post(db, coach, 'NATION_COACH', `world:${cup.id}:coach`, { nation: t.name, startsUtc: `${day}T${W.kickoffUtc}:00Z` }, now);
      for (const p of await rows(db, `SELECT c.user_id, string_agg(p.name, ', ' ORDER BY p.ovr DESC) AS names FROM nation_squads s JOIN players p ON p.id=s.player_id JOIN clubs c ON c.id=p.club_id
          WHERE s.cup_id=$1 AND s.club_id=$2 AND c.user_id IS NOT NULL GROUP BY c.user_id ORDER BY c.user_id`, [cup.id, t.clubId])) {
        await post(db, p.user_id, 'CALLED_UP', `world:${cup.id}:${t.code}`, { nation: t.name, players: p.names }, now);
      }
    }
    // Four pots by continent order, so neighbours are kept apart as far as eight groups allow
    const pots = [0, 1, 2, 3].map((p) => shuffle([...teams].sort((a, b) => a.continent.localeCompare(b.continent)).filter((_, i) => i % 4 === p)));
    for (let g = 0; g < 8; g++) {
      const group = pots.map((p) => p[g].clubId);
      for (const id of group) await db.query('INSERT INTO cup_entries(cup_id, club_id, group_no) VALUES ($1,$2,$3)', [cup.id, id, g + 1]);
      for (const [r, round] of doubleRoundRobin(group).slice(0, 3).entries()) {
        const time = new Date(`${cups.dayAfter(day, W.groupDays[r] - W.groupDays[0])}T${W.kickoffUtc}:00Z`);
        await cups.addTies(db, cup, 'GROUP', round, () => time, (g * 3 + r) * 2);
      }
    }
    await db.query("UPDATE cups SET status='PLAYING' WHERE id=$1", [cup.id]);
    return true;
  });
}

const better = (a, b) => b.points - a.points || b.gd - a.gd || b.gf - a.gf || a.club_id.localeCompare(b.club_id);
async function tables(db, cupId) {
  const entries = new Map((await rows(db, 'SELECT e.club_id, e.group_no, c.name, c.nation, u.username AS coach FROM cup_entries e JOIN clubs c ON c.id=e.club_id LEFT JOIN users u ON u.id=c.coach_user_id WHERE e.cup_id=$1', [cupId]))
    .map((e) => [e.club_id, { ...e, played: 0, points: 0, gd: 0, gf: 0 }]));
  for (const r of await rows(db, `SELECT f.home_club_id, f.away_club_id, m.home_goals, m.away_goals FROM cup_ties t JOIN fixtures f ON f.id=t.fixture_id JOIN matches m ON m.fixture_id=f.id
      WHERE t.cup_id=$1 AND t.stage='GROUP' AND f.status='FINISHED'`, [cupId])) {
    for (const [id, gf, ga] of [[r.home_club_id, r.home_goals, r.away_goals], [r.away_club_id, r.away_goals, r.home_goals]]) {
      const t = entries.get(id);
      t.played += 1; t.gf += gf; t.gd += gf - ga; t.points += gf > ga ? config.pyramid.points.win : gf === ga ? config.pyramid.points.draw : 0;
    }
  }
  return Array.from({ length: 8 }, (_, g) => [...entries.values()].filter((t) => t.group_no === g + 1).sort(better));
}

// Two go through from each group. Winners meet runners-up, and a group meets again only in the final.
async function closeGroups(db, cup, now) {
  const t = await tables(db, cup.id);
  for (const row of t.flatMap((g) => g.slice(2))) await cups.reward(db, cup, row.club_id, 17, now);
  return [[0, 1], [2, 3], [4, 5], [6, 7]].flatMap(([a, b]) => [t[a][0].club_id, t[b][1].club_id]).concat([[1, 0], [3, 2], [5, 4], [7, 6]].flatMap(([a, b]) => [t[a][0].club_id, t[b][1].club_id]));
}

// Every man of the winning squad keeps the title for life
async function crown(db, cup, clubId, now) {
  const day = new Date(`${cups.dayOf(cup.day)}T00:00:00Z`), label = `${day.toLocaleString('en', { month: 'long', timeZone: 'UTC' })} ${day.getUTCFullYear()}`;
  const [{ name }] = await rows(db, 'SELECT name FROM clubs WHERE id=$1', [clubId]);
  for (const p of await rows(db, 'SELECT p.id, p.name, c.user_id FROM nation_squads s JOIN players p ON p.id=s.player_id LEFT JOIN clubs c ON c.id=p.club_id WHERE s.cup_id=$1 AND s.club_id=$2 ORDER BY p.id', [cup.id, clubId])) {
    await db.query("INSERT INTO player_awards(player_id, award_name, category, season_label, awarded_at_utc) VALUES ($1,$2,'INDIVIDUAL',$3,$4)", [p.id, `World Cup Winner (${name})`, label, now.toISOString()]);
    await post(db, p.user_id, 'AWARD', `world:${cup.id}:${p.id}`, { player: p.name, playerId: p.id, award: `World Cup winner with ${name}`, season: label }, now);
  }
}

async function worldCupView(db, userId, now) {
  const [me] = await rows(db, 'SELECT id, country_code AS country FROM clubs WHERE user_id=$1', [userId]);
  if (!me) throw new HttpError(404, 'CLUB_NOT_FOUND');
  const day = edition(now), [cup] = await rows(db, "SELECT * FROM cups WHERE kind='WORLD' AND day=$1", [day]);
  const [mine] = await rows(db, 'SELECT id, name FROM clubs WHERE coach_user_id=$1 AND nation IS NOT NULL LIMIT 1', [userId]);
  const country = me.country.trim();
  const base = { startsUtc: `${day}T${W.kickoffUtc}:00Z`, drawUtc: drawTime(day).toISOString(), months: W.months, country, inside: NATIONS.some((n) => n.code === country),
    prizes: [1, 2, 3].map((place) => ({ place, cr: W.prizes[place][0], diamonds: W.prizes[place][1] })),
    champions: (await rows(db, "SELECT c.day, w.name, w.nation FROM cups c JOIN clubs w ON w.id=c.winner_club_id WHERE c.kind='WORLD' AND c.status='DONE' ORDER BY c.day DESC LIMIT 12")).map((c) => ({ day: cups.dayOf(c.day), name: c.name, nation: c.nation })) };
  if (!cup || cup.status === 'OPEN' || cup.status === 'SKIPPED') return { ...base, status: 'WAITING', groups: [], ties: [], squad: [], yours: null };
  const yours = mine ?? (await rows(db, 'SELECT id, name FROM clubs WHERE nation=$1', [country]))[0] ?? null;
  return {
    ...base, status: cup.status, youCoach: !!mine, yours: yours?.name ?? null,
    groups: (await tables(db, cup.id)).map((g, i) => ({ group: String.fromCharCode(65 + i), table: g.map((t) => ({ clubId: t.club_id, name: t.name, nation: t.nation, coach: t.coach, isYou: t.club_id === yours?.id, played: t.played, gd: t.gd, points: t.points })) })),
    ties: await cups.tiesOf(db, cup.id, yours?.id ?? null),
    squad: yours ? (await rows(db, 'SELECT p.id, p.name, p.position, p.ovr, c.name AS club FROM nation_squads s JOIN players p ON p.id=s.player_id LEFT JOIN clubs c ON c.id=p.club_id WHERE s.cup_id=$1 AND s.club_id=$2 ORDER BY p.ovr DESC, p.name', [cup.id, yours.id])) : [],
  };
}

module.exports = { drawWorldCup, closeGroups, crown, worldCupView, edition };
