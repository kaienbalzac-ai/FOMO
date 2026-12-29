'use strict';
const crypto = require('node:crypto');
const { botClubName } = require('../../shared/clubNames');
const { config } = require('../../shared/rules');
const { transaction } = require('./db');
const { seedClub } = require('./squad');

const GROUP = config.pyramid.clubsPerGroup;
const DIVISIONS = config.pyramid.divisions; // Apex first

function shuffle(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

function kickoff(startsUtc, matchday, time) {
  const day = new Date(startsUtc.getTime() + (matchday - 1) * 86400000).toISOString().slice(0, 10);
  return `${day}T${time}:00Z`;
}

// Circle method: 13 rounds, then the same pairs with home and away swapped.
function doubleRoundRobin(ids) {
  const n = ids.length, ring = ids.slice(1), first = [];
  for (let r = 0; r < n - 1; r++) {
    const row = [ids[0], ...ring];
    first.push(Array.from({ length: n / 2 }, (_, i) => {
      const pair = [row[i], row[n - 1 - i]];
      return (i === 0 ? r % 2 : i % 2) ? pair.reverse() : pair;
    }));
    ring.unshift(ring.pop());
  }
  return [...first, ...first.map((round) => round.map(([h, a]) => [a, h]))];
}

async function createSeason(db, year, number, status = 'ACTIVE') {
  const days = config.calendar.season_days;
  const starts = new Date(Date.UTC(year, 0, 1 + (number - 1) * days));
  const { rows } = await db.query(
    'INSERT INTO seasons(year, number, starts_utc, days, status) VALUES ($1,$2,$3,$4,$5) RETURNING id',
    [year, number, starts.toISOString(), days, status]);
  return rows[0].id;
}

async function insertFixture(db, f) {
  const { rows } = await db.query(
    `INSERT INTO fixtures(season_id, competition, league_id, matchday, home_club_id, away_club_id, kickoff_utc)
     VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
    [f.seasonId, f.competition, f.leagueId ?? null, f.matchday, f.home, f.away, f.kickoffUtc]);
  return rows[0].id;
}

// Serialises bot-slot changes (scheduling and takeovers) per continent
const lockSlots = (db, continentId) => db.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`slots:${continentId}`]);

async function createBot(db, continentId, divisionId) {
  let name;
  do name = botClubName((n) => crypto.randomInt(n));
  while ((await db.query('SELECT 1 FROM clubs WHERE name=$1 LIMIT 1', [name])).rows.length);
  const id = (await db.query('INSERT INTO clubs(name, continent, current_division) VALUES ($1,$2,$3) RETURNING id',
    [name, continentId, divisionId])).rows[0].id;
  await seedClub(db, id);
  return id;
}

// Humans are dealt evenly across groups, then bots fill the gaps. Surplus bots sit the season out.
async function composeGroups(db, continentId) {
  const clubs = (await db.query('SELECT id, current_division AS division, user_id FROM clubs WHERE continent=$1 AND nation IS NULL', [continentId])).rows;
  const plan = DIVISIONS.map((division) => {
    const humans = shuffle(clubs.filter((c) => c.user_id && c.division === division.id));
    const count = division.id === 'DIV_TERRA' ? Math.floor(humans.length / GROUP) + 1 : Math.ceil(humans.length / GROUP);
    const groups = Array.from({ length: count }, () => []);
    humans.forEach((c, i) => groups[i % count].push(c.id));
    const own = shuffle(clubs.filter((c) => !c.user_id && c.division === division.id)).map((c) => c.id);
    for (const g of groups) while (g.length < GROUP && own.length) g.push(own.shift());
    return { division, groups, spare: own };
  });
  const spare = shuffle(plan.flatMap((p) => p.spare));
  for (const { division, groups } of plan) {
    for (const g of groups) {
      while (g.length < GROUP) {
        const id = spare.pop() ?? await createBot(db, continentId, division.id);
        await db.query('UPDATE clubs SET current_division=$2 WHERE id=$1', [id, division.id]);
        g.push(id);
      }
    }
  }
  return plan;
}

// Writes the season's groups and all 26 matchdays for one continent.
async function scheduleLeaguesInTransaction(db, seasonId, continentId) {
  const continent = config.continents.find((c) => c.id === continentId);
  if (!continent) throw new Error(`Unknown continent: ${continentId}`);
  await lockSlots(db, continentId);
  const season = (await db.query('SELECT starts_utc, status FROM seasons WHERE id=$1', [seasonId])).rows[0];
  if (!season || season.status !== 'ACTIVE') throw new Error('Cannot schedule an inactive season');
  let leagues = 0;
  for (const { division, groups } of await composeGroups(db, continentId)) {
    for (const [g, members] of groups.entries()) {
      const order = shuffle(members);
      // UNIQUE(season, continent, division, group) makes a second run fail and roll back
      const leagueId = (await db.query(
        'INSERT INTO leagues(season_id, continent, division, group_no) VALUES ($1,$2,$3,$4) RETURNING id',
        [seasonId, continentId, division.id, g + 1])).rows[0].id;
      for (const [i, id] of order.entries()) {
        await db.query('INSERT INTO league_entries(league_id, season_id, continent, club_id, slot) VALUES ($1,$2,$3,$4,$5)',
          [leagueId, seasonId, continentId, id, i + 1]);
      }
      for (const [r, round] of doubleRoundRobin(order).entries()) {
        for (const [home, away] of round) {
          await insertFixture(db, { seasonId, competition: 'LEAGUE', leagueId, matchday: r + 1, home, away,
            kickoffUtc: kickoff(season.starts_utc, r + 1, continent.domesticKickoffUtc) });
        }
      }
      leagues++;
    }
  }
  await db.query(
    `WITH bot_players AS (
       SELECT p.id, p.ovr, p.price_factor,
              row_number() OVER (PARTITION BY p.club_id ORDER BY p.ovr DESC, p.id) AS rank
         FROM players p
         JOIN clubs c ON c.id=p.club_id
         JOIN league_entries e ON e.club_id=c.id AND e.season_id=$1 AND e.continent=$2
        WHERE c.user_id IS NULL
     )
     INSERT INTO recruitment_market(player_id, listing_type, asking_fee_cr)
     SELECT id, 'TRANSFER_LIST', GREATEST(1000, ROUND(ovr * price_factor * 1000)::BIGINT)
       FROM bot_players WHERE rank <= 2
     ON CONFLICT (player_id) DO UPDATE
       SET listing_type='TRANSFER_LIST', asking_fee_cr=EXCLUDED.asking_fee_cr`,
    [seasonId, continentId]);
  return leagues;
}

function scheduleLeagues(pool, seasonId, continentId) {
  return transaction(pool, (db) => scheduleLeaguesInTransaction(db, seasonId, continentId));
}

function cupDay(round, totalRounds) {
  const { first, final } = config.locCup.matchDays;
  return totalRounds === 1 ? final : first + Math.floor((round - 1) * (final - first) / (totalRounds - 1));
}

// Draws the next LoC Cup round once the previous one is finished. Safe to call repeatedly.
async function drawCupRoundInTransaction(db, seasonId, continentId) {
  const continent = config.continents.find((c) => c.id === continentId);
  if (!continent) throw new Error(`Unknown continent: ${continentId}`);
  await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`cup:${seasonId}:${continentId}`]);
  const entrants = (await db.query(
    `SELECT e.club_id AS id, l.division FROM league_entries e JOIN leagues l ON l.id = e.league_id
      WHERE e.season_id=$1 AND e.continent=$2`, [seasonId, continentId])).rows;
  if (entrants.length < 2) return 0;
  const played = (await db.query(
    `SELECT f.status, f.matchday, f.home_club_id, f.away_club_id, m.winner_club_id
       FROM fixtures f JOIN clubs c ON c.id = f.home_club_id LEFT JOIN matches m ON m.fixture_id = f.id
      WHERE f.season_id=$1 AND f.competition='LOC_CUP' AND c.continent=$2`, [seasonId, continentId])).rows;
  if (played.some((f) => f.status !== 'FINISHED')) return 0;

  const out = new Set(played.map((f) => (f.winner_club_id === f.home_club_id ? f.away_club_id : f.home_club_id)));
  const alive = entrants.filter((e) => !out.has(e.id));
  if (alive.length < 2) return 0;

  const rounds = Math.ceil(Math.log2(entrants.length));
  const tier = (e) => DIVISIONS.find((d) => d.id === e.division).tier;
  let drawn = shuffle(alive);
  if (!played.length) {
    const byes = 2 ** rounds - entrants.length;
    drawn = shuffle([...drawn].sort((a, b) => tier(a) - tier(b)).slice(byes)); // stable: random within a tier
  }
  const round = new Set(played.map((f) => f.matchday)).size + 1;
  const matchday = cupDay(round, rounds);
  const season = (await db.query('SELECT starts_utc FROM seasons WHERE id=$1', [seasonId])).rows[0];
  for (let i = 0; i + 1 < drawn.length; i += 2) {
    let [home, away] = [drawn[i], drawn[i + 1]];
    if (tier(away) > tier(home)) [home, away] = [away, home]; // lower division hosts
    await insertFixture(db, { seasonId, competition: 'LOC_CUP', matchday, home: home.id, away: away.id,
      kickoffUtc: kickoff(season.starts_utc, matchday, continent.locKickoffUtc) });
  }
  return Math.floor(drawn.length / 2);
}

function drawCupRound(pool, seasonId, continentId) {
  return transaction(pool, (db) => drawCupRoundInTransaction(db, seasonId, continentId));
}

module.exports = {
  shuffle, createBot, kickoff, insertFixture, lockSlots, createSeason, scheduleLeagues, scheduleLeaguesInTransaction,
  drawCupRound, drawCupRoundInTransaction, doubleRoundRobin, cupDay,
};
