'use strict';
const { transaction, HttpError } = require('./db');
const { config } = require('../../shared/rules');
const { NOT_AUCTIONED, record } = require('./transfers');
const { noWaiting, squadCapacity } = require('./progression');
const { talentTotals } = require('./talents');
const { RULES: MARKET, bestByPosition, deal, fairValue, squadRole } = require('../../shared/market');
const { generatePlayerData, generateSquad } = require('../../shared/starter');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const { years: CONTRACT_YEARS } = config.contracts;
const { CLAUSES, clausesFor, wageWithClause, clauseCr } = require('../../shared/contracts');
const asNumber = (value) => Number(value ?? 0);
const badRequest = () => new HttpError(400, 'BAD_RECRUITMENT_REQUEST');

function minimumWageDemand(ovr, currentWage = 0, priceFactor = 1) {
  return Math.max(100, Math.round(Number(ovr) * 10 * Number(priceFactor)), asNumber(currentWage));
}

async function insertGeneratedPlayer(db, { clubId = null, name, position, ovr, age = 22, countryCode = 'GB', wageCr = 100 }, rng) {
  const { attributes, hidden, potential } = generatePlayerData(position, ovr, rng);
  const player = (await db.query(
    `INSERT INTO players(club_id, name, position, is_goalkeeper, ovr, potential, attributes, age, country_code, wage_cr)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
    [clubId, name, position, position === 'GK', ovr, potential, JSON.stringify(attributes), age, countryCode, wageCr])).rows[0];
  await db.query(
    `INSERT INTO player_hidden(player_id, consistency, important_matches, injury_proneness, dirtiness, versatility)
     VALUES ($1,$2,$3,$4,$5,$6)`,
    [player.id, hidden.consistency, hidden.important_matches, hidden.injury_proneness, hidden.dirtiness, hidden.versatility]);
  return player.id;
}

async function insertBotReplacement(db, clubId, position) {
  const replacement = generateSquad().find((player) => player.position === position);
  const playerId = (await db.query(
    `INSERT INTO players(club_id, name, position, is_goalkeeper, ovr, potential, attributes, avatar,
                         preferred_foot, traits, preferred_foot_rating)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
    [clubId, replacement.name, replacement.position, replacement.isGoalkeeper, replacement.ovr, replacement.potential,
      JSON.stringify(replacement.attributes), JSON.stringify(replacement.avatar), replacement.preferredFoot,
      JSON.stringify(replacement.traits), replacement.preferredFootRating])).rows[0].id;
  await db.query(
    `INSERT INTO player_hidden(player_id, consistency, important_matches, injury_proneness, dirtiness, versatility)
     VALUES ($1,$2,$3,$4,$5,$6)`,
    [playerId, replacement.hidden.consistency, replacement.hidden.important_matches,
      replacement.hidden.injury_proneness, replacement.hidden.dirtiness, replacement.hidden.versatility]);
  return playerId;
}

async function createFreeAgent(pool, details, rng) {
  return transaction(pool, async (db) => {
    const playerId = await insertGeneratedPlayer(db, details, rng);
    await db.query(
      `INSERT INTO recruitment_market(player_id, listing_type, asking_fee_cr) VALUES ($1,'FREE_AGENT',0)`,
      [playerId]);
    return playerId;
  });
}

async function clubForUser(db, userId, lock = false) {
  const row = (await db.query(
    `SELECT id, club_balance_cash, wage_budget_cr FROM clubs WHERE user_id=$1${lock ? ' FOR UPDATE' : ''}`,
    [userId])).rows[0];
  if (!row) throw new HttpError(404, 'CLUB_NOT_FOUND');
  return row;
}

// Everyone in the squad and the players he is about to win at auction
const squadSize = async (db, clubId) => Number((await db.query(
  `SELECT (SELECT count(*) FROM players WHERE club_id=$1) + (SELECT count(*) FROM auctions WHERE top_club_id=$1 AND status='OPEN') AS n`, [clubId])).rows[0].n);

async function budgetStatus(db, userId, club, extra = { fee: 0, wage: 0 }) {
  const [wages, committed] = await Promise.all([
    db.query(
      `SELECT COALESCE(sum(wage_cr),0) AS total FROM players WHERE club_id=$1`,
      [club.id]),
    db.query(
      `SELECT COALESCE((SELECT sum(fee_cr) FROM recruitment_offers WHERE user_id=$1 AND status='PENDING'),0)
            + COALESCE((SELECT sum(fee_cr) FROM provisional_agreements WHERE user_id=$1 AND status='PENDING'),0) AS fees,
            COALESCE((SELECT sum(wage_cr) FROM recruitment_offers WHERE user_id=$1 AND status='PENDING'),0)
            + COALESCE((SELECT sum(wage_cr) FROM provisional_agreements WHERE user_id=$1 AND status='PENDING'),0)
            + COALESCE((SELECT sum(wage_cr) FROM auctions WHERE top_club_id=$2 AND status='OPEN'),0) AS wages`,
      [userId, club.id]),
  ]);
  const totalWageCr = asNumber(wages.rows[0].total);
  const availableBalanceCr = asNumber(club.club_balance_cash) - asNumber(committed.rows[0].fees);
  const availableWageCr = asNumber(club.wage_budget_cr) - totalWageCr - asNumber(committed.rows[0].wages);
  return {
    overallBalanceCr: asNumber(club.club_balance_cash),
    totalWageCr,
    wageBudgetCr: asNumber(club.wage_budget_cr),
    availableBalanceCr: Math.max(0, availableBalanceCr),
    availableWageCr: Math.max(0, availableWageCr),
    canCover: availableBalanceCr >= extra.fee && availableWageCr >= extra.wage,
  };
}

function estimate(value, percent) {
  if (percent >= 100) return { min: Number(value), max: Number(value) };
  const uncertainty = Math.max(1, Math.ceil((100 - percent) / 10));
  return {
    min: Math.max(1, Number(value) - uncertainty),
    max: Math.min(100, Number(value) + uncertainty),
  };
}

function reportView(row) {
  const percent = Number(row.scouted_percent);
  return {
    id: row.id,
    name: row.name,
    age: Number(row.age),
    countryCode: row.country_code.trim(),
    position: row.position,
    ovr: percent >= 100 ? Number(row.ovr) : null,
    morale: Number(row.morale),
    energy: Number(row.energy),
    potential: estimate(row.potential, percent),
    ability: estimate(row.ovr, percent),
    attributes: Object.fromEntries(Object.entries(row.attributes ?? {}).map(([key, value]) => [key, estimate(value, percent)])),
    scoutedPercent: percent,
    status: row.status,
  };
}

async function completeDueReports(db, userId, now) {
  const { rows } = await db.query(
    `SELECT player_id FROM scouting_reports
      WHERE user_id=$1 AND status='SCOUTING' AND finishes_at_utc <= $2
      ORDER BY finishes_at_utc, player_id FOR UPDATE`,
    [userId, now]);
  for (const { player_id: playerId } of rows) {
    await db.query(
      `UPDATE scouting_reports SET status='SCOUTED', completed_at_utc=$3, updated_at_utc=$3
        WHERE user_id=$1 AND player_id=$2 AND status='SCOUTING'`,
      [userId, playerId, now]);
  }
}

async function completeScouting(pool, userId, now = new Date()) {
  return transaction(pool, async (db) => completeDueReports(db, userId, now));
}

// Agents offer the same few players to every club each day; the first to sign one gets him.
async function agentDeals(db, now) {
  const { rows } = await db.query(
    `SELECT m.player_id AS id FROM recruitment_market m
       JOIN players p ON p.id=m.player_id JOIN clubs c ON c.id=p.club_id
      WHERE m.listing_type='TRANSFER_LIST' AND c.user_id IS NULL
      ORDER BY md5(p.id::text || $1), p.id LIMIT $2`, [new Date(now).toISOString().slice(0, 10), MARKET.agentDeals]);
  return new Set(rows.map((row) => row.id));
}

const PLAYER_SELECT = `p.id, p.name, p.position, p.age, p.country_code, p.ovr, p.potential,
  p.morale, p.energy, p.wage_cr, p.attributes`;

async function getRecruitment(pool, userId) {
  const club = await clubForUser(pool, userId);
  const [budget, staff, offers, agreements, history, counts] = await Promise.all([
    budgetStatus(pool, userId, club),
    pool.query(`SELECT id, name, role, tier FROM staff WHERE club_id=$1 AND role='SCOUT' ORDER BY name`, [club.id]),
    pool.query(
      `SELECT o.id, o.player_id AS "playerId", p.name, o.offer_type AS type, o.fee_cr AS "feeCr",
              o.wage_cr AS "wageCr", o.status, o.created_at_utc AS "createdAt"
         FROM recruitment_offers o JOIN players p ON p.id=o.player_id
        WHERE o.user_id=$1 AND o.status='PENDING' ORDER BY o.created_at_utc DESC`, [userId]),
    pool.query(
      `SELECT a.id, a.player_id AS "playerId", p.name, a.fee_cr AS "feeCr", a.wage_cr AS "wageCr",
              a.created_at_utc AS "createdAt"
         FROM provisional_agreements a JOIN players p ON p.id=a.player_id
        WHERE a.user_id=$1 AND a.status='PENDING' ORDER BY a.created_at_utc DESC`, [userId]),
    pool.query(
      `SELECT player_name AS "playerName", event_type AS type, fee_cr AS "feeCr", wage_cr AS "wageCr",
              completed_at_utc AS "completedAt"
         FROM recruitment_history WHERE user_id=$1 ORDER BY completed_at_utc DESC LIMIT 50`, [userId]),
    pool.query(
      `SELECT count(*) FILTER (WHERE offer_type='TRANSFER') AS transfers,
              count(*) FILTER (WHERE offer_type='LOAN') AS loans
         FROM recruitment_offers WHERE user_id=$1 AND status='PENDING'`, [userId]),
  ]);
  return {
    budget,
    staff: staff.rows,
    negotiations: offers.rows,
    provisionalAgreements: agreements.rows,
    history: history.rows,
    offers: {
      transfer: { received: 0, sent: asNumber(counts.rows[0].transfers) },
      loan: { received: 0, sent: asNumber(counts.rows[0].loans) },
    },
  };
}

async function getPlayerList(pool, userId, listingType, now = new Date(), position = null) {
  if (!['ALL', 'FREE_AGENT', 'TRANSFER_LIST'].includes(listingType)
    || (position !== null && !MARKET.positions.includes(position))) throw badRequest();
  await completeScouting(pool, userId, now);
  const club = await clubForUser(pool, userId);
  const talents = await talentTotals(pool, club.id);
  const agents = await agentDeals(pool, now);
  const best = bestByPosition((await pool.query('SELECT position, ovr FROM players WHERE club_id=$1', [club.id])).rows);
  const { rows } = await pool.query(
    `SELECT ${PLAYER_SELECT}, p.price_factor, m.listing_type AS "listingType", m.asking_fee_cr AS "askingFeeCr", m.academy_club_id IS NOT NULL AS academy,
            COALESCE(r.status, 'NOT_SCOUTED') AS "scoutStatus", r.scouted_percent AS "scoutedPercent",
            r.finishes_at_utc AS "scoutingFinishesAt", r.completed_at_utc AS "scoutedCompletedAt"
       FROM recruitment_market m
       JOIN players p ON p.id=m.player_id
       LEFT JOIN scouting_reports r ON r.user_id=$1 AND r.player_id=p.id
      WHERE ($2='ALL' OR m.listing_type=$2) AND (r.status IS NULL OR r.status <> 'REJECTED')
        AND (m.academy_club_id IS NULL OR m.academy_club_id=$3)
        AND ((m.listing_type='FREE_AGENT' AND p.club_id IS NULL)
          OR (m.listing_type='TRANSFER_LIST' AND p.club_id IS NOT NULL AND p.club_id <> $3))
        AND ($4::text IS NULL OR p.position=$4)
      ORDER BY p.name`,
    [userId, listingType, club.id, position]);
  return { players: rows.map((player) => {
    const { price_factor: priceFactor, ...visiblePlayer } = player;
    const fullyScouted = ['SCOUTED', 'SHORTLISTED', 'REJECTED'].includes(player.scoutStatus)
      && Number(player.scoutedPercent) === 100 && player.scoutedCompletedAt !== null;
    const transfer = player.listingType === 'TRANSFER_LIST';
    const price = deal({ wageCr: minimumWageDemand(player.ovr, player.wage_cr, priceFactor), feeCr: asNumber(player.askingFeeCr) },
      talents, agents.has(player.id));
    return {
      ...visiblePlayer,
      age: Number(player.age),
      countryCode: player.country_code.trim(),
      ovr: fullyScouted ? Number(player.ovr) : null,
      potential: fullyScouted ? Number(player.potential) : null,
      attributes: fullyScouted ? player.attributes : null,
      scoutedPercent: player.scoutStatus === 'SCOUTING' ? null : player.scoutedPercent,
      morale: Number(player.morale),
      energy: Number(player.energy),
      wageCr: price.minimumWageCr,
      ...price,
      agentDeal: agents.has(player.id),
      squadRole: squadRole(player, best),
      // The Contracts talent shows whether the price is good, once you have scouted him
      value: talents.seesFairValue && fullyScouted
        ? fairValue({ ovr: player.ovr, wageCr: price.minimumWageCr, feeCr: price.askingFeeCr }, transfer) : null,
    };
  }), seesFairValue: talents.seesFairValue };
}

async function getReports(pool, userId, now = new Date()) {
  await completeScouting(pool, userId, now);
  const { rows } = await pool.query(
    `SELECT ${PLAYER_SELECT}, r.scouted_percent, r.status
       FROM scouting_reports r JOIN players p ON p.id=r.player_id
      WHERE r.user_id=$1 AND r.status IN ('SCOUTED','SHORTLISTED')
      ORDER BY r.updated_at_utc DESC, p.name`, [userId]);
  return { reports: rows.map(reportView) };
}

async function startScouting(pool, userId, body, now = new Date()) {
  const { playerId, staffId, durationHours } = body ?? {};
  if (!UUID.test(playerId ?? '') || !UUID.test(staffId ?? '') || ![1, 2, 3, 4].includes(durationHours)) throw badRequest();
  const percent = durationHours * 25;
  return transaction(pool, async (db) => {
    const club = await clubForUser(db, userId, true);
    await completeDueReports(db, userId, now);
    const scout = (await db.query(
      `SELECT id FROM staff WHERE id=$1 AND club_id=$2 AND role='SCOUT' FOR UPDATE`,
      [staffId, club.id])).rows[0];
    if (!scout) throw new HttpError(404, 'SCOUT_NOT_FOUND');
    const activeJob = (await db.query(
      `SELECT 1 FROM scouting_reports WHERE scout_id=$1 AND status='SCOUTING' LIMIT 1`, [staffId])).rows[0];
    if (activeJob) throw new HttpError(409, 'SCOUT_BUSY');
    const player = (await db.query(
      `SELECT p.id FROM players p JOIN recruitment_market m ON m.player_id=p.id
        WHERE p.id=$1 AND m.listing_type IN ('FREE_AGENT','TRANSFER_LIST')
          AND (m.academy_club_id IS NULL OR m.academy_club_id=$2)`,
      [playerId, club.id])).rows[0];
    if (!player) throw new HttpError(404, 'PLAYER_NOT_FOUND');
    const startedAt = new Date(now);
    const { SCOUT_TIME: fasterPct } = await talentTotals(db, club.id);
    const finishesAt = new Date(startedAt.getTime() + Math.round(durationHours * 60 * 60 * 1000 * (1 - fasterPct / 100)) * (await noWaiting(db, userId) ? 0 : 1));
    await db.query(
      `INSERT INTO scouting_reports(user_id, player_id, scout_id, duration_hours, scouted_percent, status,
                                    started_at_utc, finishes_at_utc, completed_at_utc)
       VALUES ($1,$2,$3,$4,$5,'SCOUTING',$6,$7,NULL)
       ON CONFLICT (user_id, player_id) DO UPDATE SET scout_id=EXCLUDED.scout_id,
         duration_hours=EXCLUDED.duration_hours, scouted_percent=EXCLUDED.scouted_percent,
         status='SCOUTING', started_at_utc=EXCLUDED.started_at_utc,
         finishes_at_utc=EXCLUDED.finishes_at_utc, completed_at_utc=NULL, updated_at_utc=EXCLUDED.started_at_utc`,
      [userId, playerId, staffId, durationHours, percent, startedAt, finishesAt]);
    return {
      status: 202,
      body: { playerId, scoutedPercent: percent, startedAt: startedAt.toISOString(), finishesAt: finishesAt.toISOString() },
    };
  });
}

async function updateReport(pool, userId, playerId, status) {
  if (!UUID.test(playerId ?? '') || !['SHORTLISTED', 'REJECTED'].includes(status)) throw badRequest();
  const { rows } = await pool.query(
    `UPDATE scouting_reports SET status=$3, updated_at_utc=now()
      WHERE user_id=$1 AND player_id=$2 AND status IN ('SCOUTED','SHORTLISTED')
      RETURNING player_id`, [userId, playerId, status]);
  if (!rows[0]) throw new HttpError(404, 'SCOUTING_REPORT_NOT_FOUND');
  return { status: 200, body: { playerId, status } };
}

const goodClause = (clause) => clause === null || (typeof clause === 'string' && Object.hasOwn(CLAUSES, clause));

async function createAgreement(pool, userId, body) { // free agents
  const { playerId, wageCr, years = 1, clause = null } = body ?? {};
  if (!goodClause(clause)) throw badRequest();
  if (!CONTRACT_YEARS.includes(years) || !UUID.test(playerId ?? '') || !Number.isSafeInteger(wageCr) || wageCr < 1) throw badRequest();
  return transaction(pool, async (db) => {
    const club = await clubForUser(db, userId, true);
    const player = (await db.query(
      `SELECT p.id, p.position, p.ovr, p.wage_cr, p.price_factor FROM players p JOIN recruitment_market m ON m.player_id=p.id
        WHERE p.id=$1 AND m.listing_type='FREE_AGENT' AND p.club_id IS NULL
          AND (m.academy_club_id IS NULL OR m.academy_club_id=$2) FOR UPDATE OF p`,
      [playerId, club.id])).rows[0];
    if (!player) throw new HttpError(409, 'RECRUITMENT_PLAYER_NOT_AVAILABLE');
    const budget = await budgetStatus(db, userId, club, { fee: 0, wage: wageCr });
    if (budget.availableWageCr < wageCr) throw new HttpError(409, 'INSUFFICIENT_WAGE_BUDGET');
    const { minimumWageCr } = deal({ wageCr: minimumWageDemand(player.ovr, player.wage_cr, player.price_factor), feeCr: 0 }, await talentTotals(db, club.id), false);
    if (clause && !clausesFor(player.position).includes(clause)) throw badRequest();
    if (wageCr < wageWithClause(minimumWageCr, clause)) throw new HttpError(409, 'WAGE_BELOW_MINIMUM');
    let result;
    try {
      result = await db.query(
        `INSERT INTO provisional_agreements(user_id, player_id, fee_cr, wage_cr, contract_years, clause_type, clause_cr)
         VALUES ($1,$2,0,$3,$4,$5,$6) RETURNING id`, [userId, playerId, wageCr, years, clause, clauseCr(minimumWageCr, clause)]);
    } catch (error) {
      if (error.code === '23505') throw new HttpError(409, 'AGREEMENT_ALREADY_EXISTS');
      throw error;
    }
    return { status: 201, body: { id: result.rows[0].id, playerId } };
  });
}

async function completeAgreement(pool, userId, agreementId, now = new Date()) {
  if (!UUID.test(agreementId ?? '')) throw badRequest();
  return transaction(pool, async (db) => {
    const club = await clubForUser(db, userId, true);
    const agreement = (await db.query(
      `SELECT a.id, a.player_id, a.fee_cr, a.wage_cr, a.contract_years, a.clause_type, a.clause_cr, p.name, p.position, p.club_id
         FROM provisional_agreements a JOIN players p ON p.id=a.player_id
        WHERE a.id=$1 AND a.user_id=$2 AND a.status='PENDING' FOR UPDATE OF a,p`,
      [agreementId, userId])).rows[0];
    if (!agreement || agreement.club_id) throw new HttpError(404, 'PROVISIONAL_AGREEMENT_NOT_FOUND');
    await db.query(`UPDATE provisional_agreements SET status='COMPLETED' WHERE id=$1`, [agreement.id]);
    const budget = await budgetStatus(db, userId, club, {
      fee: asNumber(agreement.fee_cr),
      wage: asNumber(agreement.wage_cr),
    });
    if (budget.availableBalanceCr < asNumber(agreement.fee_cr)) throw new HttpError(409, 'INSUFFICIENT_BUDGET');
    if (budget.availableWageCr < asNumber(agreement.wage_cr)) throw new HttpError(409, 'INSUFFICIENT_WAGE_BUDGET');
    if (await squadSize(db, club.id) >= await squadCapacity(db, userId)) throw new HttpError(409, 'SQUAD_FULL');
    const debited = await db.query(
      `UPDATE clubs SET club_balance_cash=club_balance_cash-$2
        WHERE id=$1 AND club_balance_cash >= $2 RETURNING club_balance_cash`,
      [club.id, agreement.fee_cr]);
    if (!debited.rows[0]) throw new HttpError(409, 'INSUFFICIENT_BUDGET');
    await db.query('UPDATE players SET club_id=$2, wage_cr=$3, contract_months=$4, clause_type=$5, clause_cr=$6 WHERE id=$1',
      [agreement.player_id, club.id, agreement.wage_cr, agreement.contract_years * 12, agreement.clause_type, agreement.clause_cr]);
    await db.query('UPDATE recruitment_market SET academy_club_id=NULL WHERE player_id=$1', [agreement.player_id]); // he is no longer waiting
    await db.query(
      `UPDATE provisional_agreements
          SET status='CANCELLED'
        WHERE player_id=$1 AND id<>$2 AND status='PENDING'`,
      [agreement.player_id, agreement.id]);
    if (asNumber(agreement.fee_cr) > 0) {
      await db.query(
        `INSERT INTO cr_ledger(club_id, amount, balance_after, reason) VALUES ($1,$2,$3,'RECRUITMENT_SIGNING')`,
        [club.id, -agreement.fee_cr, debited.rows[0].club_balance_cash]);
    }
    await db.query(
      `INSERT INTO recruitment_history(user_id, player_id, player_name, event_type, fee_cr, wage_cr)
       VALUES ($1,$2,$3,'SIGNING',$4,$5)`,
      [userId, agreement.player_id, agreement.name, agreement.fee_cr, agreement.wage_cr]);
    await record(db, { player: { id: agreement.player_id, name: agreement.name, position: agreement.position }, to: club.id, feeCr: asNumber(agreement.fee_cr), kind: 'FREE', now });
    return { status: 200, body: { playerId: agreement.player_id, balanceCr: asNumber(debited.rows[0].club_balance_cash) } };
  });
}

async function cancelAgreement(pool, userId, agreementId) {
  if (!UUID.test(agreementId ?? '')) throw badRequest();
  return transaction(pool, async (db) => {
    const agreement = (await db.query(
      `SELECT id, status FROM provisional_agreements WHERE id=$1 AND user_id=$2 FOR UPDATE`,
      [agreementId, userId])).rows[0];
    if (!agreement) throw new HttpError(404, 'PROVISIONAL_AGREEMENT_NOT_FOUND');
    if (agreement.status !== 'PENDING') throw new HttpError(409, 'AGREEMENT_NOT_PENDING');
    await db.query("UPDATE provisional_agreements SET status='CANCELLED' WHERE id=$1", [agreementId]);
    return { status: 200, body: { id: agreementId, status: 'CANCELLED' } };
  });
}

async function createOffer(pool, userId, body, now = new Date()) {
  const { playerId, feeCr, wageCr, years = 1, type = 'TRANSFER', clause = null } = body ?? {};
  if (!goodClause(clause)) throw badRequest();
  if (!CONTRACT_YEARS.includes(years) || !UUID.test(playerId ?? '') || !Number.isSafeInteger(feeCr) || feeCr < 0
    || !Number.isSafeInteger(wageCr) || wageCr < 1 || !['TRANSFER', 'LOAN'].includes(type)) throw badRequest();
  if (type === 'LOAN') throw new HttpError(409, 'LOANS_UNAVAILABLE');
  return transaction(pool, async (db) => {
    const club = await clubForUser(db, userId, true);
    const player = (await db.query(
      `SELECT p.id, p.name, p.position, p.ovr, p.wage_cr, p.price_factor, p.is_goalkeeper, p.club_id,
              m.asking_fee_cr, seller.user_id AS seller_user_id
         FROM players p JOIN recruitment_market m ON m.player_id=p.id
         JOIN clubs seller ON seller.id=p.club_id
        WHERE p.id=$1 AND m.listing_type='TRANSFER_LIST' AND p.club_id <> $2
          AND ${NOT_AUCTIONED('p')}
        FOR UPDATE OF p, seller`,
      [playerId, club.id])).rows[0];
    if (!player) throw new HttpError(409, 'RECRUITMENT_PLAYER_NOT_AVAILABLE');
    const price = deal({ wageCr: minimumWageDemand(player.ovr, player.wage_cr, player.price_factor), feeCr: asNumber(player.asking_fee_cr) },
      await talentTotals(db, club.id), (await agentDeals(db, now)).has(player.id));
    if (type === 'TRANSFER' && feeCr < price.askingFeeCr) {
      throw new HttpError(400, 'OFFER_BELOW_ASKING_PRICE');
    }
    const budget = await budgetStatus(db, userId, club, { fee: feeCr, wage: wageCr });
    if (budget.availableBalanceCr < feeCr) throw new HttpError(409, 'INSUFFICIENT_BUDGET');
    if (budget.availableWageCr < wageCr) throw new HttpError(409, 'INSUFFICIENT_WAGE_BUDGET');
    if (clause && !clausesFor(player.position).includes(clause)) throw badRequest();
    if (wageCr < wageWithClause(price.minimumWageCr, clause)) throw new HttpError(409, 'WAGE_BELOW_MINIMUM');

    const botSale = player.seller_user_id === null;
    if (botSale) {
      if (await squadSize(db, club.id) >= await squadCapacity(db, userId)) throw new HttpError(409, 'SQUAD_FULL');
    }
    const status = botSale ? 'ACCEPTED' : 'PENDING';
    const result = await db.query(
      `INSERT INTO recruitment_offers(user_id, player_id, offer_type, fee_cr, wage_cr, status, contract_years, clause_type, clause_cr)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
      [userId, playerId, type, feeCr, wageCr, status, years, clause, clauseCr(price.minimumWageCr, clause)]);
    if (botSale) {
      const buyer = await db.query(
        `UPDATE clubs SET club_balance_cash=club_balance_cash-$2
          WHERE id=$1 AND club_balance_cash >= $2 RETURNING club_balance_cash`,
        [club.id, feeCr]);
      if (!buyer.rows[0]) throw new HttpError(409, 'INSUFFICIENT_BUDGET');
      const seller = await db.query(
        'UPDATE clubs SET club_balance_cash=club_balance_cash+$2 WHERE id=$1 RETURNING club_balance_cash',
        [player.club_id, feeCr]);
      await db.query(
        `INSERT INTO cr_ledger(club_id, amount, balance_after, reason)
         VALUES ($1,$2,$3,'BOT_TRANSFER_OUT'),($4,$5,$6,'BOT_TRANSFER_IN')`,
        [club.id, -feeCr, buyer.rows[0].club_balance_cash, player.club_id, feeCr, seller.rows[0].club_balance_cash]);
      await db.query(
        'DELETE FROM club_lineup_slots WHERE club_id=$1 AND player_id=$2',
        [player.club_id, player.id]);
      await db.query(
        'DELETE FROM club_player_partnerships WHERE club_id=$1 AND (player_a_id=$2 OR player_b_id=$2)',
        [player.club_id, player.id]);
      await db.query('UPDATE players SET club_id=$2, wage_cr=$3, contract_months=$4, clause_type=$5, clause_cr=$6 WHERE id=$1', [player.id, club.id, wageCr, years * 12, clause, clauseCr(price.minimumWageCr, clause)]);
      await db.query('DELETE FROM recruitment_market WHERE player_id=$1', [player.id]);
      await insertBotReplacement(db, player.club_id, player.position);
      await db.query(
        `INSERT INTO recruitment_history(user_id, player_id, player_name, event_type, fee_cr, wage_cr)
         VALUES ($1,$2,$3,'TRANSFER',$4,$5)`,
        [userId, player.id, player.name, feeCr, wageCr]);
      await record(db, { player, from: player.club_id, to: club.id, feeCr, kind: 'TRANSFER', now });
    }
    return { status: 201, body: { id: result.rows[0].id, playerId, status } };
  });
}

async function withdrawOffer(pool, userId, offerId) {
  if (!UUID.test(offerId ?? '')) throw badRequest();
  return transaction(pool, async (db) => {
    const offer = (await db.query(
      `SELECT id, status FROM recruitment_offers WHERE id=$1 AND user_id=$2 FOR UPDATE`,
      [offerId, userId])).rows[0];
    if (!offer) throw new HttpError(404, 'RECRUITMENT_OFFER_NOT_FOUND');
    if (offer.status !== 'PENDING') throw new HttpError(409, 'OFFER_NOT_PENDING');
    await db.query("UPDATE recruitment_offers SET status='WITHDRAWN' WHERE id=$1", [offerId]);
    return { status: 200, body: { id: offerId, status: 'WITHDRAWN' } };
  });
}

module.exports = {
  insertBotReplacement, squadSize,
  insertGeneratedPlayer,
  createFreeAgent,
  getRecruitment,
  getPlayerList,
  getReports,
  startScouting,
  completeScouting,
  updateReport,
  createAgreement,
  completeAgreement,
  cancelAgreement,
  createOffer,
  withdrawOffer,
  minimumWageDemand,
  clubForUser,
  budgetStatus,
};
