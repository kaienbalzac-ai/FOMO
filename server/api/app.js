'use strict';
const http = require('node:http');
const auth = require('../src/auth');
const { claimDaily } = require('../src/claims');
const { getSquad } = require('../src/squad');
const views = require('../src/views');
const { talentPoints } = require('../src/progression');
const { HttpError } = require('../src/db');

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > 10000) return reject(new HttpError(413, 'TOO_LARGE'));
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
    const path = `${req.method} ${req.url}`;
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
      const { staff } = await getSquad(pool, me.userId);
      return { status: 200, body: { players: await views.squadView(pool, me.userId, at), staff } };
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
