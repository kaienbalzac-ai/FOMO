'use strict';
// Ranked matches: press search, meet somebody of your level at once, win points, and be paid at the end of the season.
const { transaction, HttpError } = require('./db');
const { creditClub } = require('./progression');
const { giveDiamonds } = require('./diamonds');
const { post } = require('./inbox');
const { utcDate } = require('../../shared/rules');
const { RULES, TIERS, tierOf, nextLabel, pointsFor, pointsForBot, rangeAt, carried } = require('../../shared/ranked');

const DAY = 86400000, MINUTE = 60000;
const rows = async (db, sql, params) => (await db.query(sql, params)).rows;
const lock = (db) => db.query("SELECT pg_advisory_xact_lock(hashtext('ranked'))");
const FIRST = Date.parse(`${RULES.firstSeasonUtc}T00:00:00Z`);

async function myClub(db, userId) {
  const [club] = await rows(db, 'SELECT id, name FROM clubs WHERE user_id=$1', [userId]);
  if (!club) throw new HttpError(404, 'CLUB_NOT_FOUND');
  return club;
}

// Seasons follow the calendar: four weeks each, one after the other
async function seasonAt(db, now) {
  const number = Math.floor((now.getTime() - FIRST) / (RULES.seasonDays * DAY)) + 1;
  const starts = FIRST + (number - 1) * RULES.seasonDays * DAY;
  const found = async () => (await rows(db, 'SELECT * FROM ranked_seasons WHERE number=$1', [number]))[0];
  const season = await found();
  if (season) return season;
  await db.query('INSERT INTO ranked_seasons(number, starts_utc, ends_utc) VALUES ($1,$2,$3) ON CONFLICT (number) DO NOTHING',
    [number, new Date(starts).toISOString(), new Date(starts + RULES.seasonDays * DAY).toISOString()]);
  return found();
}

// His place on the ladder. In a new season he starts below where the last one ended.
async function profileOf(db, season, clubId, now) {
  const mine = 'SELECT * FROM ranked_profiles WHERE season_id=$1 AND club_id=$2';
  const [there] = await rows(db, mine, [season.id, clubId]);
  if (there) return there;
  const [last] = await rows(db,
    `SELECT p.rp FROM ranked_profiles p JOIN ranked_seasons s ON s.id=p.season_id WHERE p.club_id=$1 AND s.number < $2 ORDER BY s.number DESC LIMIT 1`, [clubId, season.number]);
  const rp = last ? carried(last.rp) : 0;
  await db.query('INSERT INTO ranked_profiles(season_id, club_id, rp, peak_rp, reached_at_utc) VALUES ($1,$2,$3,$3,$4) ON CONFLICT DO NOTHING', [season.id, clubId, rp, now.toISOString()]);
  return (await rows(db, mine, [season.id, clubId]))[0];
}

const openMatch = async (db, clubId) => (await rows(db,
  "SELECT id FROM fixtures WHERE competition='RANKED' AND status IN ('SCHEDULED','LIVE') AND $1 IN (home_club_id, away_club_id) ORDER BY id DESC LIMIT 1", [clubId]))[0]?.id ?? null;

// Free to play now: not in a match, and none about to start
const busy = (alias) => `EXISTS (SELECT 1 FROM fixtures f WHERE ${alias} IN (f.home_club_id, f.away_club_id) AND (f.status='LIVE'
  OR (f.status='SCHEDULED' AND f.kickoff_utc BETWEEN $1::timestamptz - interval '12 minutes' AND $1::timestamptz + make_interval(mins => ${RULES.gapMinutes}))))`;

const place = (clubs, home, away) => (clubs[0] < clubs[1] ? [home, away] : [away, home]);
async function createMatch(db, season, a, b, now) {
  // Who plays at home is worked out from the two clubs and the minute, so nobody chooses it
  const [home, away] = place([a.club_id, b.club_id], ...(Math.floor(now.getTime() / 1000) % 2 ? [a, b] : [b, a]));
  const [f] = await rows(db, "INSERT INTO fixtures(competition, home_club_id, away_club_id, kickoff_utc) VALUES ('RANKED',$1,$2,$3) RETURNING id", [home.club_id, away.club_id, now.toISOString()]);
  await db.query('INSERT INTO ranked_matches(fixture_id, season_id, bot, home_before, away_before) VALUES ($1,$2,$3,$4,$5)', [f.id, season.id, home.bot || away.bot || false, home.rp ?? null, away.rp ?? null]);
  await db.query('DELETE FROM ranked_queue WHERE club_id IN ($1,$2)', [a.club_id, b.club_id]);
  return f.id;
}

// Brings together everybody who is waiting. Called every two seconds, and once when somebody starts to search.
function pairUp(pool, now) {
  return transaction(pool, async (db) => {
    if (!(await rows(db, 'SELECT 1 FROM ranked_queue LIMIT 1')).length) return 0;
    await lock(db);
    const season = await seasonAt(db, now), at = now.toISOString();
    await db.query(`DELETE FROM ranked_queue q WHERE q.seen_at_utc < $1::timestamptz - make_interval(secs => ${RULES.seenSeconds}) OR ${busy('q.club_id')}`, [at]);
    const waiting = await rows(db, 'SELECT q.club_id, q.queued_at_utc, p.rp FROM ranked_queue q JOIN ranked_profiles p ON p.club_id=q.club_id AND p.season_id=$1 ORDER BY q.queued_at_utc, q.club_id', [season.id]);
    const today = await rows(db,
      `SELECT LEAST(f.home_club_id, f.away_club_id) AS a, GREATEST(f.home_club_id, f.away_club_id) AS b, count(*)::int AS n FROM ranked_matches r JOIN fixtures f ON f.id=r.fixture_id
        WHERE f.kickoff_utc >= $1::date AND NOT r.bot GROUP BY 1, 2`, [at]);
    const met = (x, y) => today.find((t) => (t.a === x && t.b === y) || (t.a === y && t.b === x))?.n ?? 0;
    const done = new Set();
    let made = 0;
    for (const w of waiting) {
      if (done.has(w.club_id)) continue;
      const seconds = (now - w.queued_at_utc) / 1000, range = rangeAt(seconds);
      const foe = waiting.filter((o) => o !== w && !done.has(o.club_id) && Math.abs(o.rp - w.rp) <= range && met(o.club_id, w.club_id) < RULES.samePairPerDay)
        .sort((x, y) => Math.abs(x.rp - w.rp) - Math.abs(y.rp - w.rp))[0];
      if (foe) await createMatch(db, season, w, foe, now);
      else if (seconds >= RULES.bot.afterSeconds && w.rp < RULES.bot.below) {
        // Nobody is there: a bot of about the same strength
        const [bot] = await rows(db,
          `SELECT c.id AS club_id FROM clubs c JOIN (SELECT club_id, avg(ovr) AS ovr, count(*) AS n FROM players WHERE club_id IS NOT NULL GROUP BY club_id) s ON s.club_id=c.id
            WHERE c.user_id IS NULL AND c.nation IS NULL AND s.n >= 16 AND NOT ${busy('c.id')}
            ORDER BY abs(s.ovr - (SELECT avg(ovr) FROM players WHERE club_id=$2)) + random() * 3 LIMIT 1`, [at, w.club_id]);
        if (!bot) continue;
        await createMatch(db, season, w, { ...bot, bot: true }, now);
      } else continue;
      made += 1;
      done.add(w.club_id);
      if (foe) done.add(foe.club_id);
    }
    return made;
  });
}

async function search(pool, userId, now) {
  await transaction(pool, async (db) => {
    const club = await myClub(db, userId);
    await lock(db);
    if (await openMatch(db, club.id)) return;
    const season = await seasonAt(db, now), at = now.toISOString();
    if (season.ends_utc - now < RULES.closeMinutes * MINUTE) throw new HttpError(409, 'RANKED_SEASON_ENDING');
    if ((await rows(db, `SELECT ${busy('$2::uuid')} AS yes`, [at, club.id]))[0].yes) throw new HttpError(409, 'RANKED_MATCH_SOON');
    const [{ n, keepers }] = await rows(db, "SELECT count(*)::int AS n, count(*) FILTER (WHERE position='GK')::int AS keepers FROM players WHERE club_id=$1", [club.id]);
    if (n < 11 || !keepers) throw new HttpError(409, 'RANKED_NEEDS_ELEVEN');
    await profileOf(db, season, club.id, now);
    await db.query('INSERT INTO ranked_queue(club_id, queued_at_utc, seen_at_utc) VALUES ($1,$2,$2) ON CONFLICT (club_id) DO UPDATE SET seen_at_utc=EXCLUDED.seen_at_utc', [club.id, at]);
  });
  await pairUp(pool, now);
  return rankedView(pool, userId, now);
}

async function cancel(pool, userId, now) {
  const club = await myClub(pool, userId);
  await pool.query('DELETE FROM ranked_queue WHERE club_id=$1', [club.id]);
  return rankedView(pool, userId, now);
}

// Inside the transaction that saves the match: new points for both sides
async function settleMatch(db, f, result) {
  await lock(db);
  const [m] = await rows(db, 'SELECT r.*, s.number FROM ranked_matches r JOIN ranked_seasons s ON s.id=r.season_id WHERE r.fixture_id=$1 FOR UPDATE OF r', [f.id]);
  if (!m || m.home_delta !== null || m.away_delta !== null) return;
  const deltas = {}, money = { home: 0, away: 0 };
  for (const [side, foe] of [['home', 'away'], ['away', 'home']]) {
    const before = m[`${side}_before`], clubId = f[`${side}_club_id`];
    if (before === null) continue;
    const got = !result.winner ? 0.5 : result.winner === side ? 1 : 0;
    // The points he has now count, in case another match ended in between
    const [p] = await rows(db, 'SELECT rp FROM ranked_profiles WHERE season_id=$1 AND club_id=$2 FOR UPDATE', [m.season_id, clubId]);
    const delta = Math.max(-p.rp, m.bot ? pointsForBot(p.rp, got) : pointsFor(before, m[`${foe}_before`], got));
    deltas[side] = delta;
    await db.query(
      `UPDATE ranked_profiles SET rp=rp+$3, peak_rp=GREATEST(peak_rp, rp+$3), wins=wins+$4, draws=draws+$5, losses=losses+$6,
              streak=CASE WHEN $4=1 THEN streak+1 ELSE 0 END, reached_at_utc=CASE WHEN $3=0 THEN reached_at_utc ELSE $7::timestamptz END WHERE season_id=$1 AND club_id=$2`,
      [m.season_id, clubId, delta, got === 1 ? 1 : 0, got === 0.5 ? 1 : 0, got === 0 ? 1 : 0, f.kickoff_utc.toISOString()]);
    // The first matches of a day also pay a little at once
    const [{ n }] = await rows(db,
      `SELECT count(*)::int AS n FROM ranked_matches r JOIN fixtures x ON x.id=r.fixture_id WHERE x.status='FINISHED' AND x.kickoff_utc >= $2::date AND x.kickoff_utc <= $2::timestamptz
          AND $1 IN (x.home_club_id, x.away_club_id)`, [clubId, f.kickoff_utc.toISOString()]);
    const [{ user_id: userId }] = await rows(db, 'SELECT user_id FROM clubs WHERE id=$1', [clubId]);
    if (userId && n < RULES.daily.matches) { money[side] = got === 1 ? RULES.daily.winCr : RULES.daily.otherCr; await creditClub(db, userId, money[side], 'RANKED'); }
  }
  await db.query('UPDATE ranked_matches SET home_delta=$2, away_delta=$3, home_cr=$4, away_cr=$5 WHERE fixture_id=$1', [f.id, deltas.home ?? null, deltas.away ?? null, money.home, money.away]);
}

const TABLE = `SELECT p.club_id, c.name, p.rp, p.wins, p.draws, p.losses, row_number() OVER (ORDER BY p.rp DESC, p.reached_at_utc, p.club_id)::int AS place
  FROM ranked_profiles p JOIN clubs c ON c.id=p.club_id WHERE p.season_id=$1 AND p.wins + p.draws + p.losses > 0 AND c.user_id IS NOT NULL`;

// Pays every season that is over, once
function settleSeasons(pool, now) {
  return transaction(pool, async (db) => {
    const [season] = await rows(db, `SELECT s.* FROM ranked_seasons s WHERE s.settled_at_utc IS NULL AND s.ends_utc <= $1
      AND NOT EXISTS (SELECT 1 FROM ranked_matches r JOIN fixtures f ON f.id=r.fixture_id WHERE r.season_id=s.id AND f.status <> 'FINISHED') ORDER BY s.number LIMIT 1 FOR UPDATE SKIP LOCKED`, [now.toISOString()]);
    if (!season) return false;
    for (const t of await rows(db, TABLE, [season.id])) {
      const tier = tierOf(t.rp), played = t.wins + t.draws + t.losses;
      const { cr, diamonds } = TIERS[tier.index], [moreCr, moreDiamonds] = RULES.champions[t.place] ?? [0, 0];
      const paid = played >= RULES.minMatches ? { cr: cr + moreCr, diamonds: diamonds + moreDiamonds } : { cr: 0, diamonds: 0 };
      await db.query('UPDATE ranked_profiles SET place=$3, prize_cr=$4, prize_diamonds=$5 WHERE season_id=$1 AND club_id=$2', [season.id, t.club_id, t.place, paid.cr, paid.diamonds]);
      const [{ user_id: userId }] = await rows(db, 'SELECT user_id FROM clubs WHERE id=$1', [t.club_id]);
      await creditClub(db, userId, paid.cr, 'RANKED');
      await giveDiamonds(db, userId, paid.diamonds, 'RANKED', now, `ranked:${season.number}`);
      await post(db, userId, 'RANKED_SEASON', `ranked:${season.number}`, { season: season.number, place: t.place, tier: tier.label, rp: t.rp, next: carried(t.rp), ...paid, matches: played, needed: RULES.minMatches }, now);
    }
    await db.query('UPDATE ranked_seasons SET settled_at_utc=$2 WHERE id=$1', [season.id, now.toISOString()]);
    return true;
  });
}

async function rankedView(pool, userId, now) {
  const club = await myClub(pool, userId), season = await seasonAt(pool, now), at = now.toISOString();
  await pool.query('UPDATE ranked_queue SET seen_at_utc=$2 WHERE club_id=$1', [club.id, at]);
  const [mine] = await rows(pool, 'SELECT * FROM ranked_profiles WHERE season_id=$1 AND club_id=$2', [season.id, club.id]);
  const [last] = mine ? [] : await rows(pool, 'SELECT p.rp FROM ranked_profiles p JOIN ranked_seasons s ON s.id=p.season_id WHERE p.club_id=$1 AND s.number < $2 ORDER BY s.number DESC LIMIT 1', [club.id, season.number]);
  const rp = mine?.rp ?? (last ? carried(last.rp) : 0), table = await rows(pool, TABLE, [season.id]);
  const [queue] = await rows(pool, 'SELECT queued_at_utc FROM ranked_queue WHERE club_id=$1', [club.id]);
  const waited = queue ? Math.max(0, Math.floor((now - queue.queued_at_utc) / 1000)) : 0;
  const recent = await rows(pool,
    `SELECT r.*, f.id, f.home_club_id=$1 AS home, o.name AS foe, m.home_goals, m.away_goals FROM ranked_matches r JOIN fixtures f ON f.id=r.fixture_id JOIN matches m ON m.fixture_id=f.id
       JOIN clubs o ON o.id=CASE WHEN f.home_club_id=$1 THEN f.away_club_id ELSE f.home_club_id END
      WHERE $1 IN (f.home_club_id, f.away_club_id) AND f.status='FINISHED' ORDER BY f.kickoff_utc DESC, f.id DESC LIMIT 10`, [club.id]);
  const [{ n: today }] = await rows(pool, `SELECT count(*)::int AS n FROM ranked_matches r JOIN fixtures f ON f.id=r.fixture_id WHERE f.status='FINISHED' AND f.kickoff_utc >= $2::date AND $1 IN (f.home_club_id, f.away_club_id)`, [club.id, at]);
  const past = await rows(pool, 'SELECT s.number, p.rp, p.place, p.prize_cr, p.prize_diamonds FROM ranked_profiles p JOIN ranked_seasons s ON s.id=p.season_id WHERE p.club_id=$1 AND p.place IS NOT NULL ORDER BY s.number DESC LIMIT 12', [club.id]);
  const row = (t) => ({ place: t.place, clubId: t.club_id, club: t.name, rp: t.rp, tier: tierOf(t.rp).label, tierId: tierOf(t.rp).id, won: t.wins, drawn: t.draws, lost: t.losses, you: t.club_id === club.id });
  return {
    season: { number: season.number, endsUtc: season.ends_utc.toISOString() },
    rp, tier: tierOf(rp), next: nextLabel(rp), peak: tierOf(mine?.peak_rp ?? rp).label,
    won: mine?.wins ?? 0, drawn: mine?.draws ?? 0, lost: mine?.losses ?? 0, streak: mine?.streak ?? 0,
    place: table.find((t) => t.club_id === club.id)?.place ?? null, managers: table.length, table: table.slice(0, 10).map(row),
    searching: queue ? { seconds: waited, range: rangeAt(waited), botIn: rp < RULES.bot.below ? Math.max(0, RULES.bot.afterSeconds - waited) : null } : null,
    fixtureId: (await openMatch(pool, club.id))?.toString() ?? null,
    recent: recent.map((r) => { const [side, foe] = r.home ? ['home', 'away'] : ['away', 'home']; return { fixtureId: String(r.id), opponent: r.foe, bot: r.bot, goalsFor: r[`${side}_goals`], goalsAgainst: r[`${foe}_goals`], delta: r[`${side}_delta`], before: r[`${side}_before`], cr: r[`${side}_cr`] }; }),
    prizes: TIERS.map((t) => ({ id: t.id, name: t.name, from: t.from, cr: t.cr, diamonds: t.diamonds })),
    champions: Object.entries(RULES.champions).map(([p, [cr, diamonds]]) => ({ place: Number(p), cr, diamonds })),
    past: past.map((p) => ({ season: p.number, tier: tierOf(p.rp).label, tierId: tierOf(p.rp).id, rp: p.rp, place: p.place, cr: Number(p.prize_cr), diamonds: p.prize_diamonds })),
    rules: { minMatches: RULES.minMatches, abilityCap: RULES.abilityCap, dailyLeft: Math.max(0, RULES.daily.matches - today), winCr: RULES.daily.winCr, botWin: RULES.bot.win, botCap: RULES.bot.cap, day: utcDate(now) },
  };
}

module.exports = { search, cancel, pairUp, settleMatch, settleSeasons, rankedView, seasonAt };
