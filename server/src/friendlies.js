'use strict';
const { post } = require('./inbox');
// Friendly matches between two clubs. They pay nothing and change no table, morale or partnership.
const { config } = require('../../shared/rules');
const { transaction, HttpError } = require('./db');

const RULES = config.friendlies;
const MINUTE = 60000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const rows = async (db, sql, params) => (await db.query(sql, params)).rows;

async function myClub(db, userId) {
  const [club] = await rows(db, 'SELECT id, managed_since_utc FROM clubs WHERE user_id=$1', [userId]);
  if (!club) throw new HttpError(404, 'CLUB_NOT_FOUND');
  return club;
}

// null means "shortly after it is accepted"
function parseKickoff(value, now) {
  if (value === undefined || value === null || value === '') return null;
  // A time without a zone would mean different things on phone and server
  const at = typeof value === 'string' && /^\d{4}-\d\d-\d\dT.*(Z|[+-]\d\d:\d\d)$/.test(value) ? new Date(value) : new Date(NaN);
  if (Number.isNaN(at.getTime())) throw new HttpError(400, 'BAD_KICKOFF');
  if (at <= now) throw new HttpError(400, 'KICKOFF_IN_PAST');
  if (at - now > RULES.maxDaysAhead * 24 * 60 * MINUTE) throw new HttpError(400, 'KICKOFF_TOO_FAR');
  return at;
}

// Locking both clubs, in id order, makes every change to their friendlies wait its turn
const lockClubs = (db, a, b) => db.query('SELECT id FROM clubs WHERE id IN ($1,$2) ORDER BY id FOR UPDATE', [a, b]);

// Challenges nobody answered before their kickoff time
const expire = (db, clubId, now) => db.query(
  `UPDATE friendly_challenges SET status='CANCELLED', updated_at_utc=$2
    WHERE status='PENDING' AND proposed_kickoff_utc <= $2 AND (challenger_club_id=$1 OR opponent_club_id=$1)`,
  [clubId, now.toISOString()]);

async function checkClash(db, a, b, kickoff, except = 0) {
  const near = await rows(db,
    `SELECT f.competition FROM fixtures f
      WHERE f.status IN ('SCHEDULED','LIVE') AND f.id <> $6
        AND (f.home_club_id IN ($1,$2) OR f.away_club_id IN ($1,$2))
        AND abs(extract(epoch FROM f.kickoff_utc - $3::timestamptz))
            < 60 * CASE WHEN f.competition='FRIENDLY' THEN $4::int ELSE $5::int END`,
    [a, b, kickoff.toISOString(), RULES.friendlyGapMinutes, RULES.officialMatchGapMinutes, except]);
  if (near.some((f) => f.competition !== 'FRIENDLY')) throw new HttpError(409, 'FRIENDLY_CLASHES_OFFICIAL');
  if (near.length) throw new HttpError(409, 'FRIENDLY_CLASHES_FRIENDLY');
}

async function confirm(db, c, now) {
  const kickoff = c.proposed_kickoff_utc ?? new Date(now.getTime() + RULES.instantDelayMinutes * MINUTE);
  if (kickoff <= now) throw new HttpError(409, 'KICKOFF_IN_PAST');
  await checkClash(db, c.challenger_club_id, c.opponent_club_id, kickoff);
  const [fixture] = await rows(db,
    `INSERT INTO fixtures(competition, home_club_id, away_club_id, kickoff_utc) VALUES ('FRIENDLY',$1,$2,$3) RETURNING id`,
    [c.challenger_club_id, c.opponent_club_id, kickoff.toISOString()]);
  await db.query(
    `UPDATE friendly_challenges SET status='SCHEDULED', fixture_id=$2, proposed_kickoff_utc=$3, updated_at_utc=$4 WHERE id=$1`,
    [c.id, fixture.id, kickoff.toISOString(), now.toISOString()]);
}

// Takes an agreed friendly off the calendar
async function dropFixture(db, c, status, now) {
  await db.query('UPDATE friendly_challenges SET status=$2, fixture_id=NULL, updated_at_utc=$3 WHERE id=$1',
    [c.id, status, now.toISOString()]);
  if (c.fixture_id) await db.query("DELETE FROM fixtures WHERE id=$1 AND status='SCHEDULED'", [c.fixture_id]);
}

// Tells the other manager about a challenge or an answer
async function tell(db, c, clubId, kind, now) {
  const [me] = await rows(db, 'SELECT name FROM clubs WHERE id=$1', [clubId]);
  const [other] = await rows(db, 'SELECT user_id FROM clubs WHERE id=$1', [c.challenger_club_id === clubId ? c.opponent_club_id : c.challenger_club_id]);
  await post(db, other.user_id, kind, `friendly:${c.id}:${kind}:${now.getTime()}`, { club: me.name, kickoffUtc: c.proposed_kickoff_utc?.toISOString() ?? null }, now);
}

async function summary(db, id, clubId) {
  return (await list(db, clubId, 'c.id=$2', [id]))[0];
}

async function list(db, clubId, where, params = []) {
  const found = await rows(db,
    `SELECT c.id, c.status, c.challenger_club_id=$1 AS is_home, c.proposed_by_club_id=$1 AS mine, c.proposed_kickoff_utc,
            c.updated_at_utc, o.id AS opponent_id, o.name AS opponent_name, o.user_id IS NULL AS opponent_bot,
            f.id AS fixture_id, f.status AS fixture_status, m.home_goals, m.away_goals
       FROM friendly_challenges c
       JOIN clubs o ON o.id = CASE WHEN c.challenger_club_id=$1 THEN c.opponent_club_id ELSE c.challenger_club_id END
       LEFT JOIN fixtures f ON f.id=c.fixture_id
       LEFT JOIN matches m ON m.fixture_id=f.id
      WHERE (c.challenger_club_id=$1 OR c.opponent_club_id=$1) AND ${where}`, [clubId, ...params]);
  return found.map((r) => ({
    id: String(r.id), status: r.status, side: r.is_home ? 'home' : 'away', awaitingYou: r.status === 'PENDING' && !r.mine,
    opponent: { clubId: r.opponent_id, name: r.opponent_name, isBot: r.opponent_bot },
    kickoffUtc: r.proposed_kickoff_utc?.toISOString() ?? null,
    fixtureId: r.fixture_id === null ? null : String(r.fixture_id),
    fixtureStatus: r.fixture_status,
    // Like every other read route, a live score is watched, not read here
    score: r.fixture_status === 'FINISHED' ? { home: r.home_goals, away: r.away_goals } : null,
  }));
}

async function getFriendlies(pool, userId, now) {
  const club = await myClub(pool, userId);
  await expire(pool, club.id, now);
  // A club taken over from a bot starts with an empty history
  const since = new Date(Math.max(now.getTime() - RULES.declinedShownDays * 24 * 60 * MINUTE, club.managed_since_utc?.getTime() ?? 0));
  const from = club.managed_since_utc?.toISOString() ?? null;
  return {
    incoming: await list(pool, club.id, "c.status='PENDING' AND c.proposed_by_club_id<>$1 ORDER BY c.updated_at_utc DESC"),
    outgoing: await list(pool, club.id,
      `c.proposed_by_club_id=$1 AND (c.status='PENDING' OR (c.status='DECLINED' AND c.updated_at_utc >= $2::timestamptz))
       ORDER BY c.updated_at_utc DESC LIMIT 20`, [since.toISOString()]),
    scheduled: await list(pool, club.id, "c.status='SCHEDULED' ORDER BY f.kickoff_utc"),
    recent: await list(pool, club.id,
      "c.status='COMPLETED' AND ($2::timestamptz IS NULL OR f.kickoff_utc >= $2::timestamptz) ORDER BY f.kickoff_utc DESC LIMIT 10", [from]),
    rules: { instantDelayMinutes: RULES.instantDelayMinutes, maxDaysAhead: RULES.maxDaysAhead },
  };
}

// Real managers first, then bots
async function findOpponents(db, userId, search = '') {
  const club = await myClub(db, userId);
  const found = await rows(db,
    `SELECT c.id, c.name, c.continent, c.current_division, c.user_id IS NULL AS bot FROM clubs c
      WHERE c.id<>$1 AND strpos(lower(c.name), lower($2)) > 0
        AND (SELECT count(*) FROM players p WHERE p.club_id=c.id) >= 11
      ORDER BY c.user_id IS NULL, lower(c.name), c.id LIMIT 20`, [club.id, String(search).trim().slice(0, 48)]);
  return { opponents: found.map((c) => ({ clubId: c.id, name: c.name, continent: c.continent, division: c.current_division, isBot: c.bot })) };
}

async function createChallenge(pool, userId, body, now) {
  const { opponentClubId } = body;
  if (typeof opponentClubId !== 'string' || !UUID.test(opponentClubId)) throw new HttpError(400, 'BAD_OPPONENT');
  const kickoff = parseKickoff(body.kickoffUtc, now);
  return transaction(pool, async (db) => {
    const club = await myClub(db, userId);
    if (club.id === opponentClubId.toLowerCase()) throw new HttpError(400, 'CANNOT_CHALLENGE_SELF');
    await lockClubs(db, club.id, opponentClubId);
    const [opponent] = await rows(db, 'SELECT id, user_id FROM clubs WHERE id=$1', [opponentClubId]);
    if (!opponent) throw new HttpError(404, 'OPPONENT_NOT_FOUND');
    await expire(db, club.id, now);
    const open = await rows(db,
      `SELECT challenger_club_id, opponent_club_id FROM friendly_challenges
        WHERE status IN ('PENDING','SCHEDULED') AND (challenger_club_id=$1 OR (challenger_club_id=$2 AND opponent_club_id=$1))`,
      [club.id, opponent.id]);
    if (open.some((c) => c.challenger_club_id === opponent.id || c.opponent_club_id === opponent.id)) {
      throw new HttpError(409, 'FRIENDLY_ALREADY_OPEN');
    }
    if (open.length >= RULES.maxOpenChallenges) throw new HttpError(409, 'TOO_MANY_FRIENDLIES');
    if (kickoff) await checkClash(db, club.id, opponent.id, kickoff);
    const [c] = await rows(db,
      `INSERT INTO friendly_challenges(challenger_club_id, opponent_club_id, proposed_by_club_id, proposed_kickoff_utc, created_at_utc, updated_at_utc)
       VALUES ($1,$2,$1,$3,$4,$4) RETURNING *`,
      [club.id, opponent.id, kickoff?.toISOString() ?? null, now.toISOString()]);
    if (!opponent.user_id) await confirm(db, c, now); // bots always say yes
    else await tell(db, c, club.id, 'CHALLENGE', now);
    return summary(db, c.id, club.id);
  });
}

// Loads one of my challenges with both clubs and the row locked
async function change(pool, userId, id, fn) {
  return transaction(pool, async (db) => {
    const club = await myClub(db, userId);
    const mine = 'SELECT * FROM friendly_challenges WHERE id=$1 AND (challenger_club_id=$2 OR opponent_club_id=$2)';
    const [seen] = await rows(db, mine, [id, club.id]);
    if (!seen) throw new HttpError(404, 'FRIENDLY_NOT_FOUND');
    await lockClubs(db, seen.challenger_club_id, seen.opponent_club_id);
    const [c] = await rows(db, `${mine} FOR UPDATE`, [id, club.id]);
    await fn(db, c, club);
    return summary(db, id, club.id);
  });
}

function mustBeAsked(c, club) {
  if (c.status !== 'PENDING') throw new HttpError(409, 'FRIENDLY_NOT_PENDING');
  if (c.proposed_by_club_id === club.id) throw new HttpError(403, 'FRIENDLY_NOT_YOURS_TO_ANSWER');
}

// Open for changes: waiting for an answer, or agreed and not about to start
function mustBeOpen(c, now) {
  if (c.status !== 'PENDING' && c.status !== 'SCHEDULED') throw new HttpError(409, 'FRIENDLY_CLOSED');
  if (c.status === 'SCHEDULED' && c.proposed_kickoff_utc - now < RULES.lockMinutes * MINUTE) throw new HttpError(409, 'FRIENDLY_LOCKED');
}

const accept = (pool, userId, id, now) => change(pool, userId, id, async (db, c, club) => {
  mustBeAsked(c, club);
  await confirm(db, c, now);
  await tell(db, c, club.id, 'CHALLENGE_YES', now);
});

const decline = (pool, userId, id, now) => change(pool, userId, id, async (db, c, club) => {
  mustBeAsked(c, club);
  await dropFixture(db, c, 'DECLINED', now);
  await tell(db, c, club.id, 'CHALLENGE_NO', now);
});

const cancel = (pool, userId, id, now) => change(pool, userId, id, async (db, c, club) => {
  mustBeOpen(c, now);
  if (c.status === 'PENDING' && c.proposed_by_club_id !== club.id) throw new HttpError(403, 'FRIENDLY_NOT_YOURS_TO_ANSWER');
  await dropFixture(db, c, 'CANCELLED', now);
});

// A new time always needs the other club's yes, even if the old one was agreed
const schedule = (pool, userId, id, body, now) => {
  const kickoff = parseKickoff(body.kickoffUtc, now);
  return change(pool, userId, id, async (db, c, club) => {
    mustBeOpen(c, now);
    await dropFixture(db, c, 'PENDING', now);
    if (kickoff) await checkClash(db, c.challenger_club_id, c.opponent_club_id, kickoff);
    await db.query('UPDATE friendly_challenges SET proposed_by_club_id=$2, proposed_kickoff_utc=$3 WHERE id=$1',
      [c.id, club.id, kickoff?.toISOString() ?? null]);
    const other = c.challenger_club_id === club.id ? c.opponent_club_id : c.challenger_club_id;
    const [{ bot }] = await rows(db, 'SELECT user_id IS NULL AS bot FROM clubs WHERE id=$1', [other]);
    if (bot) await confirm(db, { ...c, proposed_kickoff_utc: kickoff }, now);
    else await tell(db, { ...c, proposed_kickoff_utc: kickoff }, club.id, 'CHALLENGE', now);
  });
};

// Skips the wait for a friendly against a bot. Against a real manager both sides must be there to play.
async function instant(pool, userId, id, now) {
  const club = await myClub(pool, userId);
  const [c] = await list(pool, club.id, 'c.id=$2', [id]);
  if (!c) throw new HttpError(404, 'FRIENDLY_NOT_FOUND');
  if (!c.opponent.isBot) throw new HttpError(409, 'INSTANT_BOTS_ONLY');
  if (c.status !== 'SCHEDULED' || !await require('./runner').playNow(pool, c.fixtureId, now)) throw new HttpError(409, 'FRIENDLY_CLOSED');
  return summary(pool, id, club.id);
}

// Kick-off now, to be watched and managed live. Only against a bot: a real manager needs time to get ready.
async function start(pool, userId, id, now) {
  return transaction(pool, async (db) => {
    const club = await myClub(db, userId);
    const [seen] = await list(db, club.id, 'c.id=$2', [id]);
    if (!seen) throw new HttpError(404, 'FRIENDLY_NOT_FOUND');
    if (!seen.opponent.isBot) throw new HttpError(409, 'INSTANT_BOTS_ONLY');
    await lockClubs(db, club.id, seen.opponent.clubId);
    const [f] = await rows(db, "SELECT id FROM fixtures WHERE id=$1 AND status='SCHEDULED' FOR UPDATE", [seen.fixtureId]);
    if (!f) throw new HttpError(409, 'FRIENDLY_CLOSED');
    await checkClash(db, club.id, seen.opponent.clubId, now, f.id);
    await db.query('UPDATE fixtures SET kickoff_utc=$2 WHERE id=$1', [f.id, now.toISOString()]);
    await db.query('UPDATE friendly_challenges SET proposed_kickoff_utc=$2, updated_at_utc=$2 WHERE id=$1', [id, now.toISOString()]);
    return summary(db, id, club.id);
  });
}

// An opponent at once: a bot from your own division if there is one
async function quick(pool, userId, now) {
  const club = await myClub(pool, userId);
  // A quick match you have not played yet is offered again
  const [waiting] = (await list(pool, club.id, "c.status='SCHEDULED' AND f.status='SCHEDULED' AND c.challenger_club_id=$1 ORDER BY f.kickoff_utc")).filter((f) => f.opponent.isBot);
  if (waiting) return waiting;
  const [bot] = await rows(pool,
    `SELECT o.id FROM clubs o JOIN clubs me ON me.id=$1
      WHERE o.user_id IS NULL AND (SELECT count(*) FROM players p WHERE p.club_id=o.id) >= 11
        AND NOT EXISTS (SELECT 1 FROM fixtures f WHERE f.status IN ('SCHEDULED','LIVE') AND o.id IN (f.home_club_id, f.away_club_id)
              AND f.kickoff_utc BETWEEN $2::timestamptz - make_interval(mins => $3::int) AND $2::timestamptz + make_interval(mins => $3::int))
      ORDER BY (o.current_division = me.current_division) DESC, (o.continent = me.continent) DESC, random() LIMIT 1`,
    [club.id, now.toISOString(), RULES.officialMatchGapMinutes + RULES.quickMinutes]);
  if (!bot) throw new HttpError(404, 'OPPONENT_NOT_FOUND');
  // Time to look at your tactics first; START MATCH kicks off sooner
  return createChallenge(pool, userId, { opponentClubId: bot.id, kickoffUtc: new Date(now.getTime() + RULES.quickMinutes * MINUTE).toISOString() }, now);
}

// When a new manager takes over a bot, the bot's agreements do not bind them. Call with the club locked.
async function releaseBotFriendlies(db, clubId, now) {
  const open = await rows(db,
    `SELECT * FROM friendly_challenges WHERE status IN ('PENDING','SCHEDULED') AND (challenger_club_id=$1 OR opponent_club_id=$1)
      ORDER BY id FOR UPDATE`, [clubId]);
  for (const c of open) await dropFixture(db, c, 'CANCELLED', now);
}

module.exports = { getFriendlies, findOpponents, createChallenge, accept, decline, cancel, schedule, instant, start, quick, releaseBotFriendlies };
