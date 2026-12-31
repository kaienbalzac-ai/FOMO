'use strict';
const http = require('node:http');
const zlib = require('node:zlib');
const auth = require('../src/auth');
const admin = require('../src/admin');
const { claimDaily } = require('../src/claims');
const { getSquad, assignTask, completeTasks, releasePlayer, renewContract } = require('../src/squad');
const { saveTactics } = require('../src/tactics');
const recruitment = require('../src/recruitment');
const preparation = require('../src/preparation');
const inbox = require('../src/inbox');
const loans = require('../src/loans');
const { drill } = require('../src/understanding');
const { boardView } = require('../src/board');
const { clubStats } = require('../src/stats');
const shop = require('../src/shop');
const stadium = require('../src/stadium');
const finance = require('../src/finance');
const sponsorship = require('../src/sponsorship');
const friendlies = require('../src/friendlies');
const { reputationView } = require('../src/reputation');
const { rivalsView } = require('../src/rivals');
const talks = require('../src/talks');
const cups = require('../src/cups');
const ranked = require('../src/ranked');
const { worldCupView } = require('../src/worldCup');
const assistant = require('../src/assistant');
const { buySkin, wardrobe, PASSES, chooseSkin } = require('../src/skins');
const views = require('../src/views');
const numbers = require('../src/numbers');
const watch = require('../src/watch');
const { talentPoints, squadCapacity, talentStatus, unlockTalent, resetTalents } = require('../src/progression');
const { HttpError } = require('../src/db');
const { songFor, validSong } = require('../../shared/songs');
const songs = require('../src/songs');
const honours = require('../src/honours');
const transfers = require('../src/transfers');
const auctions = require('../src/auctions');
const countryCodes = new Set(require('../../shared/countryCodes.json'));
const countryDisplayNames = new Intl.DisplayNames(['en'], { type: 'region' });
const EMPTY_LANDS = new Set(['AQ', 'BV', 'HM', 'TF', 'GS', 'UM', 'IO']); // nobody lives there to play football
const countries = [...countryCodes].filter((code) => !EMPTY_LANDS.has(code)).map((code) => ({ code, name: countryDisplayNames.of(code) }))
  .filter(({ name, code }) => name && name !== code).sort((a, b) => a.name.localeCompare(b.name));
const MAX_BODY_SIZE = 10000;
const CLUB_SETTINGS_BODY_SIZE = 800000;

function bodySizeLimit(req) {
  const pathname = new URL(req.url, 'http://localhost').pathname;
  return req.method === 'PUT' && (pathname === '/settings/club' || pathname === '/settings/song')
    ? CLUB_SETTINGS_BODY_SIZE
    : MAX_BODY_SIZE;
}

// A PNG or JPEG as a data address, checked by its first bytes and not only by its name
function validPicture(value) {
  if (typeof value !== 'string' || value.length > 760000) return false;
  const match = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match) return false;
  const start = { png: [137, 80, 78, 71, 13, 10, 26, 10], jpeg: [0xff, 0xd8, 0xff] }[match[1]];
  return Buffer.from(match[2], 'base64').subarray(0, start.length).equals(Buffer.from(start));
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) return reject(new HttpError(413, 'TOO_LARGE'));
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function parse(raw) {
  try {
    const v = JSON.parse(raw || '{}');
    if (v && typeof v === 'object') return v;
  } catch { /* fall through */ }
  throw new HttpError(400, 'BAD_JSON');
}

// now() is the only clock; client timestamps are never read for game logic.
function createApp({ pool, now = () => new Date(), discordSecret = process.env.DISCORD_HMAC_SECRET }) {
  async function route(req, raw) {
    const at = now();
    const pathname = new URL(req.url, 'http://localhost').pathname;
    const path = `${req.method} ${pathname}`;
    if (path === 'POST /auth/register') return { status: 201, body: await auth.register(pool, parse(raw), at) };
    if (path === 'POST /auth/login') return { status: 200, body: await auth.login(pool, parse(raw), at) };
    if (path === 'POST /discord/link') {
      parse(raw);
      return { status: 200, body: await auth.linkDiscord(pool, discordSecret, req.headers, raw, at) };
    }
    // Needed on the sign-up page, before there is an account
    if (path === 'GET /settings/countries') return { status: 200, body: countries };
    const me = await auth.authenticate(pool, req.headers.authorization, at);
    if (path === 'POST /auth/logout') {
      await pool.query('DELETE FROM sessions WHERE token_hash=$1', [me.tokenHash]);
      return { status: 200, body: {} };
    }
    if (req.url.startsWith('/admin/')) await auth.requireAdmin(pool, me.userId);
    if (path === 'GET /admin/access') return { status: 200, body: { available: true } };
    if (path === 'GET /admin/seasons') {
      return { status: 200, body: await admin.listSeasons(pool) };
    }
    if (path === 'GET /admin/users') {
      const query = new URL(req.url, 'http://localhost').searchParams.get('q');
      return { status: 200, body: await admin.searchUsers(pool, query) };
    }
    if (path === 'GET /admin/players') {
      const query = new URL(req.url, 'http://localhost').searchParams.get('q');
      return { status: 200, body: await admin.searchPlayers(pool, me.userId, query, at) };
    }
    if (path === 'POST /admin/seasons') {
      const body = await admin.createFirstSeasonDraft(pool, me.userId, parse(raw).year, at);
      return { status: 201, body };
    }
    const seasonStart = /^POST \/admin\/seasons\/(\d+)\/start$/.exec(path);
    if (seasonStart) {
      return { status: 200, body: await admin.startFirstSeason(pool, me.userId, seasonStart[1], at) };
    }
    const role = /^PATCH \/admin\/users\/([0-9a-f-]{36})\/role$/i.exec(path);
    if (role) {
      return { status: 200, body: await admin.setUserRole(pool, me.userId, role[1], parse(raw).role, at) };
    }
    const pass = /^(POST|DELETE) \/admin\/users\/([0-9a-f-]{36})\/passes\/([A-Z]{1,8})$/i.exec(path);
    if (pass) return { status: 200, body: await admin.setPass(pool, me.userId, pass[2], pass[3], pass[1] === 'POST', at) };
    const funds = /^POST \/admin\/users\/([0-9a-f-]{36})\/funds$/i.exec(path);
    if (funds) {
      const body = parse(raw);
      return {
        status: 201,
        body: await admin.issueGrant(pool, me.userId, funds[1], {
          type: 'CR', amount: body.amount, reason: body.reason,
        }, req.headers['x-idempotency-key'], at, true),
      };
    }
    const grant = /^POST \/admin\/users\/([0-9a-f-]{36})\/grants$/i.exec(path);
    if (grant) {
      return {
        status: 201,
        body: await admin.issueGrant(pool, me.userId, grant[1], parse(raw), req.headers['x-idempotency-key'], at),
      };
    }
    const grants = /^GET \/admin\/users\/([0-9a-f-]{36})\/grants$/i.exec(path);
    if (grants) return { status: 200, body: await admin.listGrants(pool, grants[1]) };
    const hidden = /^GET \/admin\/players\/([0-9a-f-]{36})\/hidden-abilities$/i.exec(path);
    if (hidden) {
      return { status: 200, body: await admin.hiddenAbilities(pool, me.userId, hidden[1], at) };
    }
    if (path === 'POST /daily/claim') {
      return claimDaily(pool, me.userId, req.headers['x-idempotency-key'], parse(raw).choice, at);
    }
    if (path === 'GET /shop') {
      return { status: 200, body: await shop.getShop(pool, me.userId) };
    }
    if (path === 'POST /shop/purchase') {
      const body = parse(raw);
      return shop.purchaseItem(pool, me.userId, req.headers['x-idempotency-key'], body.itemId);
    }
    if (path === 'GET /stadium') {
      return { status: 200, body: await stadium.getStadium(pool, me.userId, at) };
    }
    if (path === 'GET /ranked') return { status: 200, body: await ranked.rankedView(pool, me.userId, at) };
    if (path === 'POST /ranked/search') return { status: 200, body: await ranked.search(pool, me.userId, at) };
    if (path === 'POST /ranked/cancel') return { status: 200, body: await ranked.cancel(pool, me.userId, at) };
    if (path === 'GET /cups') return { status: 200, body: await cups.cupsView(pool, me.userId, at) };
    if (path === 'POST /cups/join') return { status: 200, body: await cups.join(pool, me.userId, at) };
    if (path === 'POST /cups/leave') return { status: 200, body: await cups.join(pool, me.userId, at, false) };
    if (path === 'GET /world-cup') return { status: 200, body: await worldCupView(pool, me.userId, at) };
    if (path === 'GET /shop/looks') return { status: 200, body: await wardrobe(pool, me.userId) };
    if (path === 'POST /shop/looks') return { status: 200, body: await buySkin(pool, me.userId, parse(raw), at) };
    if (path === 'GET /assistant') return { status: 200, body: await assistant.assistantView(pool, me.userId) };
    if (path === 'PUT /assistant') return { status: 200, body: await assistant.saveOrders(pool, me.userId, parse(raw)) };
    if (path === 'POST /assistant/matches') return { status: 200, body: await assistant.buyMatches(pool, me.userId, at) };
    if (path === 'GET /talks') return { status: 200, body: await talks.talksView(pool, me.userId, at) };
    const talk = /^POST \/talks\/(\d{1,18})$/.exec(path);
    if (talk) return talks.answer(pool, me.userId, talk[1], parse(raw), at);
    if (path === 'GET /club/reputation') return { status: 200, body: await reputationView(pool, me.userId) };
    if (path === 'GET /club/rivals') return { status: 200, body: await rivalsView(pool, me.userId) };
    if (path === 'PUT /stadium/skin') return { status: 200, body: await chooseSkin(pool, me.userId, parse(raw)) };
    if (path === 'GET /finance') {
      return { status: 200, body: await finance.getFinance(pool, me.userId, at) };
    }
    if (path === 'GET /sponsorship') {
      await completeTasks(pool, me.userId, at);
      await recruitment.completeScouting(pool, me.userId, at);
      return { status: 200, body: await sponsorship.getSponsorship(pool, me.userId, at) };
    }
    if (path === 'POST /sponsorship/contracts/activate') {
      return { status: 200, body: await sponsorship.activateContract(pool, me.userId, parse(raw)) };
    }
    const missionClaim = /^POST \/sponsorship\/missions\/([a-z0-9_]+)\/claim$/i.exec(path);
    if (missionClaim) {
      return { status: 200, body: await sponsorship.claimMission(pool, me.userId, missionClaim[1], at) };
    }
    if (path === 'POST /stadium/upgrade') {
      const body = parse(raw);
      return stadium.upgradeStand(pool, me.userId, req.headers['x-idempotency-key'], body.side, at);
    }
    if (path === 'GET /friendlies') return { status: 200, body: await friendlies.getFriendlies(pool, me.userId, at) };
    if (path === 'GET /friendlies/opponents') {
      const search = new URL(req.url, 'http://localhost').searchParams.get('search') ?? '';
      return { status: 200, body: await friendlies.findOpponents(pool, me.userId, search) };
    }
    if (path === 'POST /friendlies/quick') return { status: 201, body: await friendlies.quick(pool, me.userId, at) };
    if (path === 'POST /friendlies/challenges') {
      return { status: 201, body: await friendlies.createChallenge(pool, me.userId, parse(raw), at) };
    }
    const friendly = /^POST \/friendlies\/(\d{1,18})\/(accept|decline|cancel|schedule|instant|start)$/.exec(path);
    if (friendly) {
      const [, id, action] = friendly;
      const args = action === 'schedule' ? [parse(raw), at] : [at];
      return { status: 200, body: await friendlies[action](pool, me.userId, id, ...args) };
    }
    if (path === 'GET /fixtures') {
      const { rows } = await pool.query(
        `SELECT f.id, f.competition, f.matchday, f.kickoff_utc, f.status, h.name AS home, a.name AS away,
                CASE WHEN $1 IN (h.user_id, h.coach_user_id) THEN 'home' ELSE 'away' END AS side
           FROM fixtures f JOIN clubs h ON h.id=f.home_club_id JOIN clubs a ON a.id=f.away_club_id
          WHERE ($1 IN (h.user_id, h.coach_user_id, a.user_id, a.coach_user_id)) AND f.status IN ('SCHEDULED','LIVE') ORDER BY f.kickoff_utc LIMIT 10`, [me.userId]);
      return { status: 200, body: { fixtures: rows } };
    }
    if (path === 'GET /squad') {
      await completeTasks(pool, me.userId, at);
      const { staff } = await getSquad(pool, me.userId);
      return {
        status: 200,
        body: {
          players: await views.squadView(pool, me.userId, at),
          staff,
          capacity: await squadCapacity(pool, me.userId),
        },
      };
    }
    if (path === 'GET /squad/numbers') return { status: 200, body: await numbers.getNumbers(pool, me.userId) };
    if (path === 'POST /squad/numbers') return { status: 200, body: await numbers.setNumber(pool, me.userId, parse(raw)) };
    if (path === 'POST /squad/numbers/auto') {
      const starters = (await views.squadView(pool, me.userId, at)).filter((p) => p.squadStatus === 'FIRST_ELEVEN').map((p) => p.id);
      return { status: 200, body: await numbers.autoNumbers(pool, me.userId, { starters }) };
    }
    if (path === 'GET /world/matches') return { status: 200, body: await watch.worldView(pool, me.userId, new URL(req.url, 'http://localhost').searchParams, at) };
    const replay = /^GET \/matches\/(\d{1,18})\/replay$/.exec(path);
    if (replay) return { status: 200, body: await watch.replayView(pool, me.userId, replay[1], at) };
    if (path === 'POST /squad/tasks') {
      return assignTask(pool, me.userId, parse(raw), at);
    }
    const release = /^POST \/squad\/players\/([0-9a-f-]{36})\/release$/i.exec(path);
    if (release) return releasePlayer(pool, me.userId, release[1]);
    const renewal = /^POST \/squad\/players\/([0-9a-f-]{36})\/contract$/i.exec(path);
    if (renewal) return renewContract(pool, me.userId, renewal[1], parse(raw));
    const playerProfile = /^GET \/squad\/players\/([0-9a-f-]{36})\/profile$/i.exec(path);
    if (playerProfile) {
      return { status: 200, body: await views.playerProfile(pool, me.userId, playerProfile[1], at) };
    }
    if (path === 'GET /recruitment') {
      return { status: 200, body: await recruitment.getRecruitment(pool, me.userId) };
    }
    if (path === 'GET /recruitment/players') {
      const query = new URL(req.url, 'http://localhost').searchParams;
      return { status: 200, body: await recruitment.getPlayerList(pool, me.userId, query.get('type'), at, query.get('position')) };
    }
    if (path === 'GET /recruitment/reports') {
      return { status: 200, body: await recruitment.getReports(pool, me.userId, at) };
    }
    if (path === 'POST /recruitment/scouting') {
      return recruitment.startScouting(pool, me.userId, parse(raw), at);
    }
    if (path === 'POST /recruitment/agreements') {
      return recruitment.createAgreement(pool, me.userId, parse(raw));
    }
    const cancelAgreement = /^POST \/recruitment\/agreements\/([0-9a-f-]{36})\/cancel$/i.exec(path);
    if (cancelAgreement) return recruitment.cancelAgreement(pool, me.userId, cancelAgreement[1]);
    if (path === 'POST /recruitment/offers') {
      return recruitment.createOffer(pool, me.userId, parse(raw), at);
    }
    const withdrawOffer = /^POST \/recruitment\/offers\/([0-9a-f-]{36})\/withdraw$/i.exec(path);
    if (withdrawOffer) return recruitment.withdrawOffer(pool, me.userId, withdrawOffer[1]);
    const reportAction = /^POST \/recruitment\/reports\/([0-9a-f-]{36})\/(shortlist|reject)$/i.exec(path);
    if (reportAction) {
      const status = reportAction[2] === 'shortlist' ? 'SHORTLISTED' : 'REJECTED';
      return recruitment.updateReport(pool, me.userId, reportAction[1], status);
    }
    const completeAgreement = /^POST \/recruitment\/agreements\/([0-9a-f-]{36})\/complete$/i.exec(path);
    if (completeAgreement) {
      return recruitment.completeAgreement(pool, me.userId, completeAgreement[1], at);
    }
    if (path === 'PUT /settings/club-name') {
      const name = parse(raw).clubName;
      if (typeof name !== 'string' || name.trim().length < 3 || name.trim().length > 48) {
        throw new HttpError(400, 'BAD_CLUB_NAME');
      }
      const updated = await pool.query(
        'UPDATE clubs SET name=$2 WHERE user_id=$1 RETURNING name AS "clubName"', [me.userId, name.trim()]);
      if (!updated.rows[0]) throw new HttpError(404, 'CLUB_NOT_FOUND');
      return { status: 200, body: updated.rows[0] };
    }
    if (path === 'GET /settings/club') {
      const result = await pool.query(
        `SELECT id, name AS "clubName", country_code AS "countryCode", logo_data AS "logoData", manager_photo AS "managerPhoto", song,
                EXISTS (SELECT 1 FROM club_song_clips s WHERE s.club_id=clubs.id) AS "ownSong"
           FROM clubs WHERE user_id=$1`, [me.userId]);
      if (!result.rows[0]) throw new HttpError(404, 'CLUB_NOT_FOUND');
      const { id, song, ...club } = result.rows[0];
      return { status: 200, body: { clubId: id, ...club, song: song ?? songFor(id) } };
    }
    if (path === 'PUT /settings/song') return { status: 200, body: await songs.saveClip(pool, me.userId, parse(raw).clip ?? null) };
    const clip = /^GET \/clubs\/([0-9a-f-]{36})\/song$/i.exec(path);
    if (clip) return { status: 200, body: await songs.getClip(pool, clip[1]) };
    const card = /^GET \/clubs\/([0-9a-f-]{36})\/card$/i.exec(path);
    if (card) return { status: 200, body: await honours.clubCard(pool, card[1]) };
    const shots = /^GET \/players\/([0-9a-f-]{36})\/shots$/i.exec(path);
    if (shots) return { status: 200, body: await honours.shotRecord(pool, shots[1]) };
    if (path === 'GET /club/history') return { status: 200, body: await honours.clubHistory(pool, me.userId, at) };
    if (path === 'GET /awards') return { status: 200, body: await honours.awardsView(pool, at) };
    if (path === 'GET /finance/seasons') return { status: 200, body: await honours.seasonReport(pool, me.userId) };
    if (path === 'GET /transfers') return { status: 200, body: await transfers.news(pool, me.userId) };
    if (path === 'GET /auctions') return { status: 200, body: await auctions.list(pool, me.userId, at) };
    const lot = /^(GET|POST) \/squad\/players\/([^/]+)\/auction$/.exec(path);
    if (lot?.[1] === 'GET') return { status: 200, body: await auctions.auctionTerms(pool, me.userId, lot[2], at) };
    if (lot) return auctions.open(pool, me.userId, lot[2], parse(raw), at);
    const onLot = /^POST \/auctions\/(\d+)\/(bids|cancel)$/.exec(path);
    if (onLot?.[2] === 'bids') return auctions.bid(pool, me.userId, onLot[1], parse(raw), at);
    if (onLot) return auctions.cancel(pool, me.userId, onLot[1], at);
    const sale = /^(GET|POST) \/squad\/players\/([^/]+)\/sale$/.exec(path);
    if (sale?.[1] === 'GET') return { status: 200, body: await transfers.saleOffers(pool, me.userId, sale[2], at) };
    if (sale) return transfers.sell(pool, me.userId, sale[2], parse(raw), at);
    if (path === 'PUT /settings/club') {
      const body = parse(raw);
      const hasName = Object.hasOwn(body, 'clubName');
      const hasCountry = Object.hasOwn(body, 'countryCode');
      const hasLogo = Object.hasOwn(body, 'logoData');
      const hasSong = Object.hasOwn(body, 'song');
      if (hasSong && !validSong(body.song)) throw new HttpError(400, 'BAD_SONG');
      if (!hasName && !hasCountry && !hasLogo && !hasSong && !Object.hasOwn(body, 'managerPhoto')) throw new HttpError(400, 'EMPTY_SETTINGS');
      if (hasName && (typeof body.clubName !== 'string' || body.clubName.trim().length < 3 || body.clubName.trim().length > 48)) {
        throw new HttpError(400, 'BAD_CLUB_NAME');
      }
      if (hasCountry && (typeof body.countryCode !== 'string' || !countryCodes.has(body.countryCode))) {
        throw new HttpError(400, 'BAD_COUNTRY_CODE');
      }
      if (hasLogo && body.logoData !== null && !validPicture(body.logoData)) throw new HttpError(400, 'BAD_CLUB_LOGO');
      const hasPhoto = Object.hasOwn(body, 'managerPhoto');
      if (hasPhoto && body.managerPhoto !== null && !validPicture(body.managerPhoto)) throw new HttpError(400, 'BAD_CLUB_LOGO');
      const result = await pool.query(
        `UPDATE clubs SET name=COALESCE($2,name), country_code=COALESCE($3,country_code),
                logo_data=CASE WHEN $4 THEN $5 ELSE logo_data END,
                song=COALESCE($6,song), manager_photo=CASE WHEN $7 THEN $8 ELSE manager_photo END
          WHERE user_id=$1
          RETURNING name AS "clubName", country_code AS "countryCode", logo_data AS "logoData", manager_photo AS "managerPhoto", id, song,
                    EXISTS (SELECT 1 FROM club_song_clips s WHERE s.club_id=clubs.id) AS "ownSong"`,
        [me.userId, hasName ? body.clubName.trim() : null, hasCountry ? body.countryCode : null, hasLogo,
          hasLogo ? body.logoData : null, hasSong ? body.song : null, hasPhoto, hasPhoto ? body.managerPhoto : null]);
      if (!result.rows[0]) throw new HttpError(404, 'CLUB_NOT_FOUND');
      const { id, song, ...club } = result.rows[0];
      return { status: 200, body: { clubId: id, ...club, song: song ?? songFor(id) } };
    }
    const dataHub = /^GET \/matches\/(\d+)\/data-hub$/.exec(path);
    if (dataHub) {
      return { status: 200, body: await views.matchDataHubView(pool, me.userId, dataHub[1]) };
    }
    const highlights = /^GET \/matches\/(\d+)\/highlights$/.exec(path);
    if (highlights) return { status: 200, body: await views.highlightsView(pool, me.userId, highlights[1]) };
    if (path === 'GET /loans') return { status: 200, body: await loans.loansView(pool, me.userId, at) };
    if (path === 'POST /loans/in') return loans.borrow(pool, me.userId, parse(raw), at);
    if (path === 'POST /loans/out') return loans.lend(pool, me.userId, parse(raw), at);
    if (path === 'POST /tactics/drill') return drill(pool, me.userId, parse(raw), at);
    if (path === 'GET /inbox') return { status: 200, body: await inbox.getInbox(pool, me.userId, at) };
    if (path === 'GET /inbox/unread') return { status: 200, body: { unread: await inbox.unreadCount(pool, me.userId) } };
    if (path === 'POST /inbox/read') return { status: 200, body: await inbox.markRead(pool, me.userId, parse(raw), at) };
    if (path === 'GET /board') return { status: 200, body: await boardView(pool, me.userId, at) };
    if (path === 'GET /club/stats') return { status: 200, body: await clubStats(pool, me.userId) };
    if (path === 'GET /preparation') {
      const fixtureId = new URL(req.url, 'http://localhost').searchParams.get('fixture');
      return { status: 200, body: await preparation.preparationView(pool, me.userId, at, fixtureId) };
    }
    if (path === 'POST /preparation/scout') return preparation.scoutOpponent(pool, me.userId, parse(raw), at);
    const report = /^GET \/matches\/(\d+)\/report$/.exec(path);
    if (report) return { status: 200, body: await views.matchReportView(pool, me.userId, report[1], at) };
    if (path === 'GET /tactics') {
      const slot = new URL(req.url, 'http://localhost').searchParams.get('slot');
      const slotIndex = slot === null ? null : Number(slot);
      return { status: 200, body: await views.tacticsMetadata(pool, me.userId, at, slotIndex) };
    }
    if (path === 'PUT /tactics') {
      const saved = await saveTactics(pool, me.userId, parse(raw), at);
      return { status: 200, body: await views.tacticsMetadata(pool, me.userId, at, saved.slotIndex) };
    }
    if (path === 'GET /talents') {
      return { status: 200, body: await talentStatus(pool, me.userId, at) };
    }
    if (path === 'POST /talents/unlock') {
      return { status: 200, body: await unlockTalent(pool, me.userId, parse(raw).nodeId, at) };
    }
    if (path === 'POST /talents/reset') {
      parse(raw);
      return { status: 200, body: await resetTalents(pool, me.userId, at) };
    }
    const read = {
      'GET /lineup': () => views.lineupView(pool, me.userId, at),
      'GET /league': () => views.leagueView(pool, me.userId, at),
      'GET /cup': () => views.cupView(pool, me.userId, at),
      'GET /ulc': () => views.ulcView(pool, me.userId, at),
      'GET /competitions': () => views.competitionsSummary(pool, me.userId, at),
      'GET /results': async () => ({ results: await views.resultsView(pool, me.userId) }),
    }[path];
    if (read) return { status: 200, body: await read() };
    if (path === 'GET /me') {
      const { rows } = await pool.query(
        `SELECT u.id, u.username, u.level, u.current_xp, u.streak_count, u.freezes_earned, u.freezes_bought,
                c.club_balance_cash AS cr, c.fans, c.continent, c.current_division
           FROM users u JOIN clubs c ON c.user_id = u.id WHERE u.id = $1`, [me.userId]);
      const home = await views.homeStatus(pool, me.userId, at);
      return { status: 200, body: { ...rows[0], ...home, talentPoints: await talentPoints(pool, me.userId) } };
    }
    throw new HttpError(404, 'NOT_FOUND');
  }

  return http.createServer(async (req, res) => {
    let out;
    try {
      out = await route(req, await readBody(req, bodySizeLimit(req)));
    } catch (err) {
      if (!(err instanceof HttpError)) console.error(err);
      out = err instanceof HttpError
        ? { status: err.status, body: { error: err.code } }
        : { status: 500, body: { error: 'INTERNAL' } };
    }
    const text = JSON.stringify(out.body);
    // Long answers, such as a whole match, travel compressed
    if (text.length > 20000 && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '')) {
      zlib.gzip(text, (err, packed) => {
        res.writeHead(out.status, { 'content-type': 'application/json', ...(!err && { 'content-encoding': 'gzip' }) });
        res.end(err ? text : packed);
      });
      return;
    }
    res.writeHead(out.status, { 'content-type': 'application/json' });
    res.end(text);
  });
}

module.exports = { createApp };
