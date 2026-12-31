'use strict';
// The manager's written orders, and the matches the assistant may still help in.
const { config } = require('../../shared/rules');
const { readOrders } = require('../../shared/orders');
const { transaction, HttpError } = require('./db');
const { spendDiamonds } = require('./diamonds');

const RULES = config.assistant;
const squadOf = async (db, clubId) => (await db.query('SELECT id, name FROM players WHERE club_id=$1 ORDER BY id', [clubId])).rows;
async function assistantView(db, userId) {
  const [c] = (await db.query(`SELECT c.id, c.assistant_text AS text, c.assistant_on AS "on", c.assistant_matches AS matches, u.diamonds FROM clubs c JOIN users u ON u.id=c.user_id WHERE c.user_id=$1`, [userId])).rows;
  if (!c) throw new HttpError(404, 'CLUB_NOT_FOUND');
  const { id, ...rest } = c, squad = await squadOf(db, id);
  return { ...rest, text: c.text ?? '', ...readOrders(c.text, squad), example: squad[0]?.name ?? null, pack: { matches: RULES.packMatches, diamonds: RULES.packDiamonds } };
}

async function saveOrders(db, userId, body) {
  const { text, on } = body ?? {};
  if ((text !== undefined && (typeof text !== 'string' || text.length > 600)) || (on !== undefined && typeof on !== 'boolean')) throw new HttpError(400, 'BAD_ORDERS');
  await db.query('UPDATE clubs SET assistant_text=COALESCE($2, assistant_text), assistant_on=COALESCE($3, assistant_on) WHERE user_id=$1', [userId, text?.trim() ?? null, on ?? null]);
  return assistantView(db, userId);
}

const buyMatches = (pool, userId, now) => transaction(pool, async (db) => {
  await spendDiamonds(db, userId, RULES.packDiamonds, 'ASSISTANT', now);
  await db.query('UPDATE clubs SET assistant_matches=assistant_matches+$2 WHERE user_id=$1', [userId, RULES.packMatches]);
  return assistantView(db, userId);
});

// Called when a match is prepared: uses up one match if there is something to follow
async function ordersFor(db, clubId) {
  const [club] = (await db.query('SELECT user_id FROM clubs WHERE id=$1', [clubId])).rows;
  if (!club?.user_id) return RULES.bots; // a bot's manager changes things during the match too
  const [c] = (await db.query('SELECT assistant_text AS text FROM clubs WHERE id=$1 AND user_id IS NOT NULL AND assistant_on AND assistant_matches > 0', [clubId])).rows;
  const { rules } = c ? readOrders(c.text, await squadOf(db, clubId)) : { rules: [] };
  if (rules.length) await db.query('UPDATE clubs SET assistant_matches=assistant_matches-1 WHERE id=$1', [clubId]);
  return rules.map(({ when, then }) => ({ when, then }));
}

module.exports = { assistantView, saveOrders, buyMatches, ordersFor };
