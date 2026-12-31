'use strict';

const { transaction, HttpError } = require('./db');
const { creditClub, awardXp } = require('./progression');

const { SPONSORS, SLOTS, slotsFor } = require('../../shared/reputation');
const { loadStanding } = require('./reputation');

const MISSIONS = [
  { id: 'play_match_daily', frequency: 'DAILY', title: 'Play 1 match', target: 1, cashCr: 10000, xp: 20, progress: 'matches' },
  { id: 'training_daily', frequency: 'DAILY', title: 'Assign 2 hours of Training', target: 2, cashCr: 7000, xp: 15, progress: 'training' },
  { id: 'win_match_weekly', frequency: 'WEEKLY', title: 'Win 1 match', target: 1, cashCr: 30000, xp: 60, progress: 'wins' },
  { id: 'scout_weekly', frequency: 'WEEKLY', title: 'Complete 1 scouting report', target: 1, cashCr: 16000, xp: 35, progress: 'scouting' },
];

function utcDate(date) {
  return date.toISOString().slice(0, 10);
}

function periodStart(frequency, now) {
  const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  if (frequency === 'WEEKLY') date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return utcDate(date);
}

async function missionProgress(db, clubId, userId, now) {
  const dailyStart = periodStart('DAILY', now);
  const weeklyStart = periodStart('WEEKLY', now);
  const matches = await db.query(
    `SELECT count(*)::int AS count FROM fixtures f
      WHERE f.status='FINISHED' AND f.competition NOT IN ('FRIENDLY','RANKED') AND (f.home_club_id=$1 OR f.away_club_id=$1)
        AND f.kickoff_utc >= $2::date AND f.kickoff_utc < GREATEST($3::timestamptz, now())`, [clubId, dailyStart, now]);
  const wins = await db.query(
    `SELECT count(*)::int AS count FROM fixtures f JOIN matches m ON m.fixture_id=f.id
      WHERE f.status='FINISHED' AND f.competition NOT IN ('FRIENDLY','RANKED')
        AND ((f.home_club_id=$1 AND m.home_goals > m.away_goals)
          OR (f.away_club_id=$1 AND m.away_goals > m.home_goals))
        AND f.kickoff_utc >= $2::date AND f.kickoff_utc < GREATEST($3::timestamptz, now())`, [clubId, weeklyStart, now]);
  const training = await db.query(
    `SELECT COALESCE(sum(duration_hours),0)::int AS hours FROM squad_tasks
      WHERE club_id=$1 AND task_type='TRAINING'
        AND started_at_utc >= $2::date AND started_at_utc <= GREATEST($3::timestamptz, now())`, [clubId, dailyStart, now]);
  const scouting = await db.query(
    `SELECT count(*)::int AS count FROM scouting_reports
      WHERE user_id=$1 AND completed_at_utc IS NOT NULL
        AND completed_at_utc >= $2::date AND completed_at_utc <= GREATEST($3::timestamptz, now())`,
    [userId, weeklyStart, now]);
  return {
    matches: Number(matches.rows[0].count),
    wins: Number(wins.rows[0].count),
    training: Number(training.rows[0].hours),
    scouting: Number(scouting.rows[0].count),
  };
}

function missionView(mission, progress, claimed, now) {
  return {
    id: mission.id,
    frequency: mission.frequency,
    title: mission.title,
    progress: Math.min(progress[mission.progress], mission.target),
    target: mission.target,
    reward: { cashCr: mission.cashCr, xp: mission.xp },
    claimed,
    periodStart: periodStart(mission.frequency, now),
  };
}

async function getSponsorship(db, userId, now = new Date()) {
  const club = (await db.query('SELECT id FROM clubs WHERE user_id=$1', [userId])).rows[0];
  if (!club) throw new HttpError(404, 'CLUB_NOT_FOUND');
  const [slots, progress] = await Promise.all([
    db.query('SELECT slot, sponsor_id AS "sponsorId", activated_at_utc AS "activatedAt" FROM sponsorship_contracts WHERE user_id=$1 ORDER BY slot', [userId]),
    missionProgress(db, club.id, userId, now),
  ]);
  const claims = (await db.query(
    'SELECT mission_id, period_start FROM sponsorship_mission_claims WHERE user_id=$1', [userId])).rows;
  const slotById = new Map(slots.rows.map((slot) => [slot.slot, slot]));
  const { reputation } = await loadStanding(db, club.id);
  const contractSlots = SLOTS.map((opensAt, i) => {
    const slot = i + 1;
    const contract = slotById.get(slot);
    const sponsor = SPONSORS.find((item) => item.id === contract?.sponsorId);
    return { slot, opensAt, open: reputation >= opensAt, active: !!contract, sponsor: sponsor ?? null, activatedAt: contract?.activatedAt ?? null };
  });
  const missions = MISSIONS.map((mission) => {
    const start = periodStart(mission.frequency, now);
    const claimed = claims.some((item) => item.mission_id === mission.id && utcDate(new Date(item.period_start)) === start);
    return missionView(mission, progress, claimed, now);
  });
  return { reputation, sponsors: SPONSORS.map((x) => ({ ...x, open: reputation >= x.reputation })), contracts: contractSlots, missions };
}

async function activateContract(pool, userId, { slot, sponsorId } = {}) {
  if (!Number.isInteger(slot) || slot < 1 || slot > SLOTS.length || !SPONSORS.some((sponsor) => sponsor.id === sponsorId)) {
    throw new HttpError(400, 'BAD_SPONSOR_CONTRACT');
  }
  return transaction(pool, async (db) => {
    const club = (await db.query('SELECT id FROM clubs WHERE user_id=$1 FOR UPDATE', [userId])).rows[0];
    if (!club) throw new HttpError(404, 'CLUB_NOT_FOUND');
    const { reputation } = await loadStanding(db, club.id);
    if (slot > slotsFor(reputation) || reputation < SPONSORS.find((item) => item.id === sponsorId).reputation) throw new HttpError(409, 'REPUTATION_TOO_LOW');
    const occupied = (await db.query(
      'SELECT 1 FROM sponsorship_contracts WHERE user_id=$1 AND (slot=$2 OR sponsor_id=$3)', [userId, slot, sponsorId])).rows[0];
    if (occupied) throw new HttpError(409, 'SPONSOR_SLOT_OCCUPIED');
    const sponsor = SPONSORS.find((item) => item.id === sponsorId);
    await db.query(
      'INSERT INTO sponsorship_contracts(user_id, slot, sponsor_id) VALUES ($1,$2,$3)', [userId, slot, sponsorId]);
    await creditClub(db, userId, sponsor.bonusCr, 'SPONSOR_SIGNING');
    return { slot, sponsor, bonusCr: sponsor.bonusCr };
  });
}

async function claimMission(pool, userId, missionId, now = new Date()) {
  const mission = MISSIONS.find((item) => item.id === missionId);
  if (!mission) throw new HttpError(404, 'SPONSOR_MISSION_NOT_FOUND');
  return transaction(pool, async (db) => {
    await db.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [userId]);
    const club = (await db.query('SELECT id FROM clubs WHERE user_id=$1 FOR UPDATE', [userId])).rows[0];
    if (!club) throw new HttpError(404, 'CLUB_NOT_FOUND');
    const progress = await missionProgress(db, club.id, userId, now);
    if (progress[mission.progress] < mission.target) throw new HttpError(409, 'SPONSOR_MISSION_INCOMPLETE');
    const start = periodStart(mission.frequency, now);
    const inserted = await db.query(
      `INSERT INTO sponsorship_mission_claims(user_id, mission_id, period_start)
       VALUES ($1,$2,$3) ON CONFLICT DO NOTHING RETURNING mission_id`,
      [userId, mission.id, start]);
    if (!inserted.rows[0]) throw new HttpError(409, 'SPONSOR_MISSION_ALREADY_CLAIMED');
    await creditClub(db, userId, mission.cashCr, 'SPONSOR_MISSION');
    await awardXp(db, userId, mission.xp, 'SPONSOR_MISSION');
    return { missionId, reward: { cashCr: mission.cashCr, xp: mission.xp } };
  });
}

module.exports = { SPONSORS, MISSIONS, getSponsorship, activateContract, claimMission, periodStart };
