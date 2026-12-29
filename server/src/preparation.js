'use strict';
const { transaction, HttpError } = require('./db');
const { pickDualLineup } = require('../../engine/lineup');
const { definitions, defaultInstructions, normalizeInstructions } = require('../../shared/tactics');
const { RULES, chemistryScore, hintsShown, opponentHints, readiness, reportQuality } = require('../../shared/preparation');
const { loadClubTactics, loadTacticalContext } = require('./tactics');
const { RULES: ENERGY } = require('../../shared/energy');
const { talentTotals } = require('./talents');
const { headToHead } = require('./rivals');
const { WEATHER, weatherOf } = require('../../shared/weather');

const tierOf = (staffContext) => staffContext.staffContributions.performanceAnalystScout.tier;

async function reportFor(db, clubId, fixtureId) {
  return (await db.query(
    'SELECT started_at_utc, finishes_at_utc FROM match_preparations WHERE club_id=$1 AND fixture_id=$2', [clubId, fixtureId])).rows[0] ?? null;
}

// The same numbers for the page and for the match itself
async function loadReadiness(db, clubId, fixtureId, partnerships, staffContext, now) {
  const report = await reportFor(db, clubId, fixtureId);
  const talents = await talentTotals(db, clubId);
  return readiness({
    report: report && report.finishes_at_utc <= now ? reportQuality(tierOf(staffContext)) : 0,
    chemistry: chemistryScore(partnerships, talents.CHEMISTRY),
  });
}

// The saved primary tactic with today's likely eleven, for any club
async function likelyTeam(db, clubId, kickoff) {
  const players = (await db.query(
    `SELECT id, name, position, ovr, attributes, morale, energy,
            (suspended_matches > 0 OR COALESCE(injured_until_utc > $2, FALSE)) AS unavailable
       FROM players WHERE club_id=$1 ORDER BY id`, [clubId, kickoff.toISOString()])).rows;
  const saved = await loadClubTactics(db, clubId);
  const profile = saved.profiles.find((item) => item.isPrimary);
  const slotIndex = profile?.slotIndex ?? 1;
  const formationIpId = profile?.formationIpId ?? definitions.defaultFormation;
  const formationOopId = profile?.formationOopId ?? definitions.defaultFormation;
  let lineup;
  try {
    lineup = pickDualLineup(players,
      { formationId: formationIpId, slots: saved.slots.get(`${slotIndex}:IP`) ?? null },
      { formationId: formationOopId, slots: saved.slots.get(`${slotIndex}:OOP`) ?? null });
  } catch (err) {
    if (err.message !== 'not enough eligible players or no available goalkeeper') throw err;
    return null;
  }
  return {
    formationId: formationIpId, styleId: profile?.styleId ?? definitions.defaultStyle,
    instructions: normalizeInstructions(profile?.instructions ?? defaultInstructions()),
    starters: lineup.outOfPossession.starters, ids: lineup.starters,
  };
}

async function nextFixture(db, userId, fixtureId) {
  if (fixtureId !== null && !/^\d{1,15}$/.test(String(fixtureId))) throw new HttpError(400, 'BAD_FIXTURE');
  return (await db.query(
    `SELECT f.id, f.competition, f.kickoff_utc, me.id AS club_id, op.id AS opponent_id, op.name AS opponent_name, op.user_id IS NULL AS bot,
            (SELECT c.id FROM friendly_challenges c WHERE c.fixture_id=f.id) AS friendly_id,
            f.home_club_id = me.id AS home
       FROM clubs me JOIN fixtures f ON me.id IN (f.home_club_id, f.away_club_id)
       JOIN clubs op ON op.id = CASE WHEN f.home_club_id = me.id THEN f.away_club_id ELSE f.home_club_id END
      WHERE me.user_id=$1 AND f.status='SCHEDULED' AND ($2::bigint IS NULL OR f.id=$2::bigint)
      ORDER BY f.kickoff_utc, f.id LIMIT 1`, [userId, fixtureId])).rows[0] ?? null;
}

async function preparationView(db, userId, now, fixtureId = null) {
  const { loadPartnerships } = require('./runner'); // the runner reads this file too
  const f = await nextFixture(db, userId, fixtureId);
  if (!f) return { fixture: null };
  const staffContext = await loadTacticalContext(db, f.club_id);
  const mine = await likelyTeam(db, f.club_id, f.kickoff_utc);
  const ready = await loadReadiness(db, f.club_id, f.id, mine ? await loadPartnerships(db, f.club_id, mine.ids) : [], staffContext, now);
  const report = await reportFor(db, f.club_id, f.id);
  const status = !report ? 'NONE' : report.finishes_at_utc <= now ? 'READY' : 'WORKING';
  const tier = tierOf(staffContext);
  const theirs = status === 'READY' ? await likelyTeam(db, f.opponent_id, f.kickoff_utc) : null;
  const found = theirs ? opponentHints(theirs) : null;
  const shown = found ? hintsShown(tier, (await talentTotals(db, f.club_id)).extraHints, found.hints.length) : 0;
  return {
    fixture: { id: String(f.id), competition: f.competition, kickoffUtc: f.kickoff_utc.toISOString(), home: f.home, opponent: f.opponent_name, isBot: f.bot, friendlyId: f.friendly_id === null ? null : String(f.friendly_id) },
    rivalry: f.bot ? null : await headToHead(db, f.club_id, f.opponent_id),
    weather: (({ name, icon, text }) => ({ name, icon, text }))(WEATHER[weatherOf(f.id)]),
    readiness: ready,
    lineupReady: !!mine,
    tired: (mine?.ids ?? []).filter((p) => Number(p.energy) < ENERGY.tiredBelow)
      .map((p) => ({ id: p.id, name: p.name, position: p.position, energy: Math.round(Number(p.energy)) })).sort((a, b) => a.energy - b.energy),
    report: {
      status, scoutTier: tier, minutes: await scoutMinutes(db, f.club_id), possible: tier > 0,
      finishesAtUtc: report?.finishes_at_utc.toISOString() ?? null,
      summary: found?.summary ?? null, hints: found?.hints.slice(0, shown) ?? [], lockedHints: found ? found.hints.length - shown : 0,
    },
  };
}

const scoutMinutes = async (db, clubId) => Math.round(RULES.scoutMinutes * (1 - (await talentTotals(db, clubId)).SCOUT_TIME / 100) * 10) / 10;

async function scoutOpponent(pool, userId, body, now) {
  const fixtureId = body?.fixtureId;
  if (fixtureId === undefined || fixtureId === null) throw new HttpError(400, 'BAD_FIXTURE');
  return transaction(pool, async (db) => {
    const f = await nextFixture(db, userId, fixtureId);
    if (!f) throw new HttpError(404, 'MATCH_NOT_SCHEDULED');
    if (!tierOf(await loadTacticalContext(db, f.club_id))) throw new HttpError(409, 'NO_SCOUT');
    const finishes = new Date(now.getTime() + await scoutMinutes(db, f.club_id) * 60000);
    if (finishes > f.kickoff_utc) throw new HttpError(409, 'TOO_LATE_TO_SCOUT');
    // A second tap keeps the first report
    await db.query(
      `INSERT INTO match_preparations(club_id, fixture_id, started_at_utc, finishes_at_utc) VALUES ($1,$2,$3,$4)
       ON CONFLICT (club_id, fixture_id) DO NOTHING`, [f.club_id, f.id, now.toISOString(), finishes.toISOString()]);
    return { status: 202, body: await preparationView(db, userId, now, fixtureId) };
  });
}

module.exports = { loadReadiness, preparationView, scoutOpponent };
