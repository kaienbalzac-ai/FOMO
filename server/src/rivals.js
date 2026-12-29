'use strict';
// Real managers who keep meeting become rivals. Every match counts, friendlies too, but only a derby in a
// competition brings extra fans and reputation.
const { config } = require('../../shared/rules');
const { HttpError } = require('./db');

const RULES = config.reputation;
const rows = async (db, sql, params) => (await db.query(sql, params)).rows;

// Both must have been in charge at the time: a manager does not inherit the past of a bot
const MEETINGS = `SELECT f.id, f.kickoff_utc, f.competition, f.home_club_id=$1 AS home, m.home_goals, m.away_goals, m.winner_club_id,
         o.id AS rival_id, o.name AS rival
    FROM fixtures f JOIN matches m ON m.fixture_id=f.id JOIN clubs me ON me.id=$1
    JOIN clubs o ON o.id=CASE WHEN f.home_club_id=$1 THEN f.away_club_id ELSE f.home_club_id END
   WHERE f.status='FINISHED' AND $1 IN (f.home_club_id, f.away_club_id) AND me.user_id IS NOT NULL AND o.user_id IS NOT NULL
     AND f.kickoff_utc >= GREATEST(COALESCE(me.managed_since_utc,'-infinity'::timestamptz), COALESCE(o.managed_since_utc,'-infinity'::timestamptz))`;

function record(list, clubId) {
  const r = { played: list.length, won: 0, drawn: 0, lost: 0, goalsFor: 0, goalsAgainst: 0 };
  for (const m of list) {
    const [mine, theirs] = m.home ? [m.home_goals, m.away_goals] : [m.away_goals, m.home_goals];
    r.goalsFor += mine; r.goalsAgainst += theirs;
    if (m.winner_club_id ? m.winner_club_id === clubId : mine > theirs) r.won += 1;
    else if (m.winner_club_id || mine < theirs) r.lost += 1;
    else r.drawn += 1;
  }
  return { ...r, derby: r.played >= RULES.derbyAfter };
}

const headToHead = async (db, clubId, rivalId) => record(await rows(db, `${MEETINGS} AND o.id=$2`, [clubId, rivalId]), clubId);

async function rivalsView(db, userId) {
  const [club] = await rows(db, 'SELECT id FROM clubs WHERE user_id=$1', [userId]);
  if (!club) throw new HttpError(404, 'CLUB_NOT_FOUND');
  const byRival = new Map();
  for (const m of await rows(db, `${MEETINGS} ORDER BY f.kickoff_utc DESC, f.id DESC`, [club.id])) byRival.set(m.rival_id, [...(byRival.get(m.rival_id) ?? []), m]);
  return { derbyAfter: RULES.derbyAfter, rivals: [...byRival].map(([clubId, list]) => ({ clubId, name: list[0].rival, lastUtc: list[0].kickoff_utc.toISOString(), ...record(list, club.id) }))
    .sort((a, b) => b.played - a.played || (a.lastUtc < b.lastUtc ? 1 : -1)).slice(0, 10) };
}

module.exports = { headToHead, rivalsView };
