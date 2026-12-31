'use strict';
// The seller names a price, clubs bid, and the highest bid wins. A bid in the last minute puts the clock back to one minute.
const crypto = require('node:crypto');
const { config } = require('../../shared/rules');
const { generateSpecial } = require('../../shared/starter');
const { insertPlayer } = require('./youth');
const { transaction, HttpError } = require('./db');
const { creditClub, squadCapacity } = require('./progression');
const { budgetStatus, clubForUser, insertBotReplacement, minimumWageDemand, squadSize } = require('./recruitment');
const { NOT_AUCTIONED, NOT_LIVE, NOT_LOANED, chance, dropWeakest, fairFee, moveTo, record, saleTerms } = require('./transfers');
const { post } = require('./inbox');

const RULES = config.auctions;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LAST = RULES.lastSeconds * 1000;
const rows = async (db, sql, params) => (await db.query(sql, params)).rows;
const whole = (n) => Number.isSafeInteger(n) && n > 0;

const step = (cr) => Math.max(RULES.minStepCr, Math.ceil(cr * RULES.stepPct / 100 / RULES.minStepCr) * RULES.minStepCr);
const nextBid = (a) => (a.top_cr === null ? Number(a.start_cr) : Number(a.top_cr) + step(Number(a.top_cr)));
const maxPrice = (player) => fairFee(player) * RULES.maxTimesFair;

// Managers first, then clubs, always in the same order, so two deals never wait for each other
async function lockClubs(db, ids) {
  const known = [...new Set(ids.filter(Boolean))];
  await db.query('SELECT id FROM users WHERE id IN (SELECT user_id FROM clubs WHERE id=ANY($1::uuid[])) ORDER BY id FOR UPDATE', [known]);
  return new Map((await rows(db, 'SELECT id, name, user_id, club_balance_cash AS cash FROM clubs WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE', [known])).map((c) => [c.id, c]));
}

// Takes the money of a bid, or gives it back. A bot's account only shows the deal itself.
async function money(db, club, amount, reason) {
  const [{ cash }] = await rows(db, 'UPDATE clubs SET club_balance_cash=club_balance_cash+$2 WHERE id=$1 RETURNING club_balance_cash AS cash', [club.id, amount]);
  if (club.user_id) await db.query('INSERT INTO cr_ledger(club_id, amount, balance_after, reason) VALUES ($1,$2,$3,$4)', [club.id, amount, cash, reason]);
}
const botLedger = (db, clubId, amount, reason) => db.query(
  'INSERT INTO cr_ledger(club_id, amount, balance_after, reason) SELECT id, $2, club_balance_cash, $3 FROM clubs WHERE id=$1', [clubId, amount, reason]);

const insert = async (db, { player, clubId, startCr, minutes, now, special = null }) => (await rows(db,
  `INSERT INTO auctions(player_id, seller_club_id, start_cr, wage_cr, opened_at_utc, ends_at_utc, special) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
  [player.id, clubId, startCr, minimumWageDemand(player.ovr, player.wage_cr, player.price_factor), now.toISOString(), new Date(now.getTime() + minutes * 60000).toISOString(), special]))[0].id;

const PLAYER = 'p.id, p.name, p.position, p.ovr, p.potential, p.age, p.wage_cr, p.price_factor, p.country_code';

async function myPlayer(db, userId, playerId, now, lock) {
  if (!UUID.test(playerId ?? '')) throw new HttpError(400, 'BAD_SQUAD_PLAYER');
  const club = await clubForUser(db, userId, lock);
  const [player] = await rows(db, `SELECT ${PLAYER} FROM players p WHERE p.id=$1 AND p.club_id=$2 ${lock ? 'FOR UPDATE' : ''}`, [playerId, club.id]);
  if (!player) throw new HttpError(404, 'SQUAD_PLAYER_NOT_FOUND');
  const terms = await saleTerms(db, club.id, player, now);
  return { club, player, terms };
}

// What the seller sees before he names a price
async function auctionTerms(db, userId, playerId, now) {
  const { player, terms } = await myPlayer(db, userId, playerId, now, false);
  return { fairCr: fairFee(player), maxCr: maxPrice(player), minutes: RULES.minutes, ...terms };
}

function open(pool, userId, playerId, body, now) {
  return transaction(pool, async (db) => {
    const { startCr, minutes } = body ?? {};
    if (!whole(startCr) || !RULES.minutes.includes(minutes)) throw new HttpError(400, 'BAD_AUCTION');
    const { club, player } = await myPlayer(db, userId, playerId, now, true);
    if (startCr > maxPrice(player)) throw new HttpError(400, 'PRICE_TOO_HIGH');
    return { status: 201, body: { id: String(await insert(db, { player, clubId: club.id, startCr, minutes, now })) } };
  });
}

async function lockAuction(db, id) {
  if (!/^\d{1,18}$/.test(String(id))) throw new HttpError(404, 'AUCTION_NOT_FOUND');
  const [a] = await rows(db, 'SELECT * FROM auctions WHERE id=$1 FOR UPDATE', [id]);
  if (!a) throw new HttpError(404, 'AUCTION_NOT_FOUND');
  return a;
}

// One bid, from a manager or a bot. Runs with the auction locked.
async function place(db, a, clubId, amountCr, now) {
  if (a.status !== 'OPEN' || a.ends_at_utc <= now) throw new HttpError(409, 'AUCTION_OVER');
  if (a.seller_club_id && a.seller_club_id === clubId) throw new HttpError(409, 'YOUR_OWN_AUCTION');
  if (a.top_club_id === clubId) throw new HttpError(409, 'ALREADY_LEADING');
  const clubs = await lockClubs(db, [clubId, a.top_club_id]);
  const [player] = await rows(db, `SELECT ${PLAYER} FROM players p WHERE p.id=$1`, [a.player_id]);
  const me = clubs.get(clubId), before = clubs.get(a.top_club_id);
  if (amountCr < nextBid(a)) throw new HttpError(409, 'BID_TOO_LOW');
  if (amountCr > Math.max(maxPrice(player), nextBid(a))) throw new HttpError(400, 'PRICE_TOO_HIGH');
  if (me.user_id) {
    const budget = await budgetStatus(db, me.user_id, await clubForUser(db, me.user_id));
    if (budget.availableBalanceCr < amountCr) throw new HttpError(409, 'INSUFFICIENT_CR');
    if (budget.availableWageCr < Number(a.wage_cr)) throw new HttpError(409, 'INSUFFICIENT_WAGE_BUDGET');
    if (await squadSize(db, clubId) >= await squadCapacity(db, me.user_id)) throw new HttpError(409, 'SQUAD_FULL');
  } else if (Number(me.cash) < amountCr) throw new HttpError(409, 'INSUFFICIENT_CR');
  if (before) {
    await money(db, before, Number(a.top_cr), 'AUCTION_BID');
    await post(db, before.user_id, 'AUCTION_OUTBID', `auction:${a.id}:outbid`, { player: player.name, club: me.name, cr: amountCr }, now);
  }
  await money(db, me, -amountCr, 'AUCTION_BID');
  await db.query('INSERT INTO auction_bids(auction_id, club_id, club_name, amount_cr, at_utc) VALUES ($1,$2,$3,$4,$5)', [a.id, clubId, me.name, amountCr, now.toISOString()]);
  const ends = a.ends_at_utc - now <= LAST ? new Date(now.getTime() + LAST) : a.ends_at_utc;
  await db.query('UPDATE auctions SET top_cr=$2, top_club_id=$3, bids=bids+1, ends_at_utc=$4 WHERE id=$1', [a.id, amountCr, clubId, ends.toISOString()]);
  return { topCr: amountCr, leftMs: ends - now };
}

function bid(pool, userId, id, body, now) {
  return transaction(pool, async (db) => {
    if (!whole(body?.amountCr)) throw new HttpError(400, 'BAD_AUCTION');
    const a = await lockAuction(db, id);
    const { id: clubId } = await clubForUser(db, userId);
    return { status: 200, body: await place(db, a, clubId, body.amountCr, now) };
  });
}

const close = (db, a, status, now) => db.query('UPDATE auctions SET status=$2, closed_at_utc=$3 WHERE id=$1', [a.id, status, now.toISOString()]);

function cancel(pool, userId, id, now) {
  return transaction(pool, async (db) => {
    const a = await lockAuction(db, id);
    if (a.seller_club_id !== (await clubForUser(db, userId)).id) throw new HttpError(404, 'AUCTION_NOT_FOUND');
    if (a.status !== 'OPEN' || a.ends_at_utc <= now) throw new HttpError(409, 'AUCTION_OVER');
    if (a.bids > 0) throw new HttpError(409, 'AUCTION_HAS_BIDS');
    await close(db, a, 'CANCELLED', now);
    return { status: 200, body: { id: String(a.id) } };
  });
}

// The clock has run out: the highest bidder gets the player and the seller gets the money
function finish(pool, id, now) {
  return transaction(pool, async (db) => {
    const [a] = await rows(db, "SELECT * FROM auctions WHERE id=$1 AND status='OPEN' AND ends_at_utc <= $2 FOR UPDATE SKIP LOCKED", [id, now.toISOString()]);
    if (!a) return 0;
    const clubs = await lockClubs(db, [a.seller_club_id, a.top_club_id]);
    const seller = clubs.get(a.seller_club_id) ?? null, buyer = clubs.get(a.top_club_id);
    const [player] = await rows(db, `SELECT ${PLAYER}, p.club_id FROM players p WHERE p.id=$1 FOR UPDATE`, [a.player_id]);
    if (!buyer && !seller) return db.query('DELETE FROM players WHERE id=$1', [a.player_id]).then(() => 1); // nobody wanted the special player: he goes, and the auction with him
    if (!buyer) {
      await post(db, seller.user_id, 'AUCTION_UNSOLD', `auction:${a.id}`, { player: player.name }, now);
      return close(db, a, 'UNSOLD', now).then(() => 1);
    }
    const cr = Number(a.top_cr);
    if (player.club_id !== (seller?.id ?? null)) { // he has left in another way, so nobody pays
      await money(db, buyer, cr, 'AUCTION_BID');
      return close(db, a, 'CANCELLED', now).then(() => 1);
    }
    const [bought] = await rows(db, "SELECT fee_cr FROM transfers WHERE player_id=$1 AND to_club_id=$2 AND kind<>'LOAN' ORDER BY at_utc DESC, id DESC LIMIT 1", [player.id, seller?.id ?? null]);
    if (seller?.user_id) await creditClub(db, seller.user_id, cr, 'PLAYER_SALE');
    else if (seller) { await money(db, seller, cr); await botLedger(db, seller.id, cr, 'BOT_TRANSFER_IN'); }
    await moveTo(db, player.id, seller?.id ?? null, buyer.id);
    await db.query('DELETE FROM recruitment_market WHERE player_id=$1', [player.id]);
    if (seller && !seller.user_id) await insertBotReplacement(db, seller.id, player.position);
    if (buyer.user_id) {
      await db.query('UPDATE players SET wage_cr=$2, contract_months=12 WHERE id=$1', [player.id, a.wage_cr]);
      await db.query("INSERT INTO recruitment_history(user_id, player_id, player_name, event_type, fee_cr, wage_cr) VALUES ($1,$2,$3,'TRANSFER',$4,$5)",
        [buyer.user_id, player.id, player.name, cr, a.wage_cr]);
    } else { await botLedger(db, buyer.id, -cr, 'BOT_TRANSFER_OUT'); await dropWeakest(db, buyer.id, player); }
    await record(db, { player, from: seller?.id ?? null, to: buyer.id, feeCr: cr, kind: 'TRANSFER', costCr: bought ? Number(bought.fee_cr) : null, now });
    await post(db, seller?.user_id, 'AUCTION_SOLD', `auction:${a.id}`, { player: player.name, club: buyer.name, cr }, now);
    await post(db, buyer.user_id, 'AUCTION_WON', `auction:${a.id}`, { player: player.name, club: seller?.name ?? null, cr }, now);
    return close(db, a, 'SOLD', now).then(() => 1);
  });
}

async function settleDue(pool, now) {
  let done = 0;
  for (const { id } of await rows(pool, "SELECT id FROM auctions WHERE status='OPEN' AND ends_at_utc <= $1 ORDER BY ends_at_utc, id", [now.toISOString()])) done += await finish(pool, id, now);
  return done;
}

// --- bots --------------------------------------------------------------------
// The clubs that would gain from him, each with the most it would pay. The answer stays the same for the whole auction.
async function botsFor(db, a, player, continent) {
  const buyers = await rows(db,
    `SELECT c.id, c.club_balance_cash AS cash FROM clubs c
      WHERE c.user_id IS NULL AND c.nation IS NULL AND ($1::text IS NULL OR c.continent=$1) AND ($2::uuid IS NULL OR c.id<>$2)
        AND EXISTS (SELECT 1 FROM players q WHERE q.club_id=c.id AND q.position=$3 AND q.ovr < $4 AND ${NOT_LOANED('q')})
      ORDER BY md5(c.id::text || $5) LIMIT $6`, [continent, a.seller_club_id, player.position, player.ovr, `auction${a.id}`, RULES.bots]);
  const worth = fairFee(player) * (1 + Math.max(0, player.potential - player.ovr) * config.sales.potentialPct / 100);
  const [low, high] = RULES.botShare;
  return buyers.map((b) => ({ id: b.id, max: Math.min(Number(b.cash), worth * (low + (high - low) * chance('worth', a.id, b.id))) }));
}

// Called every few seconds. Bots bid now and then, and more often in the last minute.
async function botBids(pool, now, roll = Math.random) {
  let made = 0;
  for (const a of await rows(pool, "SELECT x.*, c.continent FROM auctions x LEFT JOIN clubs c ON c.id=x.seller_club_id WHERE x.status='OPEN' AND x.ends_at_utc > $1 ORDER BY x.id", [now.toISOString()])) {
    const often = a.ends_at_utc - now <= LAST ? RULES.botLastChance : Math.min(RULES.botLastChance, RULES.botEarlyBids * RULES.tickSeconds * 1000 / (a.ends_at_utc - a.opened_at_utc));
    if (roll() >= often) continue;
    const [player] = await rows(pool, `SELECT ${PLAYER} FROM players p WHERE p.id=$1`, [a.player_id]);
    const next = nextBid(a), able = (await botsFor(pool, a, player, a.continent)).filter((b) => b.id !== a.top_club_id && b.max >= next);
    if (!able.length) continue;
    const bot = able[Math.floor(roll() * able.length)];
    // Far below what he is worth a bot jumps ahead; close to it, every step is small
    const amount = next + Math.floor(roll() * 0.35 * (bot.max - next) / RULES.minStepCr) * RULES.minStepCr;
    made += await transaction(pool, async (db) => {
      const fresh = await lockAuction(db, a.id);
      if (nextBid(fresh) !== next) return 0; // somebody was faster
      await place(db, fresh, bot.id, amount, now);
      return 1;
    }).catch((e) => { if (!(e instanceof HttpError)) throw e; return 0; });
  }
  return made;
}

// A few players of bot clubs are always up for auction, so there is something to bid on
async function botAuctions(pool, now) {
  const [{ n }] = await rows(pool, "SELECT count(*)::int AS n FROM auctions a JOIN clubs c ON c.id=a.seller_club_id WHERE a.status='OPEN' AND c.user_id IS NULL");
  if (n >= RULES.botOpen) return 0;
  return transaction(pool, async (db) => {
    const [found] = await rows(db,
      `SELECT ${PLAYER}, p.club_id FROM players p JOIN clubs c ON c.id=p.club_id
        WHERE c.user_id IS NULL AND c.nation IS NULL AND ${NOT_LIVE} AND ${NOT_LOANED('p')} AND ${NOT_AUCTIONED('p')}
          AND NOT EXISTS (SELECT 1 FROM recruitment_market m WHERE m.player_id=p.id)
          AND EXISTS (SELECT 1 FROM clubs h WHERE h.user_id IS NOT NULL AND h.continent=c.continent)
        ORDER BY random() LIMIT 1 FOR UPDATE OF p SKIP LOCKED`);
    if (!found) return 0;
    const startCr = Math.max(RULES.minStepCr, Math.round(fairFee(found) * RULES.botStartShare / RULES.minStepCr) * RULES.minStepCr);
    await insert(db, { player: found, clubId: found.club_id, startCr, minutes: RULES.botMinutes[Math.floor(Math.random() * RULES.botMinutes.length)], now });
    return 1;
  });
}

// --- special players -----------------------------------------------------------
const SLOT = RULES.special.everyHours * 3600000;
const slotOf = (now) => Math.floor(now.getTime() / SLOT) * SLOT;

// Every four hours a few players nobody else has are sold for one hour
function specialAuctions(pool, now) {
  return transaction(pool, async (db) => {
    if (!(await rows(db, 'SELECT 1 FROM clubs WHERE user_id IS NOT NULL LIMIT 1')).length) return 0;
    if (!(await rows(db, 'INSERT INTO auction_drops(slot_utc) VALUES ($1) ON CONFLICT DO NOTHING RETURNING slot_utc', [new Date(slotOf(now)).toISOString()])).length) return 0;
    const { players: [least, most], minutes, startShare } = RULES.special, places = Object.keys(config.newClub.composition), n = crypto.randomInt(least, most + 1);
    for (let i = 0; i < n; i++) {
      const kind = i % 2 ? 'STAR' : 'WONDERKID', [position] = places.splice(crypto.randomInt(places.length), 1);
      const id = await insertPlayer(db, generateSpecial(kind, position));
      const [player] = await rows(db, `SELECT ${PLAYER} FROM players p WHERE p.id=$1`, [id]);
      const startCr = Math.max(RULES.minStepCr, Math.round(fairFee(player) * startShare / RULES.minStepCr) * RULES.minStepCr);
      await insert(db, { player, clubId: null, startCr, minutes, now, special: kind });
    }
    return n;
  });
}

// --- what a manager sees -------------------------------------------------------
async function list(pool, userId, now) {
  await settleDue(pool, now);
  const me = await clubForUser(pool, userId);
  const found = await rows(pool,
    `SELECT ${PLAYER.replace('p.id,', '')}, a.*, a.wage_cr AS lot_wage_cr, s.name AS seller, t.name AS top_club,
            EXISTS (SELECT 1 FROM auction_bids x WHERE x.auction_id=a.id AND x.club_id=$1) AS joined,
            (SELECT json_agg(json_build_object('club', b.club_name, 'cr', b.amount_cr, 'yours', b.club_id=$1) ORDER BY b.id DESC)
               FROM (SELECT * FROM auction_bids WHERE auction_id=a.id ORDER BY id DESC LIMIT 5) b) AS latest
       FROM auctions a JOIN players p ON p.id=a.player_id LEFT JOIN clubs s ON s.id=a.seller_club_id LEFT JOIN clubs t ON t.id=a.top_club_id
      WHERE a.status='OPEN' OR (a.status IN ('SOLD','UNSOLD') AND a.closed_at_utc > $2)
      ORDER BY (a.status='OPEN') DESC, a.ends_at_utc, a.id LIMIT $3`,
    [me.id, new Date(now.getTime() - RULES.showClosedMinutes * 60000).toISOString(), RULES.shown]);
  const budget = await budgetStatus(pool, userId, me);
  return {
    availableCr: budget.availableBalanceCr, availableWageCr: budget.availableWageCr, lastSeconds: RULES.lastSeconds, nextSpecialUtc: new Date(slotOf(now) + SLOT).toISOString(),
    auctions: found.map((a) => ({
      id: String(a.id), status: a.status, seller: a.seller, yours: a.seller_club_id === me.id, leading: a.top_club_id === me.id,
      joined: a.joined, special: a.special,
      player: { id: a.player_id, name: a.name, position: a.position, ovr: Number(a.ovr), potential: Number(a.potential), age: Number(a.age), countryCode: a.country_code.trim() },
      wageCr: Number(a.lot_wage_cr), fairCr: fairFee(a), startCr: Number(a.start_cr), topCr: a.top_cr === null ? null : Number(a.top_cr), topClub: a.top_club, bids: a.bids,
      nextCr: nextBid(a), stepCr: step(Number(a.top_cr ?? a.start_cr)), leftMs: Math.max(0, a.ends_at_utc - now), latest: (a.latest ?? []).map((b) => ({ ...b, cr: Number(b.cr) })),
    })),
  };
}

module.exports = { specialAuctions, auctionTerms, open, bid, cancel, settleDue, botBids, botAuctions, list, nextBid, step };
