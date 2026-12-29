'use strict';
const { SKINS, isSkin } = require('../../shared/stadiumSkins');
const { transaction, HttpError } = require('./db');
const { spendDiamonds } = require('./diamonds');

const PASSES = ['CLIENT', 'STAFF', 'FOUNDER'];
const owned = async (db, userId) => new Set(['MIDNIGHT', ...(await db.query('SELECT look FROM user_looks WHERE user_id=$1', [userId])).rows.map((r) => r.look)]);
const looksOf = async (db, userId) => { const mine = await owned(db, userId); return SKINS.map((s) => ({ ...s, owned: mine.has(s.id) })); };

async function chooseSkin(pool, userId, { skin } = {}) {
  if (!isSkin(skin)) throw new HttpError(400, 'BAD_SKIN');
  if (!(await owned(pool, userId)).has(skin)) throw new HttpError(409, 'LOOK_NOT_OWNED');
  const { rows } = await pool.query('UPDATE clubs SET stadium_skin=$2 WHERE user_id=$1 RETURNING stadium_skin AS skin', [userId, skin]);
  if (!rows[0]) throw new HttpError(404, 'CLUB_NOT_FOUND');
  return { ...rows[0], skins: await looksOf(pool, userId) };
}

const buySkin = (pool, userId, { skin } = {}, now) => {
  if (!isSkin(skin)) throw new HttpError(400, 'BAD_SKIN');
  return transaction(pool, async (db) => {
    await db.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [userId]);
    if ((await owned(db, userId)).has(skin)) throw new HttpError(409, 'LOOK_OWNED');
    const diamonds = await spendDiamonds(db, userId, SKINS.find((s) => s.id === skin).diamonds, `LOOK_${skin}`, now);
    await db.query('INSERT INTO user_looks(user_id, look, got_at_utc) VALUES ($1,$2,$3)', [userId, skin, now.toISOString()]);
    await db.query('UPDATE clubs SET stadium_skin=$2 WHERE user_id=$1', [userId, skin]);
    return { diamonds, skin, skins: await looksOf(db, userId) };
  });
};

// Everything the shop shows about diamonds, looks and passes
async function wardrobe(db, userId) {
  const [u] = (await db.query('SELECT u.diamonds, c.stadium_skin AS skin FROM users u JOIN clubs c ON c.user_id=u.id WHERE u.id=$1', [userId])).rows;
  if (!u) throw new HttpError(404, 'USER_NOT_FOUND');
  const mine = new Set((await db.query('SELECT pass FROM user_passes WHERE user_id=$1', [userId])).rows.map((r) => r.pass));
  return { ...u, skins: await looksOf(db, userId), passes: PASSES.map((id) => ({ id, yours: mine.has(id) })), topUp: false };
}

module.exports = { chooseSkin, buySkin, wardrobe, looksOf, PASSES };
