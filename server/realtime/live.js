'use strict';
// Real-time match host. Run ONE instance: viewers must reach the process that owns the match.
const crypto = require('node:crypto');
const { config } = require('../../shared/rules');
const { createMatch } = require('../../engine/match');
const { assistantsOf } = require('../../engine/assistant');
const { transaction } = require('../src/db');
const { authenticate } = require('../src/auth');
const { drawCupRound } = require('../src/schedule');
const { advanceUlc } = require('../src/ulc');
const { rollover } = require('../src/season');
const { botTrades } = require('../src/transfers');
const { specialAuctions, settleDue, botBids, botAuctions } = require('../src/auctions');
const { payWages } = require('../src/wages');
const { dailyTalks } = require('../src/talks');
const { runCups, advanceCup, cupIdOf } = require('../src/cups');
const { pairUp, settleSeasons } = require('../src/ranked');
const { drawWorldCup } = require('../src/worldCup');
const { announce } = require('../src/discord');
const { recoverEnergy } = require('../src/energy');
const runner = require('../src/runner');
const { clubSongs } = require('../src/songs');
const { numbersOf } = require('../src/numbers');
const { groundOf } = require('../src/ground');
const { PRIVATE } = require('../src/watch');
const { noWaiting } = require('../src/progression');
const ws = require('./ws');

const HZ = config.match.tickHz;
const FRAME_EVERY = Math.round(HZ / config.live.framesPerSecond);
const DATA_HUB_EVERY = HZ * 5;
const RESHAPED = new Set(['FORMATION', 'SWAP', 'MOVE', 'SUBSTITUTION', 'RED_CARD', 'LINEUP_CHANGE', 'ROLE', 'JOB', 'TEAM', 'COVER', 'MARK']); // where your players stand has changed
const round = (v) => Math.round(v * 10) / 10;

function createLive({ pool, lobbySeconds = config.live.lobbySeconds, introSeconds = config.live.introSeconds, now = () => new Date(), owner = crypto.randomUUID(), log = console.error }) {
  const matches = new Map(); // fixture id -> live state
  const retryAfter = new Map(); // fixture id -> time, for fixtures that failed to start
  const lease = () => ({ owner, until: new Date(now().getTime() + config.live.leaseSeconds * 1000) });

  function host(fixture, setup, startedAt) {
    const m = {
      fixture, setup, startedAt, engine: createMatch(setup, { view: true }), helpers: assistantsOf(setup), seen: 0, public: [], viewers: new Map(),
      frame: null, dataHub: null, sent: { STRATEGY: { home: 0, away: 0 } }, commands: { home: 0, away: 0 },
      ready: { home: false, away: false }, bots: { home: true, away: true }, lobbyEnds: null,
      pace: { home: null, away: null }, holds: new Map(), heldMs: 0, fast: false, watchUntil: 0, last: null, debug: new Set(), logs: Promise.resolve(),
      score: { home: 0, away: 0 }, done: false, saving: null, known: 0,
    };
    matches.set(String(fixture.id), m);
    return m;
  }

  const visibleTo = (event, side) => !PRIVATE.has(event.type) || event.side === side;

  // Releases events and positions. No event is released during a VAR check, so the verdict is not spoiled.
  function publish(m) {
    const snap = m.engine.snapshot();
    const reviewing = snap.phase === 'VAR_CHECK';
    const fresh = m.engine.eventsFrom(m.seen);
    // While reviewing, everything after the latest VAR_CHECK stays held, on this call and later ones
    const held = reviewing ? m.engine.eventsFrom(0).findLastIndex((e) => e.type === 'VAR_CHECK') + 1 : Infinity;
    const release = [];
    for (const e of fresh) {
      if (e.seq >= held) break;
      const { detail, ...rest } = e;
      release.push(e.type === 'VAR_CHECK' ? { ...rest, detail: { kind: detail.kind, way: detail.way, ticks: detail.ticks } } : e);
      m.seen += 1;
    }
    for (const e of release) {
      if (e.type === 'GOAL') m.score[e.side] += 1;
      if (e.type === 'GOAL_DISALLOWED') m.score[e.side] -= 1;
      m.public.push(e);
      for (const [conn, side] of m.viewers) if (visibleTo(e, side)) conn.send({ type: 'EVENT', fixtureId: String(m.fixture.id), event: e });
      if (RESHAPED.has(e.type)) for (const [conn, side] of m.viewers) if (side === e.side) conn.send({ type: 'SHAPE', fixtureId: String(m.fixture.id), shape: m.engine.shape(side) });
    }
    // During a check they walk about and wait. That says nothing about the verdict, but a new moment would.
    {
      m.frame = {
        tick: snap.tick, ball: { x: round(snap.ball.x), y: round(snap.ball.y), z: round(snap.ball.z) },
        players: snap.players.map((p) => ({ id: p.id, side: p.side, x: round(p.x), y: round(p.y) })), moment: reviewing ? m.frame?.moment ?? null : snap.moment, dead: snap.dead, target: reviewing ? null : snap.target,
      };
    }
    // Held during a VAR check too: its goals and ratings would give the verdict away
    const dataHubUpdated = (snap.tick % DATA_HUB_EVERY === 0 && !reviewing) || m.done;
    if (dataHubUpdated) m.dataHub = m.engine.dataHub();
    const msg = {
      type: 'FRAME', ...(m.fast && { fast: true }), fixtureId: String(m.fixture.id), ...m.frame, phase: snap.phase, minute: snap.minute, score: { ...m.score },
      ...(dataHubUpdated && { dataHub: m.dataHub }),
    };
    for (const conn of m.viewers.keys()) conn.send(m.debug.has(conn) ? { ...msg, debug: m.engine.debug() } : msg);
  }

  // Before kick-off each manager has a few seconds to set his team. When everyone is ready, or the time is up,
  // both clubs are presented and then the clock starts.
  const lobbyOf = (m) => {
    const left = (at) => Math.max(0, at - now());
    return m.lobbyEnds === null || m.engine.snapshot().tick > 0 || left(m.startedAt) === 0 ? null
      : { setMs: left(m.lobbyEnds), startMs: left(m.startedAt), ready: m.ready, bots: m.bots };
  };
  const tellLobby = (m) => { const lobby = lobbyOf(m); for (const conn of m.viewers.keys()) conn.send({ type: 'LOBBY', fixtureId: String(m.fixture.id), lobby }); };
  function setReady(m, side) {
    if (!side || !lobbyOf(m)) return;
    m.ready[side] = true;
    if (['home', 'away'].every((s) => m.ready[s] || m.bots[s]) && m.lobbyEnds > now()) {
      m.lobbyEnds = now();
      m.startedAt = new Date(now().getTime() + introSeconds * 1000);
      pool.query('UPDATE matches SET started_at_utc=$2 WHERE fixture_id=$1', [m.fixture.id, m.startedAt.toISOString()])
        .catch((err) => log(`kick-off time not saved: ${err.message}`));
    }
    tellLobby(m);
  }

  const managers = (m) => [...m.viewers].filter(([, side]) => side);
  // While a manager has a panel open against a bot, the match waits for him. Against another person it never
  // stops, but it does not rush on either.
  const held = (m) => m.holds.size > 0 && m.heldMs < config.live.holdSeconds * 1000 && ['home', 'away'].some((s) => m.bots[s]);
  // Quiet play may run fast, if every manager who is watching wants to see the highlights only
  const mayRush = (m) => { const people = managers(m); return people.length > 0 && !m.holds.size && people.every(([, side]) => m.pace[side] === 'KEY') && !lobbyOf(m); };
  const shift = (m, ms) => { m.startedAt = new Date(m.startedAt.getTime() + ms); };

  // Steps the engine up to where the wall clock says it should be.
  function advance(m) {
    const at = now().getTime(), gone = m.last === null ? 0 : Math.min(1000, Math.max(0, at - m.last));
    m.last = at;
    if (held(m) && m.engine.snapshot().tick > 0) { shift(m, gone); m.heldMs += gone; return; }
    run(m);
    // The quiet part: many steps at once, until something happens. The start moves back by what was skipped.
    let extra = mayRush(m) ? Math.round(gone / 1000 * HZ * (config.live.fast - 1)) : 0;
    const was = m.fast;
    m.fast = extra > 0 && quiet(m);
    if (was !== m.fast) publish(m);
    while (extra-- > 0 && !m.done && quiet(m)) { shift(m, -1000 / HZ); run(m); }
    if (m.fast && !quiet(m)) { m.fast = false; publish(m); }
  }
  function quiet(m) {
    const { tick } = m.engine.snapshot();
    if (m.engine.highlight()) m.watchUntil = tick + config.live.highlightSeconds * HZ;
    return tick >= m.watchUntil;
  }
  function run(m) {
    const target = Math.floor((now() - m.startedAt) / 1000 * HZ);
    let tick = m.engine.snapshot().tick;
    while (!m.done && tick < target) {
      m.done = !m.engine.step();
      tick += 1;
      if (!m.done) for (const h of m.helpers) for (const c of h.ask(m.engine, tick)) logInput(m, h.side, m.engine.submit(h.side, c));
      // publish at the frame rate, and at once around new events so VAR holds apply
      const added = m.engine.eventsFrom(m.known).length;
      m.known += added;
      if (m.done || added || tick % (m.fast ? FRAME_EVERY * 15 : FRAME_EVERY) === 0) publish(m);
    }
  }

  async function finish(m) {
    const result = m.engine.result();
    const id = String(m.fixture.id);
    await m.logs;
    try {
      const saved = await transaction(pool, async (db) => {
        const row = (await db.query(
          `SELECT f.status, m.lease_owner FROM fixtures f JOIN matches m ON m.fixture_id=f.id WHERE f.id=$1 FOR UPDATE OF f`, [id])).rows[0];
        if (row?.status !== 'LIVE' || row.lease_owner !== owner) return false; // taken over elsewhere
        await runner.finishFixture(db, m.fixture, m.setup, result);
        return true;
      });
      if (saved) {
        const rewards = (await pool.query(
          `SELECT c.id AS club_id, r.match_cr, r.ticket_cr, r.prize_cr, r.jersey_cr, r.sponsor_cr, r.tv_cr, r.fans_gained, r.xp, r.attendance
             FROM match_rewards r JOIN clubs c ON c.id=r.club_id WHERE r.fixture_id=$1`, [id])).rows;
        for (const [conn, side] of m.viewers) {
          const clubId = side === 'home' ? m.fixture.home_club_id : side === 'away' ? m.fixture.away_club_id : null;
          conn.send({ type: 'FULL_TIME', fixtureId: id, score: result.score, penalties: result.penalties, winner: result.winner,
            rewards: rewards.find((r) => r.club_id === clubId) ?? null, dataHub: result.dataHub });
        }
        if (m.fixture.competition === 'LOC_CUP') await drawCupRound(pool, m.fixture.season_id, m.fixture.continent);
        if (m.fixture.competition === 'ULC') await advanceUlc(pool, m.fixture.season_id);
        if (m.fixture.cup_stage) await advanceCup(pool, await cupIdOf(pool, id), now());
      }
      matches.delete(id);
    } catch (err) {
      log(`saving fixture ${id} failed, will retry: ${err.message}`);
      m.saving = null;
    }
  }

  function pump() {
    for (const m of matches.values()) {
      advance(m);
      if (m.done && !m.saving) m.saving = finish(m);
    }
    return Promise.all([...matches.values()].map((m) => m.saving));
  }

  async function startDue() {
    const skip = () => [...retryAfter].filter(([, t]) => t > now().getTime()).map(([id]) => id);
    let started = 0;
    for (;;) {
      let fixture;
      try {
        const next = await transaction(pool, async (db) => {
          fixture = await runner.claimFixture(db, now(), skip());
          if (!fixture) return null;
          const people = (await db.query('SELECT id FROM clubs WHERE id IN ($1,$2) AND COALESCE(user_id, coach_user_id) IS NOT NULL', [fixture.home_club_id, fixture.away_club_id])).rows.map((r) => r.id);
          // A match between two bots needs no time to get ready
          const wait = people.length ? lobbySeconds : 0, intro = people.length && lobbySeconds ? introSeconds : 0;
          const lobbyEnds = new Date(now().getTime() + wait * 1000), startedAt = new Date(lobbyEnds.getTime() + intro * 1000);
          const setup = await runner.prepareFixture(db, fixture, startedAt, lease());
          await db.query("UPDATE fixtures SET status='LIVE' WHERE id=$1", [fixture.id]);
          return { setup, startedAt, lobbyEnds: wait ? lobbyEnds : null, people };
        });
        if (!next) return started;
        const m = host(fixture, next.setup, next.startedAt);
        m.lobbyEnds = next.lobbyEnds;
        m.bots = { home: !next.people.includes(fixture.home_club_id), away: !next.people.includes(fixture.away_club_id) };
        started += 1;
      } catch (err) {
        if (!fixture) throw err;
        log(`fixture ${fixture.id} could not start: ${err.message}`);
        retryAfter.set(String(fixture.id), now().getTime() + 60000);
      }
    }
  }

  // After a restart: rebuild LIVE matches whose lease ran out, from snapshot + input log.
  async function recover() {
    const rows = (await pool.query(
      `UPDATE matches m SET lease_owner=$1, lease_until_utc=$2 FROM fixtures f
        WHERE f.id=m.fixture_id AND f.status='LIVE' AND (m.lease_until_utc IS NULL OR m.lease_until_utc < $3)
        RETURNING m.fixture_id`, [owner, lease().until.toISOString(), now().toISOString()])).rows;
    for (const { fixture_id: id } of rows) {
      if (matches.has(String(id))) continue; // our own match after a stall: already hosted
      const fixture = (await pool.query(`SELECT ${runner.FIXTURE_COLUMNS} FROM fixtures f WHERE f.id=$1`, [id])).rows[0];
      const saved = (await pool.query('SELECT setup, started_at_utc, engine_version, config_version FROM matches WHERE fixture_id=$1', [id])).rows[0];
      if (saved.config_version !== config.version || saved.engine_version !== config.match.engineVersion) {
        // Rules changed under it: cannot replay, so it is played again from the start
        await transaction(pool, async (db) => {
          for (const t of ['match_inputs', 'match_lineups', 'matches']) await db.query(`DELETE FROM ${t} WHERE fixture_id=$1`, [id]);
          await db.query("UPDATE fixtures SET status='SCHEDULED' WHERE id=$1", [id]);
        });
        continue;
      }
      const m = host(fixture, saved.setup, saved.started_at_utc);
      const inputs = (await pool.query('SELECT tick, command FROM match_inputs WHERE fixture_id=$1 ORDER BY seq', [id])).rows;
      for (const { tick, command: { side, ...command } } of inputs) {
        // The assistant watches again, so it knows what it has already said; its orders are in the log
        while (m.engine.snapshot().tick < tick) { m.engine.step(); for (const h of m.helpers) h.ask(m.engine, m.engine.snapshot().tick); }
        m.engine.submit(side, command);
        m.commands[side] += 1;
      }
      advance(m);
    }
    return rows.length;
  }

  async function heartbeat() {
    for (const id of matches.keys()) {
      await pool.query('UPDATE matches SET lease_until_utc=$2, started_at_utc=$4 WHERE fixture_id=$1 AND lease_owner=$3', [id, lease().until.toISOString(), owner, matches.get(id).startedAt.toISOString()]);
    }
  }

  // Covers a crash between a cup result and the next draw
  async function ensureCupDraws() {
    const { rows } = await pool.query("SELECT DISTINCT season_id, continent FROM leagues");
    for (const r of rows) await drawCupRound(pool, r.season_id, r.continent);
  }

  // --- viewers -------------------------------------------------------------
  async function sideOf(m, userId) {
    // Your club, or the nation you coach
    const yours = (await pool.query('SELECT id FROM clubs WHERE user_id=$1 OR coach_user_id=$1', [userId])).rows.map((c) => c.id);
    if (yours.includes(m.fixture.home_club_id)) return 'home';
    return yours.includes(m.fixture.away_club_id) ? 'away' : null; // null = spectator
  }

  function command(m, side, cmd) {
    if (!side) return { type: 'ERROR', code: 'NOT_YOUR_MATCH' };
    if (m.done) return { type: 'ERROR', code: 'MATCH_OVER' };
    if (m.setup.fixedFormation && ['FORMATION', 'MOVE'].includes(cmd?.type)) return { type: 'ERROR', code: 'FIXED_FORMATION' };
    if (m.commands[side] >= config.live.maxCommandsPerSide) return { type: 'ERROR', code: 'TOO_MANY_COMMANDS' };
    advance(m); // stamp the input with the current server tick
    let entry;
    try {
      // Copy only known fields into the log
      const clean = cmd?.type === 'SUB' || cmd?.type === 'SWAP' ? { type: cmd.type, out: String(cmd.out), in: String(cmd.in) }
        : cmd?.type === 'TEAM' ? { type: 'TEAM', key: String(cmd.key), value: cmd.value }
        : ['PLAYER_ORDER', 'ROLE', 'JOB', 'MOVE', 'MARK'].includes(cmd?.type) ? { type: cmd.type, player: String(cmd.player), value: cmd.value } : { type: cmd?.type, value: cmd?.value };
      entry = m.engine.submit(side, clean);
    } catch {
      return { type: 'ERROR', code: 'BAD_COMMAND' };
    }
    m.commands[side] += 1;
    let refused = null;
    if (lobbyOf(m)) {
      const before = m.engine.eventsFrom(0).length;
      m.engine.settle();
      refused = m.engine.eventsFrom(before).find((e) => e.type === 'INPUT_REJECTED')?.detail.reason ?? null; // the match shows its news only after kick-off
      for (const [conn, s] of m.viewers) if (s === side) conn.send({ type: 'SHAPE', fixtureId: String(m.fixture.id), shape: m.engine.shape(side) });
    }
    logInput(m, side, entry);
    return refused ? { type: 'ERROR', code: refused } : { type: 'ACCEPTED', seq: entry.seq, tick: entry.tick };
  }

  function logInput(m, side, entry) {
    const clubId = side === 'home' ? m.fixture.home_club_id : m.fixture.away_club_id;
    // One after the other, and all of them before the result is saved, so the two never lock each other out
    m.logs = m.logs.then(() => pool.query(
      `INSERT INTO match_inputs(fixture_id, seq, tick, club_id, command) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`,
      [m.fixture.id, entry.seq, entry.tick, clubId, JSON.stringify({ side, ...entry.command })]))
      .catch((err) => log(`input log failed: ${err.message}`)); // written again at full time
  }

  // What the clock does: it waits, or quiet play runs fast, or neither because the other manager wants to see it all
  const tellHeld = (m) => { for (const [conn, side] of m.viewers) if (side) conn.send({ type: 'CLOCK', fixtureId: String(m.fixture.id), held: held(m), pace: m.pace[side] ?? 'FULL', alone: ['home', 'away'].some((s) => m.bots[s]), rush: managers(m).every(([, s]) => m.pace[s] === 'KEY') }); };

  function onConnection(conn) {
    let userId = null, busy = Promise.resolve(), queued = 0, windowStart = 0, inWindow = 0;
    const watching = new Set();
    const authTimer = setTimeout(() => conn.close(1008), 5000);
    const handle = async (text) => {
      const msg = JSON.parse(text);
      if (!userId) {
        if (msg.type !== 'AUTH') return conn.close(1008);
        ({ userId } = await authenticate(pool, `Bearer ${msg.token}`, now()));
        clearTimeout(authTimer);
        return conn.send({ type: 'AUTHED' });
      }
      const m = matches.get(String(msg.fixtureId));
      if (!m) return conn.send({ type: 'ERROR', code: 'NOT_LIVE' });
      const side = await sideOf(m, userId);
      if (msg.type === 'READY') return setReady(m, side);
      if (msg.type === 'PACE') { if (side) m.pace[side] = msg.value === 'KEY' ? 'KEY' : 'FULL'; return tellHeld(m); }
      if (msg.type === 'HOLD') { if (side && msg.on === true) m.holds.set(conn, side); else m.holds.delete(conn); return tellHeld(m); }
      if (msg.type === 'DEBUG') { if (msg.on === true && await noWaiting(pool, userId)) m.debug.add(conn); else m.debug.delete(conn); return undefined; }
      if (msg.type === 'COMMAND') return conn.send(command(m, side, msg.command));
      if (msg.type !== 'SUBSCRIBE') return conn.send({ type: 'ERROR', code: 'BAD_MESSAGE' });
      advance(m);
      m.viewers.set(conn, side);
      watching.add(m);
      const numbers = await numbersOf(pool, [m.fixture.home_club_id, m.fixture.away_club_id]);
      const names = (team) => [...team.starters, ...team.bench].map((p, i) => (
        { id: p.id, name: p.name, position: p.position, starter: i < team.starters.length, number: numbers.get(p.id) ?? null }));
      const clubs = (await pool.query('SELECT id, name FROM clubs WHERE id IN ($1,$2)', [m.fixture.home_club_id, m.fixture.away_club_id])).rows;
      const clubName = (id) => clubs.find((c) => c.id === id).name;
      const [homeSong, awaySong] = await clubSongs(pool, [m.fixture.home_club_id, m.fixture.away_club_id]);
      return conn.send({
        type: 'JOINED', competition: m.fixture.competition, lobby: lobbyOf(m), fixtureId: String(m.fixture.id), yourSide: side,
        clubs: { home: clubName(m.fixture.home_club_id), away: clubName(m.fixture.away_club_id) }, songs: { home: homeSong, away: awaySong },
        ground: await groundOf(pool, m.fixture.home_club_id, m.fixture.id), weather: m.setup.weather ?? 'CLEAR', tester: !!side && await noWaiting(pool, userId), shape: side ? m.engine.shape(side) : null,
        lineups: { home: names(m.setup.home), away: names(m.setup.away) },
        score: m.score, frame: m.frame, dataHub: m.dataHub ?? m.engine.dataHub(),
        events: m.public.filter((e) => visibleTo(e, side)),
      });
    };
    conn.on('message', (text) => {
      const t = Date.now();
      if (t - windowStart > 1000) { windowStart = t; inWindow = 0; }
      if (++inWindow > 10 || queued > 20) return conn.close(1008); // flooding
      queued += 1;
      busy = busy.then(() => handle(text)).catch(() => conn.close(1008)).finally(() => { queued -= 1; });
      return undefined;
    });
    conn.on('close', () => { clearTimeout(authTimer); for (const m of watching) { m.viewers.delete(conn); m.holds.delete(conn); m.debug.delete(conn); } });
  }

  const conns = new Set();
  function attach(server) {
    server.on('upgrade', (req, socket) => {
      if (req.url !== '/live') return socket.destroy();
      const conn = ws.accept(req, socket);
      if (!conn) return undefined;
      conns.add(conn);
      conn.on('close', () => conns.delete(conn));
      return onConnection(conn);
    });
  }

  const timers = [];
  async function start() {
    await recover();
    await ensureCupDraws();
    const every = (ms, fn) => {
      let running = false;
      timers.push(setInterval(async () => {
        if (running) return;
        running = true;
        try { await fn(); } catch (err) { log(err.message); }
        running = false;
      }, ms));
    };
    every(1000 / HZ, () => { pump(); });
    every(1000, async () => { await startDue(); });
    every(2000, async () => { await pairUp(pool, now()); });
    every(config.auctions.tickSeconds * 1000, async () => { await settleDue(pool, now()); await botBids(pool, now()); });
    every(5000, async () => { await heartbeat(); await recover(); });
    every(60000, async () => { await ensureCupDraws(); await rollover(pool, now()); await recoverEnergy(pool, now().toISOString().slice(0, 10)); await botTrades(pool, now()); await botAuctions(pool, now()); await specialAuctions(pool, now()); await payWages(pool, now()); await dailyTalks(pool, now()); await drawWorldCup(pool, now()); await runCups(pool, now()); await settleSeasons(pool, now()); await announce(pool, { now: now(), log }); });
    every(30000, () => { for (const c of conns) c.ping(); });
  }
  function stop() {
    timers.splice(0).forEach(clearInterval);
    for (const c of conns) c.close(1001);
  }

  return { attach, start, stop, startDue, pump, recover, heartbeat, matches };
}

module.exports = { createLive };
