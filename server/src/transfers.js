'use strict';
// Selling players, the list of every move, and the bots' own trades.
const crypto = require('node:crypto');
const { config } = require('../../shared/rules');
const { fairValue } = require('../../shared/market');
const { transaction, HttpError } = require('./db');
const { creditClub, noWaiting } = require('./progression');

const RULES = config.sales;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = 86400000;
const rows = async (db, sql, params) => (await db.query(sql, params)).rows;
// The same question gives the same answer all day, so asking again cannot shake out a better price
const chance = (...parts) => crypto.createHash('sha256').update(parts.join('|')).digest().readUInt32BE(0) / 2 ** 32;
const fairFee = (player) => fairValue({ ovr: player.ovr, feeCr: 0 }, true).fairCr;

async function record(db, { player, from = null, to, feeCr, kind, costCr = null, jackpot = false, key = null, now }) {
  const names = new Map((await rows(db, 'SELECT id, name FROM clubs WHERE id = ANY($1::uuid[])', [[from, to].filter(Boolean)])).map((c) => [c.id, c.name]));
  await db.query(
    `INSERT INTO transfers(player_id, player_name, position, kind, from_club_id, from_name, to_club_id, to_name, fee_cr, cost_cr, jackpot, deal_key, at_utc)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
    [player.id, player.name, player.position, kind, from, names.get(from) ?? null, to, names.get(to), feeCr, costCr, jackpot, key, now.toISOString()]);
}

async function moveTo(db, playerId, fromClub, toClub) {
  await db.query('DELETE FROM club_lineup_slots WHERE club_id=$1 AND player_id=$2', [fromClub, playerId]);
  await db.query('DELETE FROM club_player_partnerships WHERE club_id=$1 AND (player_a_id=$2 OR player_b_id=$2)', [fromClub, playerId]);
  await db.query('UPDATE players SET club_id=$2, clause_type=NULL, clause_cr=0 WHERE id=$1', [playerId, toClub]);
}

const NOT_LIVE = `NOT EXISTS (SELECT 1 FROM fixtures f WHERE f.status='LIVE' AND (f.home_club_id=c.id OR f.away_club_id=c.id))`;
const NOT_LOANED = (p) => `NOT EXISTS (SELECT 1 FROM player_loans l WHERE l.player_id=${p}.id AND l.ended_at_utc IS NULL)`;

const NOT_AUCTIONED = (p) => `NOT EXISTS (SELECT 1 FROM auctions au WHERE au.player_id=${p}.id AND au.status='OPEN')`;

// Whether he may be sold at all, and what the club once paid for him
async function saleTerms(db, clubId, player, now) {
  if ((await rows(db, 'SELECT 1 FROM player_loans WHERE player_id=$1 AND ended_at_utc IS NULL', [player.id])).length) throw new HttpError(409, 'PLAYER_ON_LOAN');
  if ((await rows(db, 'SELECT 1 FROM squad_task_players tp JOIN squad_tasks t ON t.id=tp.task_id WHERE tp.player_id=$1 AND t.completed_at_utc IS NULL', [player.id])).length) {
    throw new HttpError(409, 'PLAYER_TASK_IN_PROGRESS');
  }
  if ((await rows(db, "SELECT 1 FROM auctions WHERE player_id=$1 AND status='OPEN'", [player.id])).length) throw new HttpError(409, 'PLAYER_IN_AUCTION');
  // Test accounts may sell as often as they like
  const [{ user_id: userId }] = await rows(db, 'SELECT user_id FROM clubs WHERE id=$1', [clubId]);
  const free = !!userId && await noWaiting(db, userId);
  const [bought] = await rows(db,
    `SELECT fee_cr, at_utc FROM transfers WHERE player_id=$1 AND to_club_id=$2 AND kind<>'LOAN' ORDER BY at_utc DESC, id DESC LIMIT 1`, [player.id, clubId]);
  if (!free && bought && now - bought.at_utc < RULES.minDays * DAY) throw new HttpError(409, 'JUST_SIGNED');
  const [size] = await rows(db, `SELECT count(*)::int AS players, count(*) FILTER (WHERE is_goalkeeper)::int AS keepers FROM players p WHERE club_id=$1 AND ${NOT_AUCTIONED('p')}`, [clubId]);
  if (size.players <= config.squad.minPlayers) throw new HttpError(409, 'SQUAD_MINIMUM_PLAYERS');
  if (player.position === 'GK' && size.keepers <= config.squad.minGoalkeepers) throw new HttpError(409, 'SQUAD_MINIMUM_GOALKEEPERS');
  const [season] = await rows(db, 'SELECT starts_utc FROM seasons WHERE starts_utc <= $1 ORDER BY starts_utc DESC LIMIT 1', [now.toISOString()]);
  const [{ n }] = await rows(db, `SELECT (SELECT count(*) FROM transfers WHERE from_club_id=$1 AND kind='TRANSFER' AND at_utc >= $2)::int
    + (SELECT count(*) FROM auctions WHERE seller_club_id=$1 AND status='OPEN')::int AS n`,
    [clubId, (season?.starts_utc ?? new Date(now - 28 * DAY)).toISOString()]);
  if (!free && n >= RULES.maxPerSeason) throw new HttpError(409, 'SALES_LIMIT');
  return { costCr: bought ? Number(bought.fee_cr) : null, salesLeft: Math.max(1, RULES.maxPerSeason - n) };
}

// Bots nearby that he would improve, each with a price for today
async function offersFor(db, club, player, now) {
  const day = now.toISOString().slice(0, 10);
  const buyers = await rows(db,
    `SELECT c.id, c.name, c.club_balance_cash AS cash FROM clubs c
      WHERE c.user_id IS NULL AND c.continent=$1 AND ${NOT_LIVE}
        AND EXISTS (SELECT 1 FROM players q WHERE q.club_id=c.id AND q.position=$2 AND q.ovr < $3 AND ${NOT_LOANED('q')})
      ORDER BY md5(c.id::text || $4) LIMIT $5`, [club.continent, player.position, player.ovr, `${player.id}${day}`, RULES.offers]);
  const fair = fairFee(player) * (1 + Math.max(0, player.potential - player.ovr) * RULES.potentialPct / 100);
  const lucky = chance('jackpot', player.id, day) < RULES.jackpotChance;
  return buyers.map((b, i) => {
    const jackpot = lucky && i === 0;
    const [low, high] = jackpot ? RULES.jackpotShare : RULES.share;
    return { clubId: b.id, club: b.name, feeCr: Math.round(fair * (low + (high - low) * chance('fee', player.id, b.id, day)) / 100) * 100, jackpot, cash: Number(b.cash) };
  }).filter((o) => o.feeCr <= o.cash).map(({ cash, ...o }) => o).sort((a, b) => b.feeCr - a.feeCr);
}

async function mine(db, userId, playerId, lock = '') {
  if (!UUID.test(playerId ?? '')) throw new HttpError(400, 'BAD_SQUAD_PLAYER');
  const [club] = await rows(db, `SELECT id, name, continent FROM clubs WHERE user_id=$1 ${lock}`, [userId]);
  if (!club) throw new HttpError(404, 'CLUB_NOT_FOUND');
  const [player] = await rows(db, `SELECT id, name, position, ovr, potential FROM players WHERE id=$1 AND club_id=$2 ${lock}`, [playerId, club.id]);
  if (!player) throw new HttpError(404, 'SQUAD_PLAYER_NOT_FOUND');
  return { club, player };
}

async function saleOffers(db, userId, playerId, now) {
  const { club, player } = await mine(db, userId, playerId);
  const terms = await saleTerms(db, club.id, player, now);
  return { ...terms, offers: await offersFor(db, club, player, now) };
}

// Money, player and paperwork change hands. Call with both clubs locked.
async function complete(db, { userId, club, player, offer, costCr, now }) {
  const [paid] = await rows(db, 'UPDATE clubs SET club_balance_cash=club_balance_cash-$2 WHERE id=$1 RETURNING club_balance_cash', [offer.clubId, offer.feeCr]);
  await db.query("INSERT INTO cr_ledger(club_id, amount, balance_after, reason) VALUES ($1,$2,$3,'BOT_TRANSFER_OUT')", [offer.clubId, -offer.feeCr, paid.club_balance_cash]);
  await creditClub(db, userId, offer.feeCr, 'PLAYER_SALE');
  await moveTo(db, player.id, club.id, offer.clubId);
  await db.query('DELETE FROM recruitment_market WHERE player_id=$1', [player.id]);
  await dropWeakest(db, offer.clubId, player);
  await record(db, { player, from: club.id, to: offer.clubId, feeCr: offer.feeCr, kind: 'TRANSFER', costCr, jackpot: offer.jackpot, now });
}

// A bot that buys lets its weakest man in that position go, so bot squads keep their size
async function dropWeakest(db, clubId, player) {
  const [spare] = await rows(db,
    `SELECT q.id FROM players q WHERE q.club_id=$1 AND q.position=$2 AND q.id<>$3 AND ${NOT_LOANED('q')} AND ${NOT_AUCTIONED('q')} ORDER BY q.ovr, q.id LIMIT 1`, [clubId, player.position, player.id]);
  if (spare) {
    await moveTo(db, spare.id, clubId, null);
    await db.query(`INSERT INTO recruitment_market(player_id, listing_type, asking_fee_cr) VALUES ($1,'FREE_AGENT',0)
      ON CONFLICT (player_id) DO UPDATE SET listing_type='FREE_AGENT', asking_fee_cr=0`, [spare.id]);
  }
}

// A sale agreed in a talk: the buyer must still be there, with the money
async function sellTo(db, { userId, club, player, offer, now }) {
  const [buyer] = await rows(db, 'SELECT user_id, club_balance_cash AS cash FROM clubs WHERE id=$1 FOR UPDATE', [offer.clubId]);
  if (!buyer || buyer.user_id || Number(buyer.cash) < offer.feeCr) throw new HttpError(409, 'OFFER_GONE');
  const { costCr } = await saleTerms(db, club.id, player, now);
  await complete(db, { userId, club, player, offer, costCr, now });
}

function sell(pool, userId, playerId, body, now) {
  return transaction(pool, async (db) => {
    if (!UUID.test(body?.clubId ?? '')) throw new HttpError(400, 'BAD_OFFER');
    const seen = await mine(db, userId, playerId);
    await db.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [userId]);
    await db.query('SELECT id FROM clubs WHERE id IN ($1,$2) ORDER BY id FOR UPDATE', [seen.club.id, body.clubId]);
    const { club, player } = await mine(db, userId, playerId, 'FOR UPDATE');
    const { costCr } = await saleTerms(db, club.id, player, now);
    const offer = (await offersFor(db, club, player, now)).find((o) => o.clubId === body.clubId);
    if (!offer) throw new HttpError(409, 'OFFER_GONE');
    await complete(db, { userId, club, player, offer, costCr, now });
    return { status: 200, body: { playerId: player.id, club: offer.club, feeCr: offer.feeCr, jackpot: offer.jackpot } };
  });
}

// One real trade a day between two bots on each continent: a better player for a fee, a weaker one back
async function botTrades(pool, now) {
  const day = now.toISOString().slice(0, 10);
  let made = 0;
  for (const { id: continent } of config.continents) {
    const key = `bots:${day}:${continent}`;
    if ((await rows(pool, 'SELECT 1 FROM transfers WHERE deal_key=$1', [key])).length) continue;
    made += await transaction(pool, async (db) => {
      const pick = async (extra, params) => (await rows(db,
        `SELECT p.id, p.name, p.position, p.ovr, p.club_id FROM players p JOIN clubs c ON c.id=p.club_id
          WHERE c.user_id IS NULL AND c.continent=$1 AND ${NOT_LIVE} AND ${NOT_LOANED('p')} AND ${NOT_AUCTIONED('p')} ${extra}
          ORDER BY md5(p.id::text || $2) LIMIT 1`, [continent, key, ...params]))[0];
      const star = await pick(`AND EXISTS (SELECT 1 FROM players w JOIN clubs x ON x.id=w.club_id
        WHERE x.user_id IS NULL AND x.continent=c.continent AND x.id<>c.id AND w.position=p.position AND w.ovr < p.ovr)`, []);
      const back = star && await pick('AND p.position=$3 AND p.ovr < $4 AND p.club_id<>$5 AND c.club_balance_cash >= $6',
        [star.position, star.ovr, star.club_id, Math.round(fairFee(star) * 1.3)]);
      if (!back) return 0;
      const feeCr = Math.round(fairFee(star) * (0.9 + 0.4 * chance(key)) / 100) * 100;
      const locked = await rows(db, 'SELECT id FROM clubs WHERE id IN ($1,$2) AND user_id IS NULL ORDER BY id FOR UPDATE', [star.club_id, back.club_id]);
      const still = await rows(db, 'SELECT id FROM players WHERE (id=$1 AND club_id=$2) OR (id=$3 AND club_id=$4) ORDER BY id FOR UPDATE', [star.id, star.club_id, back.id, back.club_id]);
      if (locked.length < 2 || still.length < 2) return 0; // someone was faster; the next minute tries again
      for (const [clubId, amount, reason] of [[back.club_id, -feeCr, 'BOT_TRANSFER_OUT'], [star.club_id, feeCr, 'BOT_TRANSFER_IN']]) {
        const [c] = await rows(db, 'UPDATE clubs SET club_balance_cash=club_balance_cash+$2 WHERE id=$1 RETURNING club_balance_cash', [clubId, amount]);
        await db.query('INSERT INTO cr_ledger(club_id, amount, balance_after, reason) VALUES ($1,$2,$3,$4)', [clubId, amount, c.club_balance_cash, reason]);
      }
      await moveTo(db, star.id, star.club_id, back.club_id);
      await moveTo(db, back.id, back.club_id, star.club_id);
      await record(db, { player: star, from: star.club_id, to: back.club_id, feeCr, kind: 'TRANSFER', key, now });
      await record(db, { player: back, from: back.club_id, to: star.club_id, feeCr: 0, kind: 'FREE', now });
      return 1;
    });
  }
  return made;
}

const seasonOfTime = `(SELECT s.year || ' · S' || s.number FROM seasons s WHERE s.starts_utc <= t.at_utc ORDER BY s.starts_utc DESC LIMIT 1)`;
async function news(db, userId) {
  const list = await rows(db,
    `SELECT t.id, t.player_id, t.player_name, t.position, t.kind, t.from_name, t.to_name, t.fee_cr, t.jackpot, t.at_utc, ${seasonOfTime} AS season,
            COALESCE(t.from_club_id=me.id OR t.to_club_id=me.id, FALSE) AS yours,
            COALESCE(tc.continent, fc.continent) AS continent
       FROM transfers t CROSS JOIN (SELECT id FROM clubs WHERE user_id=$1) me
       LEFT JOIN clubs tc ON tc.id=t.to_club_id LEFT JOIN clubs fc ON fc.id=t.from_club_id
      ORDER BY t.at_utc DESC, t.id DESC LIMIT $2`, [userId, RULES.newsShown]);
  return { transfers: list.map((t) => ({
    id: String(t.id), playerId: t.player_id, player: t.player_name, position: t.position, kind: t.kind, from: t.from_name, to: t.to_name,
    feeCr: Number(t.fee_cr), jackpot: t.jackpot, atUtc: t.at_utc.toISOString(), season: t.season, yours: t.yours, continent: t.continent,
  })) };
}

module.exports = { NOT_AUCTIONED, NOT_LIVE, NOT_LOANED, dropWeakest, moveTo, chance, fairFee, saleTerms, sellTo, record, saleOffers, sell, botTrades, news };
