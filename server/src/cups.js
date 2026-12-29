'use strict';
// Tournaments outside the league: a daily Open that starts and ends the same day, an Invitational every Sunday
// for clubs that did well in the Opens, and the World Cup (worldCup.js uses the same rounds).
const { config, utcDate } = require('../../shared/rules');
const { reputationOf } = require('../../shared/reputation');
const { definitions } = require('../../shared/tactics');
const { transaction, HttpError } = require('./db');
const { shuffle, insertFixture, createBot } = require('./schedule');
const { creditClub, awardXp } = require('./progression');
const { giveDiamonds } = require('./diamonds');
const { post } = require('./inbox');
const { loadStanding } = require('./reputation');

const RULES = config.cups;
const DAY = 86400000, MINUTE = 60000;
const rows = async (db, sql, params) => (await db.query(sql, params)).rows;
const STAGES = ['R16', 'QF', 'SF', 'FINAL'];
const BRACKET = [1, 16, 8, 9, 4, 13, 5, 12, 2, 15, 7, 10, 3, 14, 6, 11];
const at = (day, time) => new Date(`${day}T${time}:00Z`);
// The driver gives a DATE as midnight on the server's own clock
const dayOf = (v) => (typeof v === 'string' ? v.slice(0, 10) : [v.getFullYear(), v.getMonth() + 1, v.getDate()].map((n) => String(n).padStart(2, '0')).join('-'));
const dayAfter = (day, n = 1) => utcDate(new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY));
const weekday = (day) => new Date(`${day}T00:00:00Z`).getUTCDay();
const nextSunday = (day) => dayAfter(day, (7 - weekday(day)) % 7);
const closesAt = (day) => new Date(at(day, RULES.kickoffsUtc[0]) - RULES.closeMinutes * MINUTE);
const themeOf = (day) => RULES.themes[weekday(day)];
// The shape of the day changes from week to week, so nobody can prepare only one
const formationOf = (day) => definitions.formations[Math.floor(Date.parse(`${day}T00:00:00Z`) / DAY / 7) % definitions.formations.length].id;
const tierFor = (reputation) => (reputation >= RULES.proFrom ? 'PRO' : 'ROOKIE');
const lock = (db, key) => db.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`cup:${key}`]);

async function cupOf(db, kind, tier, day) {
  const theme = kind === 'INVITE' ? 'KNOCKOUT' : themeOf(day);
  await db.query('INSERT INTO cups(kind, tier, theme, formation, day) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (kind, tier, day) DO NOTHING',
    [kind, tier, theme, theme === 'FORMATION' ? formationOf(day) : null, day]);
  return (await rows(db, 'SELECT * FROM cups WHERE kind=$1 AND tier=$2 AND day=$3 FOR UPDATE', [kind, tier, day]))[0];
}

// The day whose Open can still be joined
const joinDay = (now) => { const today = utcDate(now); return now < closesAt(today) ? today : dayAfter(today); };
const invitedOn = async (db, clubId, day) => weekday(day) === 0 && (await rows(db, 'SELECT 1 FROM cup_invitations WHERE club_id=$1 AND day=$2', [clubId, day])).length > 0;

async function myClub(db, userId) {
  const [club] = await rows(db, 'SELECT id FROM clubs WHERE user_id=$1', [userId]);
  if (!club) throw new HttpError(404, 'CLUB_NOT_FOUND');
  return club;
}

function join(pool, userId, now, wanted = true) {
  return transaction(pool, async (db) => {
    const club = await myClub(db, userId), day = joinDay(now);
    await lock(db, day);
    const invite = await invitedOn(db, club.id, day);
    const cup = await cupOf(db, invite ? 'INVITE' : 'OPEN', invite ? 'ALL' : tierFor((await loadStanding(db, club.id)).reputation), day);
    if (cup.status !== 'OPEN') throw new HttpError(409, 'CUP_CLOSED');
    if (!wanted) await db.query("DELETE FROM cup_entries e USING cups c WHERE c.id=e.cup_id AND e.club_id=$1 AND c.day=$2 AND c.kind<>'WORLD' AND c.status='OPEN'", [club.id, day]);
    else {
      const [{ n }] = await rows(db, 'SELECT count(*)::int AS n FROM cup_entries WHERE cup_id=$1', [cup.id]);
      const inside = (await rows(db, "SELECT 1 FROM cup_entries e JOIN cups c ON c.id=e.cup_id WHERE e.club_id=$1 AND c.day=$2 AND c.kind<>'WORLD'", [club.id, day])).length;
      if (!inside && n >= RULES.size) throw new HttpError(409, 'CUP_FULL');
      if (!inside) await db.query('INSERT INTO cup_entries(cup_id, club_id) VALUES ($1,$2)', [cup.id, club.id]);
    }
    return cupsView(db, userId, now);
  });
}

const competitionOf = (cup) => (cup.kind === 'WORLD' ? 'WORLD_CUP' : 'QUICK');
async function addTies(db, cup, stage, pairs, kickoffOf, firstSlot = 0) {
  for (const [i, [home, away]] of pairs.entries()) {
    const id = await insertFixture(db, { seasonId: null, competition: competitionOf(cup), matchday: null, home, away, kickoffUtc: kickoffOf(i).toISOString() });
    await db.query('INSERT INTO cup_ties(fixture_id, cup_id, stage, slot) VALUES ($1,$2,$3,$4)', [id, cup.id, stage, firstSlot + i]);
  }
}
const pairsOf = (clubs) => Array.from({ length: clubs.length / 2 }, (_, i) => [clubs[i * 2], clubs[i * 2 + 1]]);
const stageOf = (clubs) => STAGES[STAGES.length - Math.log2(clubs)];
// When a round is played: daily cups by the clock, the World Cup by the day of the month
function roundTime(cup, stage) {
  const day = dayOf(cup.day), i = STAGES.indexOf(stage);
  if (cup.kind !== 'WORLD') return at(day, RULES.kickoffsUtc[i]);
  const w = config.worldCup;
  return at(dayAfter(day, w.knockoutDays[i] - w.groupDays[0]), w.kickoffUtc);
}

// Closes entry: bots of the same level fill the places, and the first round is drawn
async function draw(db, cup, now) {
  const people = await rows(db, 'SELECT c.id, c.current_division, c.continent FROM cup_entries e JOIN clubs c ON c.id=e.club_id WHERE e.cup_id=$1 ORDER BY c.id', [cup.id]);
  if (!people.length) return db.query("UPDATE cups SET status='SKIPPED' WHERE id=$1", [cup.id]);
  const strong = cup.tier !== 'ROOKIE';
  const bots = await rows(db,
    `SELECT c.id FROM clubs c WHERE c.user_id IS NULL AND c.nation IS NULL AND (SELECT count(*) FROM players p WHERE p.club_id=c.id) >= 16
        AND NOT EXISTS (SELECT 1 FROM cup_entries e JOIN cups k ON k.id=e.cup_id WHERE e.club_id=c.id AND k.day=$1 AND k.kind<>'WORLD')
        AND NOT EXISTS (SELECT 1 FROM fixtures f WHERE f.status='SCHEDULED' AND c.id IN (f.home_club_id, f.away_club_id) AND f.kickoff_utc::date=$1::date AND f.competition='ULC')
      ORDER BY ${strong ? 'c.current_division' : "(c.current_division='DIV_TERRA') DESC"}, md5(c.id::text || $2) LIMIT $3`, [dayOf(cup.day), String(cup.id), RULES.size - people.length]);
  // A young world has few bots, so new ones come in
  while (people.length + bots.length < RULES.size) bots.push({ id: await createBot(db, people[0].continent, people[0].current_division) });
  const field = [...shuffle(people.map((p) => p.id)), ...shuffle(bots.map((b) => b.id))];
  // Managers are seeded first, so they meet each other late
  for (const [i, id] of field.entries()) {
    await db.query('INSERT INTO cup_entries(cup_id, club_id, seed) VALUES ($1,$2,$3) ON CONFLICT (cup_id, club_id) DO UPDATE SET seed=EXCLUDED.seed', [cup.id, id, i + 1]);
  }
  await addTies(db, cup, 'R16', pairsOf(BRACKET.map((s) => field[s - 1])), () => roundTime(cup, 'R16'));
  await db.query("UPDATE cups SET status='PLAYING' WHERE id=$1", [cup.id]);
  for (const { user_id: userId } of await rows(db, 'SELECT c.user_id FROM cup_entries e JOIN clubs c ON c.id=e.club_id WHERE e.cup_id=$1 AND c.user_id IS NOT NULL ORDER BY c.user_id', [cup.id])) {
    await post(db, userId, 'CUP_DRAW', `cup:${cup.id}:draw`, { kind: cup.kind, theme: cup.theme, formation: cup.formation, kickoffUtc: roundTime(cup, 'R16').toISOString() }, now);
  }
  return true;
}

const PLACE = { FINAL: 2, SF: 3, QF: 5, R16: 9 };
async function reward(db, cup, clubId, place, now) {
  const [club] = await rows(db, 'SELECT user_id, coach_user_id FROM clubs WHERE id=$1', [clubId]);
  const world = cup.kind === 'WORLD', userId = club.user_id ?? club.coach_user_id;
  const table = world ? config.worldCup.prizes : cup.kind === 'INVITE' ? RULES.prizes.INVITE : RULES.prizes[cup.tier];
  const [cr = 0, diamonds = 0] = table[place] ?? [];
  await db.query('UPDATE cup_entries SET place=$3, prize_cr=$4 WHERE cup_id=$1 AND club_id=$2', [cup.id, clubId, place, userId ? cr : 0]);
  if (!userId) return;
  await creditClub(db, userId, cr, world ? 'WORLD_CUP' : 'DAILY_CUP');
  await giveDiamonds(db, userId, diamonds, world ? 'WORLD_CUP' : 'DAILY_CUP', now, `cup:${cup.id}`);
  const day = dayOf(cup.day), invited = cup.kind === 'OPEN' && place <= 3;
  if (invited) await db.query('INSERT INTO cup_invitations(club_id, day) VALUES ($1,$2) ON CONFLICT DO NOTHING', [clubId, weekday(day) === 0 ? dayAfter(day, 7) : nextSunday(day)]);
  await post(db, userId, 'CUP_RESULT', `cup:${cup.id}:end`, { kind: cup.kind, theme: cup.theme, place, cr, diamonds, invited }, now);
}

// After every tie: pays who is out, and draws the next round when this one is over. Safe to call repeatedly.
function advanceCup(pool, cupId, now) {
  return transaction(pool, async (db) => {
    const [cup] = await rows(db, 'SELECT * FROM cups WHERE id=$1 FOR UPDATE', [cupId]);
    if (!cup || cup.status !== 'PLAYING') return false;
    const ties = await rows(db,
      `SELECT t.stage, t.slot, f.status, f.home_club_id, f.away_club_id, m.winner_club_id FROM cup_ties t JOIN fixtures f ON f.id=t.fixture_id LEFT JOIN matches m ON m.fixture_id=f.id
        WHERE t.cup_id=$1 ORDER BY t.slot`, [cupId]);
    const stage = [...STAGES].reverse().find((s) => ties.some((t) => t.stage === s)) ?? 'GROUP';
    const current = ties.filter((t) => t.stage === stage);
    if (current.some((t) => t.status !== 'FINISHED')) return false;
    if (stage === 'GROUP') {
      const through = await require('./worldCup').closeGroups(db, cup, now);
      await addTies(db, cup, 'R16', pairsOf(through), () => roundTime(cup, 'R16'));
      return true;
    }
    const loser = (t) => (t.winner_club_id === t.home_club_id ? t.away_club_id : t.home_club_id);
    for (const t of current) await reward(db, cup, loser(t), PLACE[stage], now);
    if (stage !== 'FINAL') {
      const next = STAGES[STAGES.indexOf(stage) + 1], time = roundTime(cup, next);
      // A round that ended late pushes the next one back a little
      await addTies(db, cup, next, pairsOf(current.map((t) => t.winner_club_id)), () => new Date(Math.max(time, now.getTime() + RULES.pauseMinutes * MINUTE)));
      return true;
    }
    await reward(db, cup, current[0].winner_club_id, 1, now);
    await db.query("UPDATE cups SET status='DONE', winner_club_id=$2, finished_at_utc=$3 WHERE id=$1", [cupId, current[0].winner_club_id, now.toISOString()]);
    if (cup.kind === 'WORLD') await require('./worldCup').crown(db, cup, current[0].winner_club_id, now);
    return true;
  });
}

async function cupIdOf(db, fixtureId) { return (await rows(db, 'SELECT cup_id FROM cup_ties WHERE fixture_id=$1', [fixtureId]))[0]?.cup_id ?? null; }

// XP for a win in a cup. Money comes with the final place; energy, morale and league numbers stay as they were.
async function payCupMatch(db, f, result) {
  const clubId = result.winner === 'home' ? f.home_club_id : result.winner === 'away' ? f.away_club_id : null;
  if (!clubId) return;
  const [club] = await rows(db, 'SELECT user_id, coach_user_id FROM clubs WHERE id=$1', [clubId]);
  const userId = club.user_id ?? club.coach_user_id;
  if (userId) await awardXp(db, userId, f.competition === 'WORLD_CUP' ? config.xp.match.worldCupWin : RULES.winXp, 'CUP');
}

// Runs every minute: closes entry when it is time, and picks up rounds a crash left behind
async function runCups(pool, now) {
  for (const { id, kind, day } of await rows(pool, "SELECT id, kind, day FROM cups WHERE status IN ('OPEN','PLAYING') ORDER BY id", [])) {
    if (kind !== 'WORLD' && now >= closesAt(dayOf(day))) {
      await transaction(pool, async (db) => {
        await lock(db, dayOf(day));
        const [cup] = await rows(db, "SELECT * FROM cups WHERE id=$1 AND status='OPEN' FOR UPDATE", [id]);
        if (cup) await draw(db, cup, now);
      });
    }
    while (await advanceCup(pool, id, now)); // stops at the first round that is still to be played
  }
}

const tieView = (t, clubId) => ({
  fixtureId: String(t.id), stage: t.stage, slot: t.slot, kickoffUtc: t.kickoff_utc.toISOString(), status: t.status,
  home: { clubId: t.home_club_id, name: t.home, isYou: t.home_club_id === clubId }, away: { clubId: t.away_club_id, name: t.away, isYou: t.away_club_id === clubId },
  score: t.status === 'FINISHED' ? { home: t.home_goals, away: t.away_goals } : null,
  penalties: t.status === 'FINISHED' && t.home_pens !== null ? { home: t.home_pens, away: t.away_pens } : null, winnerClubId: t.status === 'FINISHED' ? t.winner_club_id : null,
});
const tiesOf = async (db, cupId, clubId) => (await rows(db,
  `SELECT f.id, t.stage, t.slot, f.kickoff_utc, f.status, f.home_club_id, f.away_club_id, h.name AS home, a.name AS away, m.home_goals, m.away_goals, m.home_pens, m.away_pens, m.winner_club_id
     FROM cup_ties t JOIN fixtures f ON f.id=t.fixture_id JOIN clubs h ON h.id=f.home_club_id JOIN clubs a ON a.id=f.away_club_id LEFT JOIN matches m ON m.fixture_id=f.id
    WHERE t.cup_id=$1 ORDER BY f.kickoff_utc, t.slot`, [cupId])).map((t) => tieView(t, clubId));

async function cupsView(db, userId, now) {
  const club = await myClub(db, userId), today = utcDate(now), day = joinDay(now);
  const { reputation } = await loadStanding(db, club.id), tier = tierFor(reputation), invite = await invitedOn(db, club.id, day);
  const [mine] = await rows(db, "SELECT c.id FROM cup_entries e JOIN cups c ON c.id=e.cup_id WHERE e.club_id=$1 AND c.day=$2 AND c.kind<>'WORLD'", [club.id, day]);
  const [waiting] = await rows(db, 'SELECT count(e.club_id)::int AS n FROM cups c JOIN cup_entries e ON e.cup_id=c.id WHERE c.kind=$1 AND c.tier=$2 AND c.day=$3', [invite ? 'INVITE' : 'OPEN', invite ? 'ALL' : tier, day]);
  const prizes = invite ? RULES.prizes.INVITE : RULES.prizes[tier];
  const shown = await rows(db,
    `SELECT c.*, w.name AS winner, EXISTS (SELECT 1 FROM cup_entries e WHERE e.cup_id=c.id AND e.club_id=$1) AS mine FROM cups c LEFT JOIN clubs w ON w.id=c.winner_club_id
      WHERE c.kind<>'WORLD' AND c.day=$2 AND c.status IN ('PLAYING','DONE') ORDER BY mine DESC, c.kind='INVITE' DESC, (c.tier=$3) DESC`, [club.id, today, tier]);
  const [ticket] = await rows(db, 'SELECT min(day) AS day FROM cup_invitations WHERE club_id=$1 AND day >= $2', [club.id, day]);
  return {
    next: { day, kind: invite ? 'INVITE' : 'OPEN', tier, theme: invite ? 'KNOCKOUT' : themeOf(day), formation: !invite && themeOf(day) === 'FORMATION' ? formationOf(day) : null,
      formationName: !invite && themeOf(day) === 'FORMATION' ? definitions.formations.find((f) => f.id === formationOf(day)).name : null,
      closesAtUtc: closesAt(day).toISOString(), kickoffsUtc: RULES.kickoffsUtc.map((t) => at(day, t).toISOString()), joined: !!mine, managers: waiting.n, places: RULES.size,
      prizes: [1, 2, 3].map((place) => ({ place, cr: prizes[place][0], diamonds: prizes[place][1] })) },
    invitation: ticket?.day ? dayOf(ticket.day) : null,
    today: await Promise.all(shown.map(async (c) => ({ id: String(c.id), kind: c.kind, tier: c.tier, theme: c.theme, formation: c.formation, status: c.status, mine: c.mine, winner: c.winner, ties: await tiesOf(db, c.id, club.id) }))),
    champions: (await rows(db, "SELECT c.day, c.kind, c.tier, c.theme, w.name FROM cups c JOIN clubs w ON w.id=c.winner_club_id WHERE c.kind<>'WORLD' AND c.status='DONE' ORDER BY c.day DESC, c.id DESC LIMIT 10"))
      .map((c) => ({ day: dayOf(c.day), kind: c.kind, tier: c.tier, theme: c.theme, club: c.name })),
  };
}

// What a match of a cup changes for the engine
async function cupRules(db, fixtureId) {
  const [t] = await rows(db, 'SELECT t.stage, c.id, c.kind, c.theme, c.formation FROM cup_ties t JOIN cups c ON c.id=t.cup_id WHERE t.fixture_id=$1', [fixtureId]);
  return t ? { cupId: t.id, stage: t.stage, kind: t.kind, theme: t.theme, formation: t.formation } : null;
}

module.exports = { dayOf, join, cupsView, runCups, advanceCup, cupIdOf, payCupMatch, cupRules, addTies, tiesOf, reward, closesAt, joinDay, dayAfter, nextSunday, themeOf, formationOf, reputationOf };
