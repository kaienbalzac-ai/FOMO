'use strict';
// News for one manager. Messages hold facts; the app turns them into words.
const { config } = require('../../shared/rules');

const RULES = config.inbox;

// Runs inside the transaction of whatever happened. The same key is only ever posted once.
async function post(db, userId, kind, key, data, at) {
  if (!userId) return; // bots read nothing
  await db.query(
    `INSERT INTO inbox_messages(user_id, kind, message_key, payload, created_at_utc) VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (user_id, message_key) DO NOTHING`, [userId, kind, key, JSON.stringify(data), at.toISOString()]);
}

const unreadCount = async (db, userId) => (await db.query(
  'SELECT count(*)::int AS n FROM inbox_messages WHERE user_id=$1 AND read_at_utc IS NULL', [userId])).rows[0].n;

async function getInbox(db, userId, now) {
  await db.query('DELETE FROM inbox_messages WHERE user_id=$1 AND created_at_utc < $2',
    [userId, new Date(now.getTime() - RULES.keepDays * 86400000).toISOString()]);
  const { rows } = await db.query(
    `SELECT id, kind, payload, created_at_utc, read_at_utc IS NOT NULL AS read FROM inbox_messages
      WHERE user_id=$1 ORDER BY created_at_utc DESC, id DESC LIMIT $2`, [userId, RULES.shown]);
  return {
    unread: await unreadCount(db, userId),
    messages: rows.map((m) => ({ id: String(m.id), kind: m.kind, data: m.payload, atUtc: m.created_at_utc.toISOString(), read: m.read })),
  };
}

// Only what the manager has seen: news that arrived while reading stays unread
async function markRead(db, userId, body, now) {
  const upTo = /^\d{1,18}$/.test(String(body?.upToId ?? '')) ? String(body.upToId) : '0';
  await db.query('UPDATE inbox_messages SET read_at_utc=$3 WHERE user_id=$1 AND id <= $2::bigint AND read_at_utc IS NULL', [userId, upTo, now.toISOString()]);
  return { unread: await unreadCount(db, userId) };
}

module.exports = { post, getInbox, markRead, unreadCount };
