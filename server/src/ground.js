'use strict';
// What the stadium looks like on match day: its stands, its look, how full it is, and the sponsors on the boards.
const { loadStanding, gateOf, activeSponsors } = require('./reputation');

async function groundOf(db, clubId, fixtureId = null) {
  const standing = await loadStanding(db, clubId);
  const [{ stadium_skin: skin }] = (await db.query('SELECT stadium_skin FROM clubs WHERE id=$1', [clubId])).rows;
  const ads = (await activeSponsors(db, standing.user_id)).map((s) => ({ text: s.short, color: s.color }));
  // One name alone would fill every board, so the game's own keeps it company
  if (ads.length && ads.length < 3) ads.push({ text: 'FOMO', color: '#18181B' });
  return { levels: standing.level, capacity: standing.capacity, attendance: gateOf(standing, fixtureId).attendance, skin, ads };
}

module.exports = { groundOf };
