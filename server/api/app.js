'use strict';
const http = require('node:http');
const auth = require('../src/auth');
const admin = require('../src/admin');
const { claimDaily } = require('../src/claims');
const { getSquad, getSquadLimit, releasePlayer } = require('../src/squad');
const tasks = require('../src/tasks');
const scouting = require('../src/scouting');
const playerProfiles = require('../src/playerProfiles');
const market = require('../src/market');
const views = require('../src/views');
const { talentPoints } = require('../src/progression');
const { HttpError } = require('../src/db');

function readBody(req) {
  const isClubSettingsUpdate = req.method === 'PUT'
    && new URL(req.url, 'http://localhost').pathname === '/settings/club';
  const maxBytes = isClubSettingsUpdate ? 800000 : 10000;
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > maxBytes) return reject(new HttpError(413, 'TOO_LARGE'));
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
      return { status: 200, body: await admin.searchPlayers(pool, query) };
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
    if (path === 'GET /fixtures') {
      const { rows } = await pool.query(
        `SELECT f.id, f.competition, f.matchday, f.kickoff_utc, f.status, h.name AS home, a.name AS away,
                CASE WHEN h.user_id=$1 THEN 'home' ELSE 'away' END AS side
           FROM fixtures f JOIN clubs h ON h.id=f.home_club_id JOIN clubs a ON a.id=f.away_club_id
          WHERE (h.user_id=$1 OR a.user_id=$1) AND f.status IN ('SCHEDULED','LIVE') ORDER BY f.kickoff_utc LIMIT 10`, [me.userId]);
      return { status: 200, body: { fixtures: rows } };
    }
    if (path === 'GET /squad') {
      await tasks.settleTasks(pool, me.userId, at);
      const { staff } = await getSquad(pool, me.userId);
      return {
        status: 200,
        body: { players: await views.squadView(pool, me.userId, at), staff, squadLimit: await getSquadLimit(pool, me.userId) },
      };
    }
    if (path === 'GET /market') return { status: 200, body: await market.marketView(pool, me.userId, at) };
    if (path === 'GET /market/offers') return { status: 200, body: await market.offersView(pool, me.userId) };
    const offer = /^POST \/market\/players\/([0-9a-f-]{36})\/offers$/i.exec(path);
    if (offer) {
      const { amountCr } = parse(raw);
      const result = await market.submitOffer(pool, me.userId, offer[1], amountCr, at);
      return { status: result.status === 'PENDING' ? 202 : 200, body: result };
    }
    const withdraw = /^DELETE \/market\/offers\/(\d+)$/.exec(path);
    if (withdraw) return { status: 200, body: await market.withdrawOffer(pool, me.userId, withdraw[1], at) };
    const accept = /^POST \/market\/offers\/(\d+)\/accept$/.exec(path);
    if (accept) return { status: 200, body: await market.acceptOffer(pool, me.userId, accept[1], at) };
    if (path === 'GET /players') {
      return { status: 200, body: await playerProfiles.listPlayers(pool, me.userId, at) };
    }
    const profile = /^GET \/players\/([0-9a-f-]{36})$/i.exec(path);
    if (profile) return { status: 200, body: await playerProfiles.playerProfile(pool, me.userId, profile[1], at) };
    const release = /^DELETE \/players\/([0-9a-f-]{36})$/i.exec(path);
    if (release) return { status: 200, body: await releasePlayer(pool, me.userId, release[1]) };
    if (path === 'GET /tasks') return { status: 200, body: await tasks.getTasks(pool, me.userId, at) };
    if (path === 'GET /missions') return { status: 200, body: await tasks.missionProgress(pool, me.userId, at) };
    if (path === 'POST /scouting') {
      return { status: 202, body: await scouting.startScoutJob(pool, me.userId, parse(raw).playerId, at) };
    }
    if (path === 'GET /scouting/reports') {
      return { status: 200, body: await scouting.reports(pool, me.userId, at) };
    }
    const report = /^GET \/scouting\/reports\/(\d+)$/.exec(path);
    if (report) return { status: 200, body: await scouting.report(pool, me.userId, report[1], at) };
    const playerTask = /^POST \/players\/([0-9a-f-]{36})\/tasks$/i.exec(path);
    if (playerTask) {
      const body = parse(raw);
      return { status: 202, body: await tasks.startTask(pool, me.userId, playerTask[1], body.task, body.attribute, at) };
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
      out = await route(req, await readBody(req));
    } catch (err) {
      if (!(err instanceof HttpError)) console.error(err);
      out = err instanceof HttpError
        ? { status: err.status, body: { error: err.code } }
        : { status: 500, body: { error: 'INTERNAL' } };
    }
    res.writeHead(out.status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(out.body));
  });
}

module.exports = { createApp };
