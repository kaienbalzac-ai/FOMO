'use strict';
const { HttpError, transaction } = require('./db');
const { utcDate } = require('../../shared/rules');
const { defaultInstructions, normalizeInstructions } = require('../../shared/tactics');
const { RULES, AREAS, choicesOf, levelsOf, average, learn, afterMatch } = require('../../shared/understanding');

const loadRows = async (db, clubId) => (await db.query('SELECT area, choice, level FROM club_understanding WHERE club_id=$1', [clubId])).rows;
const plain = (profile) => choicesOf({
  formationIpId: profile?.formationIpId, formationOopId: profile?.formationOopId,
  instructions: normalizeInstructions(profile?.instructions ?? defaultInstructions()),
});
const saveRows = (db, clubId, rows) => db.query(
  `INSERT INTO club_understanding(club_id, area, choice, level)
   SELECT $1, area, choice, level FROM jsonb_to_recordset($2::jsonb) AS r(area text, choice text, level numeric)
   ON CONFLICT (club_id, area, choice) DO UPDATE SET level=EXCLUDED.level`, [clubId, JSON.stringify(rows)]);

async function understandingOf(db, clubId, profile) {
  const levels = levelsOf(await loadRows(db, clubId), plain(profile));
  return { levels, mean: average(levels) };
}

// The choices come from the setup the match was really played with
async function learnFromMatch(db, clubId, choices) {
  if (choices) await saveRows(db, clubId, afterMatch(await loadRows(db, clubId), choices));
}

// One drill a day, for one part of the primary tactic
async function drill(pool, userId, body, now) {
  if (!AREAS.includes(body?.area)) throw new HttpError(400, 'BAD_DRILL');
  return transaction(pool, async (db) => {
    const club = (await db.query('SELECT id, last_drill_date::text AS drilled FROM clubs WHERE user_id=$1 FOR UPDATE', [userId])).rows[0];
    if (!club) throw new HttpError(404, 'CLUB_NOT_FOUND');
    const today = utcDate(now);
    if (club.drilled === today) throw new HttpError(409, 'DRILLED_TODAY');
    const { loadClubTactics } = require('./tactics');
    const profile = (await loadClubTactics(db, club.id)).profiles.find((p) => p.isPrimary);
    const choices = plain(profile), rows = await loadRows(db, club.id);
    const { level } = levelsOf(rows, choices).find((x) => x.area === body.area);
    await saveRows(db, club.id, [{ area: body.area, choice: choices[body.area], level: learn(level, RULES.drillShare) }]);
    await db.query('UPDATE clubs SET last_drill_date=$2 WHERE id=$1', [club.id, today]);
    return { status: 200, body: { area: body.area, before: level, after: learn(level, RULES.drillShare) } };
  });
}

const canDrill = async (db, clubId, now) => (await db.query('SELECT last_drill_date::text AS d FROM clubs WHERE id=$1', [clubId])).rows[0].d !== utcDate(now);

module.exports = { understandingOf, learnFromMatch, drill, canDrill, plain };
