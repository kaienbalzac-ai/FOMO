'use strict';
// Season-long loans with bot clubs. A bot answers at once; the player always goes home when the season is settled.
const { NOT_AUCTIONED, record } = require('./transfers');
const { config } = require('../../shared/rules');
const { transaction, HttpError } = require('./db');
const { creditClub, squadCapacity } = require('./progression');
const { budgetStatus, clubForUser, minimumWageDemand, squadSize } = require('./recruitment');
const { bestByPosition, squadRole } = require('../../shared/market');
const { formation } = require('../../shared/tactics');
const { talentTotals } = require('./talents');
const { post } = require('./inbox');

const RULES = config.loans;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const rows = async (db, sql, params) => (await db.query(sql, params)).rows;
// Places a bot fills with natural players in the shape every bot uses
const PLACES = formation().slots.reduce((count, [, position]) => ({ ...count, [position]: (count[position] ?? 0) + 1 }), {});

const activeLoan = async (db, playerId) => (await rows(db, 'SELECT * FROM player_loans WHERE player_id=$1 AND ended_at_utc IS NULL', [playerId]))[0] ?? null;

async function seasonOf(db, clubId, now) {
  const league = (await rows(db,
    `SELECT l.id, l.season_id, l.continent FROM league_entries e JOIN leagues l ON l.id=e.league_id JOIN seasons s ON s.id=l.season_id
      WHERE e.club_id=$1 AND s.settled_at_utc IS NULL ORDER BY (s.starts_utc <= $2) DESC, s.starts_utc LIMIT 1`, [clubId, now.toISOString()]))[0];
  if (!league) return null;
  const [{ left }] = await rows(db,
    `SELECT count(*)::int AS left FROM fixtures WHERE league_id=$1 AND status='SCHEDULED' AND (home_club_id=$2 OR away_club_id=$2)`, [league.id, clubId]);
  return { ...league, open: left >= RULES.minMatchesLeft };
}
const needOpen = (season) => { if (!season?.open) throw new HttpError(409, 'LOANS_CLOSED'); };

function price(player, talents) {
  const wageCr = minimumWageDemand(player.ovr, 0, player.price_factor);
  const feeCr = Math.max(RULES.minFeeCr, Math.round(Number(player.ovr) * Number(player.price_factor) * 1000 * RULES.feeShare * (1 - talents.TRANSFER_FEE / 100)));
  return { feeCr, wageCr: Math.round(wageCr * RULES.wageShare) };
}

// Good players just below the ones a bot sells, at bots that have not lent anybody yet
const OFFERS = `SELECT x.* FROM (
    SELECT p.id, p.name, p.position, p.age, p.country_code, p.ovr, p.price_factor, p.club_id, c.name AS club,
           row_number() OVER (PARTITION BY p.club_id ORDER BY p.ovr DESC, p.id) AS place
      FROM players p JOIN clubs c ON c.id=p.club_id JOIN league_entries e ON e.club_id=c.id AND e.season_id=$1
     WHERE c.user_id IS NULL AND e.continent=$2 AND p.position<>'GK') x
  WHERE x.place BETWEEN $3 AND $4
    AND NOT EXISTS (SELECT 1 FROM recruitment_market m WHERE m.player_id=x.id)
    AND ${NOT_AUCTIONED('x')}
    AND NOT EXISTS (SELECT 1 FROM player_loans l WHERE l.ended_at_utc IS NULL AND (l.owner_club_id=x.club_id OR l.player_id=x.id))`;

// Bots of this season with room for a player like this in their first eleven, the strongest first
const TAKERS = `FROM clubs c JOIN league_entries e ON e.club_id=c.id AND e.season_id=$1 AND e.continent=$2
   WHERE c.user_id IS NULL
     AND NOT EXISTS (SELECT 1 FROM player_loans l WHERE l.borrower_club_id=c.id AND l.ended_at_utc IS NULL)`;
const FITS = (position, ovr, places) => `(SELECT count(*) FROM players p WHERE p.club_id=c.id AND p.position=${position} AND p.ovr > ${ovr} + ${RULES.weakerAllowed}) < ${places}`;

async function lendable(db, clubId, season) {
  if (!season?.open) return [];
  return (await rows(db,
    `SELECT mine.id FROM players mine JOIN jsonb_each_text($4::jsonb) AS place(position, n) ON place.position=mine.position
      WHERE mine.club_id=$3 AND ${NOT_AUCTIONED('mine')} AND NOT EXISTS (SELECT 1 FROM player_loans l WHERE l.player_id=mine.id AND l.ended_at_utc IS NULL)
        AND EXISTS (SELECT 1 ${TAKERS} AND ${FITS('mine.position', 'mine.ovr', 'place.n::int')})`,
    [season.season_id, season.continent, clubId, JSON.stringify(PLACES)])).map((r) => r.id);
}

async function loansView(db, userId, now) {
  const club = await clubForUser(db, userId);
  const season = await seasonOf(db, club.id, now);
  const talents = await talentTotals(db, club.id);
  const best = bestByPosition(await rows(db, 'SELECT position, ovr FROM players WHERE club_id=$1', [club.id]));
  const offers = season?.open ? await rows(db, `${OFFERS} ORDER BY x.ovr DESC, x.id LIMIT $5`,
    [season.season_id, season.continent, RULES.fromPlace, RULES.toPlace, RULES.shown]) : [];
  const running = await rows(db,
    `SELECT l.player_id AS id, p.name, p.position, p.ovr, p.age, l.owner_club_id=$1 AS lent, o.name AS owner, b.name AS borrower,
            (SELECT count(*)::int FROM player_match_stats s JOIN fixtures f ON f.id=s.fixture_id
              WHERE s.player_id=p.id AND s.club_id=l.borrower_club_id AND f.season_id=l.season_id AND f.kickoff_utc >= l.started_at_utc) AS apps
       FROM player_loans l JOIN players p ON p.id=l.player_id JOIN clubs o ON o.id=l.owner_club_id JOIN clubs b ON b.id=l.borrower_club_id
      WHERE l.ended_at_utc IS NULL AND (l.owner_club_id=$1 OR l.borrower_club_id=$1) ORDER BY p.name`, [club.id]);
  return {
    lendable: await lendable(db, club.id, season),
    open: !!season?.open, maxIn: RULES.maxIn, growEvery: RULES.appsPerPoint, maxGrowth: RULES.maxGrowth,
    offers: offers.map((p) => ({
      id: p.id, name: p.name, position: p.position, age: Number(p.age), countryCode: p.country_code.trim(), club: p.club,
      squadRole: squadRole(p, best), ability: { min: Number(p.ovr) - Number(p.ovr) % 5, max: Number(p.ovr) - Number(p.ovr) % 5 + 4 }, ...price(p, talents),
    })),
    borrowed: running.filter((l) => !l.lent), lent: running.filter((l) => l.lent),
  };
}

// Takes a player out of one squad's tactics and links, then puts him in the other
async function move(db, playerId, fromClub, toClub, wageCr) {
  await db.query('DELETE FROM club_lineup_slots WHERE club_id=$1 AND player_id=$2', [fromClub, playerId]);
  await db.query('DELETE FROM club_player_partnerships WHERE club_id=$1 AND (player_a_id=$2 OR player_b_id=$2)', [fromClub, playerId]);
  await db.query('UPDATE players SET club_id=$2, wage_cr=$3 WHERE id=$1', [playerId, toClub, wageCr]);
}
const lockClubs = (db, a, b) => db.query('SELECT id FROM clubs WHERE id IN ($1,$2) ORDER BY id FOR UPDATE', [a, b]);

async function borrow(pool, userId, body, now) {
  if (!UUID.test(body?.playerId ?? '')) throw new HttpError(400, 'BAD_LOAN');
  return transaction(pool, async (db) => {
    const mine = await clubForUser(db, userId);
    const season = await seasonOf(db, mine.id, now);
    needOpen(season);
    const find = () => rows(db, `${OFFERS} AND x.id=$5`, [season.season_id, season.continent, RULES.fromPlace, RULES.toPlace, body.playerId]);
    const [seen] = await find();
    if (!seen) throw new HttpError(409, 'LOAN_NOT_AVAILABLE');
    await lockClubs(db, mine.id, seen.club_id);
    const [player] = await find(); // again, now that nobody else can take him
    if (!player) throw new HttpError(409, 'LOAN_NOT_AVAILABLE');
    const club = await clubForUser(db, userId, true);
    const [{ n }] = await rows(db, 'SELECT count(*)::int AS n FROM player_loans WHERE borrower_club_id=$1 AND ended_at_utc IS NULL', [club.id]);
    if (n >= RULES.maxIn) throw new HttpError(409, 'TOO_MANY_LOANS');
    if (await squadSize(db, club.id) >= await squadCapacity(db, userId)) throw new HttpError(409, 'SQUAD_FULL');
    const cost = price(player, await talentTotals(db, club.id));
    const budget = await budgetStatus(db, userId, club);
    if (budget.availableBalanceCr < cost.feeCr) throw new HttpError(409, 'INSUFFICIENT_CR');
    if (budget.availableWageCr < cost.wageCr) throw new HttpError(409, 'INSUFFICIENT_WAGE_BUDGET');
    const [{ wage_cr: ownerWage }] = await rows(db, 'SELECT wage_cr FROM players WHERE id=$1 FOR UPDATE', [player.id]);
    await creditClub(db, userId, -cost.feeCr, 'LOAN_FEE');
    await move(db, player.id, player.club_id, club.id, cost.wageCr);
    await db.query(
      `INSERT INTO player_loans(player_id, owner_club_id, borrower_club_id, season_id, fee_cr, owner_wage_cr, started_at_utc) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [player.id, player.club_id, club.id, season.season_id, cost.feeCr, ownerWage, now.toISOString()]);
    await db.query(`INSERT INTO recruitment_history(user_id, player_id, player_name, event_type, fee_cr, wage_cr) VALUES ($1,$2,$3,'LOAN',$4,$5)`,
      [userId, player.id, player.name, cost.feeCr, cost.wageCr]);
    await record(db, { player, from: player.club_id, to: club.id, feeCr: cost.feeCr, kind: 'LOAN', now });
    return { status: 201, body: { playerId: player.id, club: player.club, ...cost } };
  });
}

// Sends a player to the strongest bot in the continent where he would start
async function lend(pool, userId, body, now) {
  if (!UUID.test(body?.playerId ?? '')) throw new HttpError(400, 'BAD_LOAN');
  return transaction(pool, async (db) => {
    const club = await clubForUser(db, userId, true);
    const season = await seasonOf(db, club.id, now);
    needOpen(season);
    const [player] = await rows(db, 'SELECT id, name, position, ovr, wage_cr FROM players WHERE id=$1 AND club_id=$2 FOR UPDATE', [body.playerId, club.id]);
    if (!player) throw new HttpError(404, 'SQUAD_PLAYER_NOT_FOUND');
    if (await activeLoan(db, player.id)) throw new HttpError(409, 'PLAYER_ON_LOAN');
    if ((await rows(db, "SELECT 1 FROM auctions WHERE player_id=$1 AND status='OPEN'", [player.id])).length) throw new HttpError(409, 'PLAYER_IN_AUCTION');
    if ((await rows(db, `SELECT 1 FROM squad_task_players tp JOIN squad_tasks t ON t.id=tp.task_id WHERE tp.player_id=$1 AND t.completed_at_utc IS NULL`, [player.id])).length) {
      throw new HttpError(409, 'PLAYER_TASK_IN_PROGRESS');
    }
    const [size] = await rows(db, `SELECT count(*)::int AS players, count(*) FILTER (WHERE is_goalkeeper)::int AS keepers FROM players p WHERE club_id=$1 AND ${NOT_AUCTIONED('p')}`, [club.id]);
    if (size.players <= config.squad.minPlayers) throw new HttpError(409, 'SQUAD_MINIMUM_PLAYERS');
    if (player.position === 'GK' && size.keepers <= config.squad.minGoalkeepers) throw new HttpError(409, 'SQUAD_MINIMUM_GOALKEEPERS');
    const [target] = await rows(db,
      `SELECT c.id, c.name ${TAKERS} AND ${FITS('$3', '$4::int', '$5::int')}
        ORDER BY (SELECT avg(p.ovr) FROM players p WHERE p.club_id=c.id) DESC, c.id LIMIT 1 FOR UPDATE OF c SKIP LOCKED`,
      [season.season_id, season.continent, player.position, player.ovr, PLACES[player.position] ?? 0]);
    if (!target) throw new HttpError(409, 'NO_LOAN_CLUB');
    await move(db, player.id, club.id, target.id, player.wage_cr);
    await db.query(
      `INSERT INTO player_loans(player_id, owner_club_id, borrower_club_id, season_id, owner_wage_cr, started_at_utc) VALUES ($1,$2,$3,$4,$5,$6)`,
      [player.id, club.id, target.id, season.season_id, player.wage_cr, now.toISOString()]);
    return { status: 201, body: { playerId: player.id, club: target.name } };
  });
}

// Regular matches at the other club make a lent player better, up to his potential
async function endLoan(db, loan, now) {
  const [player] = await rows(db, 'SELECT id, name, ovr, potential, attributes FROM players WHERE id=$1 FOR UPDATE', [loan.player_id]);
  const [{ apps }] = await rows(db,
    `SELECT count(*)::int AS apps FROM player_match_stats s JOIN fixtures f ON f.id=s.fixture_id
      WHERE s.player_id=$1 AND s.club_id=$2 AND f.season_id=$3 AND f.kickoff_utc >= $4`, [loan.player_id, loan.borrower_club_id, loan.season_id, loan.started_at_utc.toISOString()]);
  const growth = Math.max(0, Math.min(RULES.maxGrowth, Math.floor(apps / RULES.appsPerPoint), player.potential - player.ovr));
  await move(db, player.id, loan.borrower_club_id, loan.owner_club_id, loan.owner_wage_cr);
  if (growth) {
    const attributes = Object.fromEntries(Object.entries(player.attributes).map(([k, v]) => [k, Math.min(100, Number(v) + growth)]));
    await db.query('UPDATE players SET ovr=ovr+$2, attributes=$3 WHERE id=$1', [player.id, growth, JSON.stringify(attributes)]);
  }
  await db.query('UPDATE player_loans SET ended_at_utc=$2 WHERE id=$1', [loan.id, now.toISOString()]);
  const clubs = new Map((await rows(db, 'SELECT id, name, user_id FROM clubs WHERE id IN ($1,$2)', [loan.owner_club_id, loan.borrower_club_id])).map((c) => [c.id, c]));
  const owner = clubs.get(loan.owner_club_id), borrower = clubs.get(loan.borrower_club_id);
  await post(db, owner.user_id, 'LOAN_BACK', `loan:${loan.id}`, { player: player.name, club: borrower.name, apps, growth }, now);
  await post(db, borrower.user_id, 'LOAN_OVER', `loan:${loan.id}`, { player: player.name, club: owner.name }, now);
}

const endLoans = async (db, where, params, now) => {
  for (const loan of await rows(db, `SELECT * FROM player_loans WHERE ended_at_utc IS NULL AND ${where} ORDER BY id FOR UPDATE`, params)) await endLoan(db, loan, now);
};
const endSeasonLoans = (db, seasonId, now) => endLoans(db, 'season_id=$1', [seasonId], now);
// A new manager takes over this bot: players it had borrowed go home first
const endBorrowed = (db, clubId, now) => endLoans(db, 'borrower_club_id=$1', [clubId], now);

module.exports = { loansView, borrow, lend, activeLoan, endSeasonLoans, endBorrowed };
