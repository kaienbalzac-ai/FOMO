'use strict';
// What the stadium looks like on match day: the level of each stand and how full it is.
const { config } = require('../../shared/rules');
const { gate } = require('./rewards');

const SIDES = ['NORTH', 'SOUTH', 'EAST', 'WEST'];

async function groundOf(db, clubId) {
  const [club] = (await db.query('SELECT id, user_id, fans, current_division, stadium_skin FROM clubs WHERE id=$1', [clubId])).rows;
  const { rows } = club.user_id ? await db.query('SELECT side, level, capacity FROM stadium_stands WHERE user_id=$1', [club.user_id]) : { rows: [] };
  const levels = Object.fromEntries(SIDES.map((side) => [side, Number(rows.find((r) => r.side === side)?.level ?? 1)])); // bots have the starter stadium
  const capacity = rows.reduce((n, r) => n + Number(r.capacity), 0) || config.stadium.levels[0].capacity;
  const { attendance } = await gate(db, club);
  return { levels, capacity, attendance, skin: club.stadium_skin };
}

module.exports = { groundOf };
