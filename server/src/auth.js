'use strict';
const { post } = require('./inbox');
const crypto = require('node:crypto');
const { promisify } = require('node:util');
const { config } = require('../../shared/rules');
const { transaction, HttpError } = require('./db');
const { creditClub } = require('./progression');
const { seedClub, settleIn } = require('./squad');
const { openAcademy } = require('./youth');
const { takeOverBot } = require('./takeover');

const countryCodes = new Set(require('../../shared/countryCodes.json'));
const scrypt = promisify(crypto.scrypt);
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const SESSION_DAYS = 30, MAX_FAILURES = 5, LOCK_MINUTES = 15;

async function hashPassword(password, salt = crypto.randomBytes(16)) {
  return `${salt.toString('hex')}:${(await scrypt(password, salt, 64)).toString('hex')}`;
}
async function verifyPassword(password, stored) {
  const salt = Buffer.from(stored.split(':')[0], 'hex');
  return crypto.timingSafeEqual(Buffer.from(await hashPassword(password, salt)), Buffer.from(stored));
}
const dummyHash = hashPassword('unused-password'); // same work for unknown usernames

async function createSession(db, userId, now) {
  const token = crypto.randomBytes(32).toString('base64url');
  await db.query('INSERT INTO sessions(token_hash, user_id, expires_at_utc) VALUES ($1,$2,$3)',
    [sha256(token), userId, new Date(now.getTime() + SESSION_DAYS * 86400000).toISOString()]);
  return token;
}

const validPassword = (p) => typeof p === 'string' && p.length >= 8 && p.length <= 128;

async function register(pool, { username, password, clubName, continent, countryCode = 'GB' } = {}, now) {
  if (typeof username !== 'string' || !/^[A-Za-z0-9_]{3,32}$/.test(username)) throw new HttpError(400, 'BAD_USERNAME');
  if (!validPassword(password)) throw new HttpError(400, 'BAD_PASSWORD');
  if (typeof clubName !== 'string' || clubName.trim().length < 3 || clubName.length > 48) throw new HttpError(400, 'BAD_CLUB_NAME');
  if (!config.continents.some((c) => c.id === continent)) throw new HttpError(400, 'BAD_CONTINENT');
  if (!countryCodes.has(countryCode)) throw new HttpError(400, 'BAD_COUNTRY_CODE');
  const passwordHash = await hashPassword(password);
  try {
    return await transaction(pool, async (db) => {
      const userId = (await db.query('INSERT INTO users(username) VALUES ($1) RETURNING id', [username])).rows[0].id;
      await db.query("INSERT INTO auth_identities(provider, subject, user_id, password_hash) VALUES ('password',$1,$2,$3)",
        [username.toLowerCase(), userId, passwordHash]);
      const joinedLeague = await takeOverBot(db, { userId, name: clubName.trim(), continent, now });
      if (!joinedLeague) {
        const clubId = (await db.query(
          'INSERT INTO clubs(user_id, name, continent, club_balance_cash, managed_since_utc) VALUES ($1,$2,$3,0,$4) RETURNING id',
          [userId, clubName.trim(), continent, now.toISOString()])).rows[0].id;
        await seedClub(db, clubId);
      }
      const { id: clubId } = (await db.query('UPDATE clubs SET country_code=$2 WHERE user_id=$1 RETURNING id', [userId, countryCode])).rows[0];
      await settleIn(db, clubId, countryCode);
      await openAcademy(db, clubId, countryCode);
      await creditClub(db, userId, config.newClub.cr, 'STARTER_KIT');
      await db.query("INSERT INTO stadium_stands(user_id, side) SELECT $1, unnest(ARRAY['NORTH','SOUTH','EAST','WEST'])", [userId]);
      await post(db, userId, 'WELCOME', 'welcome', { club: clubName.trim(), cr: config.newClub.cr }, now);
      return { userId, joinedLeague, token: await createSession(db, userId, now) };
    });
  } catch (err) {
    if (err.code === '23505') throw new HttpError(409, 'USERNAME_TAKEN');
    throw err;
  }
}

async function login(pool, { username, password } = {}, now) {
  if (typeof username !== 'string' || username.length > 32 || !validPassword(password)) throw new HttpError(401, 'BAD_CREDENTIALS');
  const name = username.toLowerCase();
  const lock = (await pool.query('SELECT locked_until_utc FROM login_failures WHERE username_lower=$1', [name])).rows[0];
  if (lock?.locked_until_utc > now) throw new HttpError(429, 'TRY_LATER');
  const row = (await pool.query(
    "SELECT user_id, password_hash FROM auth_identities WHERE provider='password' AND subject=$1", [name])).rows[0];
  const ok = await verifyPassword(password, row?.password_hash ?? await dummyHash);
  if (!row || !ok) {
    await pool.query(
      `INSERT INTO login_failures AS f (username_lower, failures) VALUES ($1, 1)
       ON CONFLICT (username_lower) DO UPDATE SET
         failures = CASE WHEN f.failures + 1 >= $2 THEN 0 ELSE f.failures + 1 END,
         locked_until_utc = CASE WHEN f.failures + 1 >= $2 THEN $3::timestamptz ELSE f.locked_until_utc END`,
      [name, MAX_FAILURES, new Date(now.getTime() + LOCK_MINUTES * 60000).toISOString()]);
    throw new HttpError(401, 'BAD_CREDENTIALS');
  }
  await pool.query('DELETE FROM login_failures WHERE username_lower=$1', [name]);
  return { userId: row.user_id, token: await createSession(pool, row.user_id, now) };
}

async function authenticate(pool, header, now) {
  const token = /^Bearer ([A-Za-z0-9_-]{20,100})$/.exec(header ?? '')?.[1];
  const row = token && (await pool.query(
    'SELECT user_id FROM sessions WHERE token_hash=$1 AND expires_at_utc > $2', [sha256(token), now.toISOString()])).rows[0];
  if (!row) throw new HttpError(401, 'NOT_LOGGED_IN');
  return { userId: row.user_id, tokenHash: sha256(token) };
}

async function requireAdmin(pool, userId) {
  const row = (await pool.query('SELECT role FROM users WHERE id=$1', [userId])).rows[0];
  if (row?.role !== 'ADMIN') throw new HttpError(403, 'ADMIN_REQUIRED');
}

// Called by the Discord bot: signature = HMAC-SHA256(secret, "<unix seconds>.<raw body>")
async function linkDiscord(pool, secret, headers, raw, now) {
  if (!secret) throw new HttpError(503, 'DISCORD_NOT_CONFIGURED');
  const ts = Number(headers['x-timestamp']);
  const expected = crypto.createHmac('sha256', secret).update(`${headers['x-timestamp']}.${raw}`).digest('hex');
  const given = String(headers['x-signature'] ?? '');
  if (!(Math.abs(now.getTime() / 1000 - ts) <= 300) || given.length !== expected.length ||
      !crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected))) throw new HttpError(401, 'BAD_SIGNATURE');
  const { userId, discordId } = JSON.parse(raw);
  if (!/^[0-9a-f-]{36}$/.test(userId) || !/^\d{5,32}$/.test(discordId)) throw new HttpError(400, 'BAD_REQUEST');
  try {
    const r = await pool.query('UPDATE users SET discord_id=$2 WHERE id=$1 AND (discord_id IS NULL OR discord_id=$2) RETURNING id', [userId, discordId]);
    if (!r.rows.length) throw new HttpError(409, 'ALREADY_LINKED');
  } catch (err) {
    if (err.code === '23505') throw new HttpError(409, 'DISCORD_IN_USE');
    throw err;
  }
  return { linked: true };
}

module.exports = { hashPassword, register, login, authenticate, requireAdmin, linkDiscord };
