'use strict';
const crypto = require('node:crypto');
const { config } = require('../../shared/rules');
const { transaction, HttpError } = require('./db');

const ITEM = config.shop.items.find((item) => item.id === 'STREAK_FREEZE');

async function shopStatus(db, userId) {
  const { rows } = await db.query(
    `SELECT u.freezes_earned, u.freezes_bought, c.club_balance_cash AS cr
       FROM users u JOIN clubs c ON c.user_id=u.id WHERE u.id=$1`, [userId]);
  if (!rows[0]) throw new HttpError(404, 'USER_NOT_FOUND');
  return {
    items: config.shop.items,
    cr: rows[0].cr,
    freezes: {
      earned: rows[0].freezes_earned,
      bought: rows[0].freezes_bought,
      boughtCap: config.streak.boughtFreezeCap,
    },
  };
}

async function getShop(pool, userId) {
  return shopStatus(pool, userId);
}

async function purchaseItem(pool, userId, key, itemId) {
  if (typeof key !== 'string' || key.length === 0 || key.length > 128) {
    throw new HttpError(400, 'IDEMPOTENCY_KEY_REQUIRED');
  }

  const hash = crypto.createHash('sha256').update(JSON.stringify({ itemId: itemId ?? null })).digest('hex');
  return transaction(pool, async (db) => {
    const { rows } = await db.query(
      `SELECT u.freezes_earned, u.freezes_bought, c.id AS club_id, c.club_balance_cash AS cr
         FROM users u JOIN clubs c ON c.user_id=u.id WHERE u.id=$1 FOR UPDATE OF u,c`, [userId]);
    const account = rows[0];
    if (!account) throw new HttpError(404, 'USER_NOT_FOUND');

    const seen = (await db.query(
      'SELECT endpoint, request_hash, response_code, response_body FROM idempotency_log WHERE user_id=$1 AND idempotency_key=$2',
      [userId, key])).rows[0];
    if (seen) {
      if (seen.endpoint !== '/shop/purchase' || seen.request_hash !== hash) {
        throw new HttpError(422, 'IDEMPOTENCY_KEY_REUSED');
      }
      return { status: seen.response_code, body: seen.response_body };
    }
    if (itemId !== ITEM.id) throw new HttpError(400, 'BAD_SHOP_ITEM');

    if (account.freezes_bought >= config.streak.boughtFreezeCap) {
      throw new HttpError(409, 'FREEZE_CAP_REACHED');
    }

    const debit = await db.query(
      `UPDATE clubs SET club_balance_cash=club_balance_cash-$2
        WHERE id=$1 AND club_balance_cash >= $2 RETURNING club_balance_cash`,
      [account.club_id, ITEM.priceCr]);
    if (!debit.rows[0]) throw new HttpError(409, 'INSUFFICIENT_CR');

    const updated = await db.query(
      `UPDATE users SET freezes_bought=freezes_bought+1
        WHERE id=$1 RETURNING freezes_earned, freezes_bought`, [userId]);
    await db.query(
      'INSERT INTO cr_ledger(club_id, amount, balance_after, reason) VALUES ($1,$2,$3,$4)',
      [account.club_id, -ITEM.priceCr, debit.rows[0].club_balance_cash, 'SHOP_STREAK_FREEZE']);

    const body = {
      itemId: ITEM.id,
      cost: ITEM.priceCr,
      cr: debit.rows[0].club_balance_cash,
      freezes: {
        earned: updated.rows[0].freezes_earned,
        bought: updated.rows[0].freezes_bought,
        boughtCap: config.streak.boughtFreezeCap,
      },
    };
    await db.query(
      `INSERT INTO idempotency_log(user_id, idempotency_key, endpoint, request_hash, response_code, response_body)
       VALUES ($1,$2,'/shop/purchase',$3,200,$4)`,
      [userId, key, hash, JSON.stringify(body)]);
    return { status: 200, body };
  });
}

module.exports = { getShop, purchaseItem };
