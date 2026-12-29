'use strict';
const { config } = require('../../shared/rules');
const { transaction, HttpError } = require('./db');
const { awardXp, creditClub } = require('./progression');
const {
  createSeason, scheduleLeaguesInTransaction, drawCupRoundInTransaction,
} = require('./schedule');

const { PASSES } = require('./skins');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function assertAdmin(db, adminUserId) {
  const { rows } = await db.query('SELECT role FROM users WHERE id=$1 FOR SHARE', [adminUserId]);
  if (rows[0]?.role !== 'ADMIN') throw new HttpError(403, 'ADMIN_REQUIRED');
}

function validReason(reason) {
  return typeof reason === 'string' && reason.trim().length > 0 && reason.trim().length <= 500;
}

function validAmount(amount) {
  return Number.isSafeInteger(amount) && amount > 0;
}

function normalizeGrant(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new HttpError(400, 'BAD_REQUEST');
  if (typeof input.type !== 'string' || !/^[A-Za-z][A-Za-z0-9_]{0,31}$/.test(input.type.trim())) {
    throw new HttpError(400, 'BAD_GRANT_TYPE');
  }
  if (!validReason(input.reason)) throw new HttpError(400, 'BAD_REASON');
  const type = input.type.trim().toUpperCase() === 'CURRENCY' ? 'CR' : input.type.trim().toUpperCase();
  const amount = input.amount;
  if (['CR', 'XP'].includes(type) ? !validAmount(amount) : amount !== undefined && !validAmount(amount)) {
    throw new HttpError(400, 'BAD_AMOUNT');
  }
  const payload = input.payload ?? {};
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new HttpError(400, 'BAD_PAYLOAD');
  return { type, amount: amount ?? null, payload, reason: input.reason.trim() };
}

function validateIdempotencyKey(key) {
  if (typeof key !== 'string' || key.length < 1 || key.length > 128) throw new HttpError(400, 'IDEMPOTENCY_KEY_REQUIRED');
  return key;
}

async function writeAudit(db, adminUserId, actionType, { targetUserId, targetPlayerId, seasonId, metadata = {} } = {}, now) {
  await db.query(
    `INSERT INTO admin_audit_log(admin_user_id, action_type, target_user_id, target_player_id, season_id, metadata, created_at_utc)
     VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [adminUserId, actionType, targetUserId ?? null, targetPlayerId ?? null, seasonId ?? null, JSON.stringify(metadata), now.toISOString()]);
}

async function issueGrant(pool, adminUserId, userId, input, idempotencyKey, now, fundInjection = false) {
  if (!UUID.test(userId)) throw new HttpError(400, 'BAD_USER_ID');
  const key = validateIdempotencyKey(idempotencyKey);
  const grant = normalizeGrant(input);
  if (fundInjection && grant.type !== 'CR') throw new HttpError(400, 'BAD_GRANT_TYPE');

  return transaction(pool, async (db) => {
    await assertAdmin(db, adminUserId);
    const target = (await db.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [userId])).rows[0];
    if (!target) throw new HttpError(404, 'USER_NOT_FOUND');
    if (grant.type === 'CR' &&
        !(await db.query('SELECT id FROM clubs WHERE user_id=$1 FOR UPDATE', [userId])).rows.length) {
      throw new HttpError(409, 'USER_HAS_NO_CLUB');
    }

    const inserted = await db.query(
      `INSERT INTO admin_grants(granted_by_user_id, user_id, grant_type, amount, payload, reason, idempotency_key)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (granted_by_user_id, idempotency_key) DO NOTHING
       RETURNING id, user_id, grant_type, amount, payload, reason, created_at_utc`,
      [adminUserId, userId, grant.type, grant.amount, JSON.stringify(grant.payload), grant.reason, key]);
    if (!inserted.rows.length) throw new HttpError(409, 'IDEMPOTENCY_KEY_USED');

    if (grant.type === 'CR') {
      await creditClub(db, userId, grant.amount, fundInjection ? 'ADMIN_FUND_INJECTION' : 'ADMIN_GRANT');
    } else if (grant.type === 'XP') {
      await awardXp(db, userId, grant.amount, 'ADMIN_GRANT');
    }
    await writeAudit(db, adminUserId, fundInjection ? 'FUNDS_INJECTED' : 'PERSONAL_GRANT_ISSUED', {
      targetUserId: userId,
      metadata: { grantId: inserted.rows[0].id, grantType: grant.type, amount: grant.amount, reason: grant.reason },
    }, now);
    return { grant: inserted.rows[0] };
  });
}

async function listGrants(pool, userId) {
  if (!UUID.test(userId)) throw new HttpError(400, 'BAD_USER_ID');
  const { rows } = await pool.query(
    `SELECT id, user_id, grant_type, amount, payload, reason, created_at_utc
       FROM admin_grants WHERE user_id=$1 ORDER BY id DESC LIMIT 100`, [userId]);
  return { grants: rows };
}

function searchTerm(value) {
  const term = typeof value === 'string' ? value.trim() : '';
  if (term.length < 2 || term.length > 64) throw new HttpError(400, 'BAD_SEARCH_QUERY');
  return `%${term}%`;
}

async function searchUsers(pool, query) {
  const pattern = searchTerm(query);
  const { rows } = await pool.query(
    `SELECT u.id, u.username, u.role, c.id AS club_id, c.name AS club_name
       FROM users u LEFT JOIN clubs c ON c.user_id=u.id
      WHERE u.username ILIKE $1 OR c.name ILIKE $1
      ORDER BY u.username LIMIT 50`, [pattern]);
  return { users: rows };
}

async function searchPlayers(pool, adminUserId, query, now = new Date()) {
  const pattern = searchTerm(query);
  return transaction(pool, async (db) => {
    await assertAdmin(db, adminUserId);
    const { rows } = await db.query(
      `SELECT p.id, p.name, p.position, p.ovr, p.potential, p.attributes,
              c.name AS club_name, u.username,
              h.consistency, h.important_matches, h.injury_proneness, h.dirtiness, h.versatility
         FROM players p
         LEFT JOIN clubs c ON c.id=p.club_id
         LEFT JOIN users u ON u.id=c.user_id
         JOIN player_hidden h ON h.player_id=p.id
        WHERE p.name ILIKE $1 OR c.name ILIKE $1 OR u.username ILIKE $1
        ORDER BY p.name LIMIT 50`, [pattern]);
    for (const player of rows) {
      await writeAudit(db, adminUserId, 'PLAYER_DATA_VIEWED', { targetPlayerId: player.id }, now);
    }
    return {
      players: rows.map(({
        consistency, important_matches, injury_proneness, dirtiness, versatility, ...player
      }) => ({
        ...player,
        abilities: { consistency, important_matches, injury_proneness, dirtiness, versatility },
      })),
    };
  });
}

async function setUserRole(pool, adminUserId, userId, requestedRole, now) {
  if (!UUID.test(userId)) throw new HttpError(400, 'BAD_USER_ID');
  if (!['PLAYER', 'ADMIN'].includes(requestedRole)) throw new HttpError(400, 'BAD_ROLE');
  return transaction(pool, async (db) => {
    await db.query("SELECT pg_advisory_xact_lock(hashtext('admin:role-change'))");
    await assertAdmin(db, adminUserId);
    const target = (await db.query('SELECT role FROM users WHERE id=$1 FOR UPDATE', [userId])).rows[0];
    if (!target) throw new HttpError(404, 'USER_NOT_FOUND');
    if (target.role === requestedRole) return { userId, role: requestedRole };
    if (target.role === 'ADMIN' && requestedRole === 'PLAYER') {
      const count = (await db.query("SELECT count(*)::int AS n FROM users WHERE role='ADMIN'")).rows[0].n;
      if (count <= 1) throw new HttpError(409, 'LAST_ADMIN');
    }
    await db.query('UPDATE users SET role=$2 WHERE id=$1', [userId, requestedRole]);
    await writeAudit(db, adminUserId, 'ROLE_CHANGED', {
      targetUserId: userId, metadata: { from: target.role, to: requestedRole },
    }, now);
    return { userId, role: requestedRole };
  });
}

async function createFirstSeasonDraft(pool, adminUserId, year, now) {
  if (!Number.isInteger(year) || year < 2000 || year > 9999) throw new HttpError(400, 'BAD_YEAR');
  return transaction(pool, async (db) => {
    await assertAdmin(db, adminUserId);
    await db.query("SELECT pg_advisory_xact_lock(hashtext('admin:first-season'))");
    if ((await db.query('SELECT 1 FROM seasons LIMIT 1')).rows.length) {
      throw new HttpError(409, 'SEASON_ALREADY_EXISTS');
    }
    const seasonId = await createSeason(db, year, 1, 'DRAFT');
    await writeAudit(db, adminUserId, 'SEASON_DRAFT_CREATED', {
      seasonId, metadata: { year, number: 1 },
    }, now);
    return { id: seasonId, year, number: 1, status: 'DRAFT' };
  });
}

async function startFirstSeason(pool, adminUserId, seasonId, now) {
  if (!/^\d+$/.test(String(seasonId))) throw new HttpError(400, 'BAD_SEASON_ID');
  return transaction(pool, async (db) => {
    await assertAdmin(db, adminUserId);
    const season = (await db.query(
      'SELECT year, number, status FROM seasons WHERE id=$1 FOR UPDATE', [seasonId])).rows[0];
    if (!season) throw new HttpError(404, 'SEASON_NOT_FOUND');
    if (season.number !== 1 || season.status !== 'DRAFT') throw new HttpError(409, 'SEASON_NOT_DRAFT');

    const startedAt = now.toISOString();
    await db.query(
      `UPDATE seasons SET status='ACTIVE', starts_utc=$2, started_at_utc=$2, started_by_user_id=$3 WHERE id=$1`,
      [seasonId, startedAt, adminUserId]);
    for (const { id: continent } of config.continents) {
      await scheduleLeaguesInTransaction(db, seasonId, continent);
      await drawCupRoundInTransaction(db, seasonId, continent);
    }
    await writeAudit(db, adminUserId, 'SEASON_STARTED', {
      seasonId, metadata: { year: season.year, number: season.number },
    }, now);
    return { id: Number(seasonId), year: season.year, number: season.number, status: 'ACTIVE', startedAt };
  });
}

async function listSeasons(pool) {
  const { rows } = await pool.query(
    `SELECT id, year, number, status, starts_utc, started_at_utc
       FROM seasons ORDER BY starts_utc DESC, id DESC`);
  return { seasons: rows };
}

async function hiddenAbilities(pool, adminUserId, playerId, now) {
  if (!UUID.test(playerId)) throw new HttpError(400, 'BAD_PLAYER_ID');
  return transaction(pool, async (db) => {
    await assertAdmin(db, adminUserId);
    const { rows } = await db.query(
      `SELECT p.id, p.name, p.position, p.ovr, p.potential, p.attributes, c.name AS club_name,
              h.consistency, h.important_matches, h.injury_proneness, h.dirtiness, h.versatility
         FROM players p JOIN player_hidden h ON h.player_id=p.id
         LEFT JOIN clubs c ON c.id=p.club_id
        WHERE p.id=$1`, [playerId]);
    if (!rows.length) throw new HttpError(404, 'PLAYER_NOT_FOUND');
    const { id, name, position, ovr, potential, attributes, club_name: clubName,
      consistency, important_matches, injury_proneness, dirtiness, versatility } = rows[0];
    await writeAudit(db, adminUserId, 'HIDDEN_ABILITIES_VIEWED', { targetPlayerId: id }, now);
    return {
      playerId: id, name, position, ovr: Number(ovr), potential: Number(potential), attributes, clubName,
      abilities: { consistency, important_matches, injury_proneness, dirtiness, versatility },
    };
  });
}

// Client, Staff and Founder passes are given by hand
async function setPass(pool, adminUserId, userId, pass, give, now) {
  if (!UUID.test(userId)) throw new HttpError(400, 'BAD_USER_ID');
  if (!PASSES.includes(pass)) throw new HttpError(400, 'BAD_PASS');
  return transaction(pool, async (db) => {
    await assertAdmin(db, adminUserId);
    if (!(await db.query('SELECT 1 FROM users WHERE id=$1', [userId])).rows[0]) throw new HttpError(404, 'USER_NOT_FOUND');
    if (give) await db.query('INSERT INTO user_passes(user_id, pass, given_by, given_at_utc) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING', [userId, pass, adminUserId, now.toISOString()]);
    else await db.query('DELETE FROM user_passes WHERE user_id=$1 AND pass=$2', [userId, pass]);
    await writeAudit(db, adminUserId, give ? 'PASS_GIVEN' : 'PASS_TAKEN', { targetUserId: userId, metadata: { pass } }, now);
    return { passes: (await db.query('SELECT pass FROM user_passes WHERE user_id=$1 ORDER BY pass', [userId])).rows.map((r) => r.pass) };
  });
}

module.exports = {
  setPass,
  issueGrant, listGrants, searchUsers, searchPlayers, setUserRole, createFirstSeasonDraft,
  startFirstSeason, listSeasons, hiddenAbilities,
};
