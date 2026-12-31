'use strict';
// Keeps the free-agent pool fresh: once a season, new teenagers arrive and the oldest listings leave.
const crypto = require('node:crypto');
const { transaction } = require('./db');
const { post } = require('./inbox');
const { config } = require('../../shared/rules');
const { generateYouth } = require('../../shared/starter');

const RULES = config.youth;

// A new player who belongs to nobody yet
async function insertPlayer(db, player) {
  const id = (await db.query(
    `INSERT INTO players(club_id, name, position, is_goalkeeper, ovr, potential, attributes, avatar, preferred_foot, traits,
                         preferred_foot_rating, age, country_code, wage_cr)
     VALUES (NULL,$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
    [player.name, player.position, player.isGoalkeeper, player.ovr, player.potential, JSON.stringify(player.attributes),
      JSON.stringify(player.avatar), player.preferredFoot, JSON.stringify(player.traits), player.preferredFootRating,
      player.age, player.countryCode, player.ovr * 10])).rows[0].id;
  const h = player.hidden;
  await db.query(
    `INSERT INTO player_hidden(player_id, consistency, important_matches, injury_proneness, dirtiness, versatility)
     VALUES ($1,$2,$3,$4,$5,$6)`, [id, h.consistency, h.important_matches, h.injury_proneness, h.dirtiness, h.versatility]);
  return id;
}

async function addYouth(db, player, academyClubId = null) {
  const id = await insertPlayer(db, player);
  await db.query("INSERT INTO recruitment_market(player_id, listing_type, asking_fee_cr, academy_club_id) VALUES ($1,'FREE_AGENT',0,$2)", [id, academyClubId]);
}

// New teenagers from the club's own country, for that club alone. Every country's academy is equally good.
async function openAcademy(db, clubId, country) {
  const positions = Object.keys(config.newClub.composition).filter((p) => p !== 'GK');
  for (let i = 0; i < RULES.academyPlayers; i++) {
    const [position] = positions.splice(crypto.randomInt(positions.length), 1);
    await addYouth(db, generateYouth(position, undefined, country), clubId);
  }
}

// Returns how many arrived, or 0 if this season already had its intake
function refreshFreeAgents(pool, seasonId, now) {
  return transaction(pool, async (db) => {
    const season = (await db.query('SELECT youth_added_at_utc FROM seasons WHERE id=$1 FOR UPDATE', [seasonId])).rows[0];
    if (!season || season.youth_added_at_utc) return 0;
    // Last season's academy players nobody signed are now free for everyone
    await db.query('UPDATE recruitment_market SET academy_club_id=NULL WHERE academy_club_id IS NOT NULL');
    let added = 0;
    for (const position of Object.keys(config.newClub.composition)) {
      // A player somebody is about to sign is counted but never removed
      const { rows: listed } = await db.query(
        `SELECT p.id, EXISTS (SELECT 1 FROM provisional_agreements a WHERE a.player_id=p.id AND a.status='PENDING') AS wanted
           FROM recruitment_market m JOIN players p ON p.id=m.player_id
          WHERE m.listing_type='FREE_AGENT' AND p.club_id IS NULL AND p.position=$1
          ORDER BY m.listed_at_utc, p.id FOR UPDATE OF m`, [position]);
      const arrivals = Math.max(RULES.newPerPosition, RULES.freeAgentsPerPosition - listed.length);
      const leaving = listed.filter((p) => !p.wanted).slice(0, Math.max(0, listed.length + arrivals - RULES.freeAgentsPerPosition));
      if (leaving.length) await db.query('DELETE FROM recruitment_market WHERE player_id=ANY($1::uuid[])', [leaving.map((p) => p.id)]);
      for (let i = 0; i < arrivals; i++) await addYouth(db, generateYouth(position));
      added += arrivals;
    }
    await db.query('UPDATE seasons SET youth_added_at_utc=$2 WHERE id=$1', [seasonId, now.toISOString()]);
    const { rows: managers } = await db.query('SELECT id, user_id, country_code FROM clubs WHERE user_id IS NOT NULL ORDER BY user_id');
    for (const m of managers) {
      await openAcademy(db, m.id, m.country_code.trim());
      await post(db, m.user_id, 'YOUTH', `youth:${seasonId}`, { count: added, academy: RULES.academyPlayers }, now);
    }
    return added;
  });
}

module.exports = { insertPlayer, refreshFreeAgents, openAcademy };
