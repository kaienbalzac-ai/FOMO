'use strict';
const crypto = require('node:crypto');
const { config } = require('../../shared/rules');
const { noWaiting } = require('./progression');
const { looksOf } = require('./skins');
const { transaction, HttpError } = require('./db');
const { rankOf } = require('../../shared/reputation');
const { loadStanding, gateOf } = require('./reputation');

const SIDES = ['NORTH', 'SOUTH', 'EAST', 'WEST'];
const ENDPOINT = '/stadium/upgrade';
const ticketPrice = (division) => config.pyramid.divisions.find((item) => item.id === division).ticketCr;

function standCapacity(level) {
  return config.stadium.levels.find((item) => item.level === level).capacity / SIDES.length;
}

async function completeFinishedUpgrades(db, userId, now) {
  const capacityCases = config.stadium.levels
    .map((item, index) => `WHEN ${item.level} THEN $${index + 3}`)
    .join(' ');
  const capacities = config.stadium.levels.map((item) => item.capacity / SIDES.length);
  await db.query(
    `UPDATE stadium_stands
        SET level=target_level,
            capacity=CASE target_level ${capacityCases} ELSE capacity END,
            upgrade_in_progress=FALSE, target_level=NULL, construction_finish_utc=NULL
      WHERE user_id=$1 AND upgrade_in_progress=TRUE AND construction_finish_utc <= $2`,
    [userId, now.toISOString(), ...capacities]);
}

async function talentDiscount(db, userId) {
  const effect = config.talents.effects.find((item) => item.effect === 'STADIUM_UPGRADE');
  if (!effect) return 0;
  const { rows } = await db.query('SELECT node_id FROM talent_unlocks WHERE user_id=$1', [userId]);
  const applicableNodes = new Set(effect.nodes);
  const total = rows.reduce((sum, row) => sum + (
    applicableNodes.has(row.node_id) ? -effect.perNode / 100 : 0
  ), 0);
  return Math.min(config.stadium.discount.talentMax, total);
}

function upgradeCost(baseCr, discount) {
  const { globalFloor } = config.stadium.discount;
  return Math.max(Math.round(baseCr * (1 - discount)), Math.ceil(baseCr * globalFloor));
}

async function stadiumStatus(db, userId, now) {
  await completeFinishedUpgrades(db, userId, now);
  const club = (await db.query(
    `SELECT id, fans, current_division, stadium_skin, club_balance_cash AS cr
       FROM clubs WHERE user_id=$1`, [userId])).rows[0];
  if (!club) throw new HttpError(404, 'USER_NOT_FOUND');
  const { rows } = await db.query(
    `SELECT side, level, capacity, upgrade_in_progress, target_level, construction_finish_utc
       FROM stadium_stands WHERE user_id=$1`, [userId]);
  if (rows.length !== SIDES.length || SIDES.some((side) => !rows.some((stand) => stand.side === side))) {
    throw new HttpError(500, 'STADIUM_DATA_INVALID');
  }

  const discount = await talentDiscount(db, userId);
  const stands = SIDES.map((side) => {
    const stand = rows.find((item) => item.side === side);
    const level = Number(stand.level);
    const levelConfig = config.stadium.levels.find((item) => item.level === level);
    const perk = config.stadium.standPerksPercentPerLevel[side];
    const targetLevel = level + 1;
    const targetConfig = config.stadium.levels.find((item) => item.level === targetLevel);
    const construction = stand.upgrade_in_progress ? {
      targetLevel: Number(stand.target_level),
      targetName: config.stadium.levels.find((item) => item.level === Number(stand.target_level)).name,
      targetCapacity: standCapacity(Number(stand.target_level)),
      finishUtc: new Date(stand.construction_finish_utc).toISOString(),
      buildHours: config.stadium.levels.find((item) => item.level === Number(stand.target_level)).buildHours,
    } : null;
    return {
      side,
      level,
      name: levelConfig.name,
      capacity: Number(stand.capacity),
      perk: Object.entries(perk).map(([effect, perLevel]) => ({
        effect,
        percent: perLevel * level,
        percentPerLevel: perLevel,
      })),
      construction,
      nextUpgrade: targetConfig ? {
        level: targetLevel,
        name: targetConfig.name,
        capacity: standCapacity(targetLevel),
        baseCostCr: targetConfig.perSideCr,
        costCr: upgradeCost(targetConfig.perSideCr, discount),
        discountPercent: discount * 100,
        buildHours: targetConfig.buildHours,
      } : null,
    };
  });
  const capacity = stands.reduce((sum, stand) => sum + stand.capacity, 0);
  const division = config.pyramid.divisions.find((item) => item.id === club.current_division);
  const standing = await loadStanding(db, club.id), { fill: fillRate, attendance: expectedAttendance } = gateOf(standing);

  return {
    fans: Number(club.fans),
    cr: Number(club.cr),
    capacity,
    division: { id: division.id, name: division.name, ticketPriceCr: division.ticketCr },
    reputation: standing.reputation, rank: rankOf(standing.reputation),
    ticketing: {
      fillRate,
      expectedAttendance,
      estimatedRevenueCr: expectedAttendance * ticketPrice(club.current_division),
    },
    stands, skin: club.stadium_skin, skins: await looksOf(db, userId), diamonds: (await db.query('SELECT diamonds FROM users WHERE id=$1', [userId])).rows[0].diamonds,
  };
}

async function getStadium(pool, userId, now) {
  return transaction(pool, (db) => stadiumStatus(db, userId, now));
}

async function upgradeStand(pool, userId, key, side, now) {
  if (typeof key !== 'string' || key.length === 0 || key.length > 128) {
    throw new HttpError(400, 'IDEMPOTENCY_KEY_REQUIRED');
  }
  if (!SIDES.includes(side)) throw new HttpError(400, 'BAD_STADIUM_SIDE');
  const hash = crypto.createHash('sha256').update(JSON.stringify({ side })).digest('hex');

  return transaction(pool, async (db) => {
    const club = (await db.query(
      `SELECT id, club_balance_cash AS cr FROM clubs WHERE user_id=$1 FOR UPDATE`, [userId])).rows[0];
    if (!club) throw new HttpError(404, 'USER_NOT_FOUND');

    const seen = (await db.query(
      `SELECT endpoint, request_hash, response_code, response_body
         FROM idempotency_log WHERE user_id=$1 AND idempotency_key=$2`, [userId, key])).rows[0];
    if (seen) {
      if (seen.endpoint !== ENDPOINT || seen.request_hash !== hash) {
        throw new HttpError(422, 'IDEMPOTENCY_KEY_REUSED');
      }
      return { status: seen.response_code, body: seen.response_body };
    }

    await completeFinishedUpgrades(db, userId, now);
    const stand = (await db.query(
      `SELECT side, level, upgrade_in_progress FROM stadium_stands
        WHERE user_id=$1 AND side=$2 FOR UPDATE`, [userId, side])).rows[0];
    if (!stand) throw new HttpError(500, 'STADIUM_DATA_INVALID');
    if (stand.upgrade_in_progress) throw new HttpError(409, 'STADIUM_UPGRADE_IN_PROGRESS');

    const targetLevel = Number(stand.level) + 1;
    const target = config.stadium.levels.find((item) => item.level === targetLevel);
    if (!target) throw new HttpError(409, 'STADIUM_LEVEL_MAX');

    const discount = await talentDiscount(db, userId);
    const costCr = upgradeCost(target.perSideCr, discount);
    const debit = await db.query(
      `UPDATE clubs SET club_balance_cash=club_balance_cash-$2
        WHERE id=$1 AND club_balance_cash >= $2 RETURNING club_balance_cash`,
      [club.id, costCr]);
    if (!debit.rows[0]) throw new HttpError(409, 'INSUFFICIENT_CR');

    const finishUtc = new Date(now.getTime() + (await noWaiting(db, userId) ? 0 : target.buildHours * 3600000));
    await db.query(
      `UPDATE stadium_stands
          SET upgrade_in_progress=TRUE, target_level=$3, construction_finish_utc=$4
        WHERE user_id=$1 AND side=$2`,
      [userId, side, targetLevel, finishUtc.toISOString()]);
    await db.query(
      `INSERT INTO cr_ledger(club_id, amount, balance_after, reason)
       VALUES ($1,$2,$3,'STADIUM_UPGRADE')`,
      [club.id, -costCr, debit.rows[0].club_balance_cash]);

    const body = {
      ...(await stadiumStatus(db, userId, now)),
      upgrade: { side, targetLevel, costCr, finishUtc: finishUtc.toISOString() },
    };
    await db.query(
      `INSERT INTO idempotency_log(user_id, idempotency_key, endpoint, request_hash, response_code, response_body)
       VALUES ($1,$2,$3,$4,200,$5)`,
      [userId, key, ENDPOINT, hash, JSON.stringify(body)]);
    return { status: 200, body };
  });
}

module.exports = { getStadium, upgradeStand };
