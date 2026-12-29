'use strict';
// Diamonds are earned by playing and spent on looks. They cannot be bought yet.
const { HttpError } = require('./db');

// The same key pays only once
async function giveDiamonds(db, userId, amount, reason, now, key = null) {
  if (!userId || !amount) return false;
  const { rows } = await db.query('INSERT INTO diamond_ledger(user_id, amount, reason, deal_key, at_utc) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (user_id, deal_key) DO NOTHING RETURNING id',
    [userId, amount, reason, key, now.toISOString()]);
  if (rows[0]) await db.query('UPDATE users SET diamonds=diamonds+$2 WHERE id=$1', [userId, amount]);
  return !!rows[0];
}

async function spendDiamonds(db, userId, amount, reason, now) {
  const { rows } = await db.query('UPDATE users SET diamonds=diamonds-$2 WHERE id=$1 AND diamonds >= $2 RETURNING diamonds', [userId, amount]);
  if (!rows[0]) throw new HttpError(409, 'NOT_ENOUGH_DIAMONDS');
  await db.query('INSERT INTO diamond_ledger(user_id, amount, reason, at_utc) VALUES ($1,$2,$3,$4)', [userId, -amount, reason, now.toISOString()]);
  return rows[0].diamonds;
}

module.exports = { giveDiamonds, spendDiamonds };
