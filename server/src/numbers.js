'use strict';
// Shirt numbers. A manager can choose them; anyone still without one gets the usual number for his position.
const { giveNumbers } = require('../../shared/shirtNumbers');
const { transaction, HttpError } = require('./db');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const squad = async (db, clubId) => (await db.query(
  'SELECT id, name, position, ovr, shirt_number AS number FROM players WHERE club_id=$1 ORDER BY id', [clubId])).rows;

async function lockClub(db, userId) {
  const [club] = (await db.query('SELECT id FROM clubs WHERE user_id=$1 FOR UPDATE', [userId])).rows;
  if (!club) throw new HttpError(404, 'CLUB_NOT_FOUND');
  return club.id;
}

// Call with the club locked. `starters` are the ids that choose first.
async function fillNumbers(db, clubId, starters = []) {
  const first = new Set(starters);
  const given = giveNumbers((await squad(db, clubId)).map((p) => ({ ...p, starter: first.has(p.id) ? 1 : 0 })));
  const rows = Object.entries(given).map(([id, number]) => ({ id, number }));
  if (rows.length) {
    await db.query(`UPDATE players p SET shirt_number=r.number FROM jsonb_to_recordset($1::jsonb) AS r(id uuid, number smallint)
      WHERE p.id=r.id AND p.club_id=$2`, [JSON.stringify(rows), clubId]);
  }
}

const numbersOf = async (db, clubIds) => new Map((await db.query(
  'SELECT id, shirt_number FROM players WHERE club_id = ANY($1::uuid[])', [clubIds])).rows.map((p) => [p.id, p.shirt_number]));

const listed = async (db, clubId) => ({ players: await squad(db, clubId) });

const getNumbers = (pool, userId) => transaction(pool, async (db) => {
  const clubId = await lockClub(db, userId);
  await fillNumbers(db, clubId);
  return listed(db, clubId);
});

// Taking a number that a team-mate wears swaps the two
const setNumber = (pool, userId, { playerId, number }) => {
  if (typeof playerId !== 'string' || !UUID.test(playerId)) throw new HttpError(400, 'SQUAD_PLAYER_NOT_FOUND');
  if (!Number.isInteger(number) || number < 1 || number > 99) throw new HttpError(400, 'BAD_NUMBER');
  return transaction(pool, async (db) => {
    const clubId = await lockClub(db, userId);
    const players = await squad(db, clubId), me = players.find((p) => p.id === playerId.toLowerCase());
    if (!me) throw new HttpError(404, 'SQUAD_PLAYER_NOT_FOUND');
    const wearer = players.find((p) => p.number === number && p !== me);
    const set = (id, n) => db.query('UPDATE players SET shirt_number=$2 WHERE id=$1', [id, n]);
    if (wearer) { await set(wearer.id, null); await set(me.id, number); await set(wearer.id, me.number); }
    else await set(me.id, number);
    return listed(db, clubId);
  });
};

// Starts again: everyone gets the usual number for his position, the first eleven first
const autoNumbers = (pool, userId, { starters } = {}) => transaction(pool, async (db) => {
  const clubId = await lockClub(db, userId);
  await db.query('UPDATE players SET shirt_number=NULL WHERE club_id=$1', [clubId]);
  await fillNumbers(db, clubId, Array.isArray(starters) ? starters.slice(0, 11).map(String) : []);
  return listed(db, clubId);
});

module.exports = { fillNumbers, numbersOf, getNumbers, setNumber, autoNumbers };
