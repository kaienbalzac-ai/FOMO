'use strict';
const crypto = require('node:crypto');
const { config } = require('../../shared/rules');
const { transaction, HttpError } = require('./db');
const { getSquadLimit, storePlayer } = require('./squad');
const { generateFreeAgent, minimumWageCr } = require('../../shared/starter');

const askingFeeCr = (ovr) => Math.max(100000, ovr * 10000);

async function addListing(db, playerId, ovr, seasonId = null, fee = askingFeeCr(ovr)) {
  await db.query(
    `INSERT INTO market_listings(player_id, season_id, asking_fee_cr)
     VALUES ($1,$2,$3) ON CONFLICT (player_id) DO NOTHING`,
    [playerId, seasonId, fee]);
}

async function listSeasonPlayers(db, seasonId, continentId) {
  const { rows: bots } = await db.query(
    `SELECT p.id, p.ovr, p.club_id
       FROM league_entries e JOIN clubs c ON c.id=e.club_id
       JOIN players p ON p.club_id=c.id
      WHERE e.season_id=$1 AND e.continent=$2 AND c.user_id IS NULL AND p.position <> 'GK'
      ORDER BY c.id, p.id`, [seasonId, continentId]);
  const byClub = new Map();
  for (const player of bots) {
    if (!byClub.has(player.club_id)) byClub.set(player.club_id, []);
    byClub.get(player.club_id).push(player);
  }
  for (const players of byClub.values()) {
    const player = players[crypto.randomInt(players.length)];
    await addListing(db, player.id, player.ovr, seasonId);
  }

  for (const position of ['GK', 'CB', 'FB', 'DM', 'CM', 'AM', 'W', 'ST']) {
    const player = generateFreeAgent(position);
    const playerId = await storePlayer(db, null, player);
    await addListing(db, playerId, player.ovr, seasonId, 0);
  }
}

async function marketView(db, userId, now) {
  const { rows } = await db.query(
    `SELECT p.id, p.name, p.position, p.ovr, p.potential, p.attributes, c.id AS seller_club_id,
            c.name AS seller_name, c.user_id IS NULL AND c.id IS NOT NULL AS seller_is_bot,
            l.asking_fee_cr, p.minimum_wage_cr,
            (c.user_id=$1 OR EXISTS (
              SELECT 1 FROM scouting_jobs j JOIN staff s ON s.id=j.scout_id
               WHERE j.player_id=p.id AND s.club_id IN (SELECT id FROM clubs WHERE user_id=$1)
                 AND (j.status='COMPLETED' OR j.finishes_at <= $2)
            )) AS fully_scouted
       FROM market_listings l JOIN players p ON p.id=l.player_id
       LEFT JOIN clubs c ON c.id=p.club_id
      ORDER BY l.listed_at DESC, p.name`, [userId, now.toISOString()]);
  const players = rows.map((row) => {
    const { fully_scouted: fullyScouted, ...listing } = row;
    return {
      ...listing,
      ovr: fullyScouted ? listing.ovr : null,
      potential: fullyScouted ? listing.potential : null,
      attributes: fullyScouted ? listing.attributes : null,
      askingFeeCr: Number(listing.asking_fee_cr),
      wageDemandCr: Number(listing.minimum_wage_cr),
      sellerClubId: listing.seller_club_id,
      sellerIsBot: listing.seller_is_bot,
      sellerName: listing.seller_name,
    };
  });
  return { players, loans: 'COMING_SOON' };
}

async function requireRoom(db, userId) {
  const buyer = (await db.query(
    'SELECT id, club_balance_cash FROM clubs WHERE user_id=$1 FOR UPDATE', [userId])).rows[0];
  const limit = await getSquadLimit(db, userId);
  if (limit.used >= limit.max) throw new HttpError(409, 'SQUAD_FULL');
  return buyer;
}

async function completeTransfer(db, offer, buyer) {
  const listing = (await db.query(
    `SELECT l.player_id, p.club_id, p.position, p.is_goalkeeper
       FROM market_listings l JOIN players p ON p.id=l.player_id
      WHERE p.id=$1 FOR UPDATE OF l, p`, [offer.player_id])).rows[0];
  if (!listing) throw new HttpError(409, 'PLAYER_NOT_LISTED');
  if (listing.club_id === buyer.id) throw new HttpError(409, 'PLAYER_ALREADY_OWNED');
  const seller = listing.club_id
    ? (await db.query('SELECT id, user_id FROM clubs WHERE id=$1 FOR UPDATE', [listing.club_id])).rows[0]
    : null;
  if (Number(buyer.club_balance_cash) < Number(offer.amount_cr)) throw new HttpError(422, 'INSUFFICIENT_FUNDS');
  if (seller?.user_id) {
    const { rows } = await db.query(
      `SELECT count(*)::int AS players, count(*) FILTER (WHERE is_goalkeeper)::int AS keepers
         FROM players WHERE club_id=$1`, [seller.id]);
    if (rows[0].players <= config.squad.minPlayers ||
        (listing.is_goalkeeper && rows[0].keepers <= config.squad.minGoalkeepers)) {
      throw new HttpError(409, listing.is_goalkeeper ? 'MIN_GOALKEEPERS' : 'MIN_SQUAD_SIZE');
    }
  }

  const buyerBalance = (await db.query(
    `UPDATE clubs SET club_balance_cash=club_balance_cash-$2 WHERE id=$1
      RETURNING club_balance_cash`, [buyer.id, offer.amount_cr])).rows[0].club_balance_cash;
  if (offer.amount_cr > 0) {
    await db.query(
      'INSERT INTO cr_ledger(club_id, amount, balance_after, reason) VALUES ($1,$2,$3,$4)',
      [buyer.id, -offer.amount_cr, buyerBalance, 'TRANSFER_BUY']);
  }
  if (seller && offer.amount_cr > 0) {
    const sellerBalance = (await db.query(
      `UPDATE clubs SET club_balance_cash=club_balance_cash+$2 WHERE id=$1
        RETURNING club_balance_cash`, [seller.id, offer.amount_cr])).rows[0].club_balance_cash;
    await db.query(
      'INSERT INTO cr_ledger(club_id, amount, balance_after, reason) VALUES ($1,$2,$3,$4)',
      [seller.id, offer.amount_cr, sellerBalance, 'TRANSFER_SALE']);
  }

  await db.query('UPDATE players SET club_id=$2 WHERE id=$1', [offer.player_id, buyer.id]);
  await db.query('DELETE FROM market_listings WHERE player_id=$1', [offer.player_id]);
  await db.query(
    "UPDATE transfer_offers SET status='ACCEPTED', resolved_at=$2 WHERE id=$1",
    [offer.id, offer.now]);
  if (seller && !seller.user_id) {
    const replacement = generateFreeAgent(listing.position);
    await storePlayer(db, seller.id, replacement);
  }
  return { id: offer.id, playerId: offer.player_id, status: 'ACCEPTED', amountCr: Number(offer.amount_cr) };
}

async function submitOffer(pool, userId, playerId, amountCr, now) {
  if (!Number.isSafeInteger(amountCr) || amountCr < 0) throw new HttpError(400, 'BAD_OFFER_AMOUNT');
  return transaction(pool, async (db) => {
    const buyer = await requireRoom(db, userId);
    const listing = (await db.query(
      `SELECT l.asking_fee_cr, p.club_id FROM market_listings l JOIN players p ON p.id=l.player_id
        WHERE p.id=$1 FOR UPDATE OF l, p`, [playerId])).rows[0];
    if (!listing) throw new HttpError(404, 'PLAYER_NOT_LISTED');
    if (listing.club_id === buyer.id) throw new HttpError(409, 'PLAYER_ALREADY_OWNED');
    const { rows } = await db.query(
      `INSERT INTO transfer_offers(player_id, buyer_club_id, amount_cr)
       VALUES ($1,$2,$3) RETURNING id, player_id, buyer_club_id, amount_cr, status`,
      [playerId, buyer.id, amountCr]);
    const offer = { ...rows[0], now: now.toISOString() };
    const seller = listing.club_id
      ? (await db.query('SELECT user_id FROM clubs WHERE id=$1', [listing.club_id])).rows[0]
      : null;
    if (!seller || seller.user_id === null) {
      if (amountCr >= listing.asking_fee_cr) return completeTransfer(db, offer, buyer);
      await db.query("UPDATE transfer_offers SET status='REJECTED', resolved_at=$2 WHERE id=$1",
        [offer.id, now.toISOString()]);
      return { id: offer.id, playerId, status: 'REJECTED', amountCr };
    }
    return { id: offer.id, playerId, status: 'PENDING', amountCr };
  }).catch((error) => {
    if (error.code === '23505') throw new HttpError(409, 'OFFER_ALREADY_PENDING');
    throw error;
  });
}

async function withdrawOffer(pool, userId, offerId, now) {
  return transaction(pool, async (db) => {
    const { rows } = await db.query(
      `UPDATE transfer_offers o SET status='WITHDRAWN', resolved_at=$3
        FROM clubs c WHERE o.id=$1 AND o.buyer_club_id=c.id AND c.user_id=$2 AND o.status='PENDING'
        RETURNING o.id, o.status`, [offerId, userId, now.toISOString()]);
    if (!rows.length) throw new HttpError(404, 'OFFER_NOT_FOUND');
    return rows[0];
  });
}

async function acceptOffer(pool, userId, offerId, now) {
  return transaction(pool, async (db) => {
    const offer = (await db.query(
      `SELECT o.id, o.player_id, o.amount_cr, o.buyer_club_id, c.id AS seller_club_id
         FROM transfer_offers o JOIN players p ON p.id=o.player_id JOIN clubs c ON c.id=p.club_id
        WHERE o.id=$1 AND c.user_id=$2 AND o.status='PENDING' FOR UPDATE OF o, c`, [offerId, userId])).rows[0];
    if (!offer) throw new HttpError(404, 'OFFER_NOT_FOUND');
    const buyer = (await db.query(
      'SELECT id, club_balance_cash, user_id FROM clubs WHERE id=$1 FOR UPDATE', [offer.buyer_club_id])).rows[0];
    const limit = await getSquadLimit(db, buyer.user_id);
    if (limit.used >= limit.max) throw new HttpError(409, 'SQUAD_FULL');
    return completeTransfer(db, { ...offer, now: now.toISOString() }, buyer);
  });
}

async function offersView(db, userId) {
  const { rows } = await db.query(
    `SELECT o.id, o.player_id, p.name AS player_name, o.amount_cr, o.status, o.created_at,
            buyer.user_id=$1 AS is_buyer
       FROM transfer_offers o JOIN players p ON p.id=o.player_id
       JOIN clubs buyer ON buyer.id=o.buyer_club_id
       LEFT JOIN clubs seller ON seller.id=p.club_id
      WHERE buyer.user_id=$1 OR seller.user_id=$1
      ORDER BY o.created_at DESC LIMIT 50`, [userId]);
  return { offers: rows.map((row) => ({ ...row, amount_cr: Number(row.amount_cr) })) };
}

module.exports = {
  listSeasonPlayers, marketView, submitOffer, withdrawOffer, acceptOffer, offersView, minimumWageCr, askingFeeCr, addListing,
};
