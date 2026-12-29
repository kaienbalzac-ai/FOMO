'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../server/api/app');
const { createLive } = require('../server/realtime/live');
const { createSeason } = require('../server/src/schedule');
const { replayFixture, runDue } = require('../server/src/runner');
const { seedClub } = require('../server/src/squad');
const { config } = require('../shared/rules');
const { createTestPool } = require('./support/pool');

// Own season in 2028 and SOUTH_AMERICA clubs, so other test files are not affected.
const KICKOFF = new Date('2028-01-01T20:30:00Z');
let clock = new Date(KICKOFF);
let pool, server, base, wsUrl, live, home, away, seasonId;
const q = async (sql, p) => (await pool.query(sql, p)).rows;
const at = (seconds) => { clock = new Date(KICKOFF.getTime() + seconds * 1000); };

async function register(name) {
  const res = await fetch(`${base}/auth/register`, {
    method: 'POST', body: JSON.stringify({ username: name, password: 'correct horse', clubName: `${name} FC`, continent: 'SOUTH_AMERICA' }),
  });
  const body = await res.json();
  const [club] = await q('SELECT id FROM clubs WHERE user_id=$1', [body.userId]);
  return { ...body, clubId: club.id };
}

function client(token) {
  const sock = new WebSocket(wsUrl), inbox = [], waiting = [];
  sock.onmessage = (e) => {
    const msg = JSON.parse(e.data);
    inbox.push(msg);
    for (const w of [...waiting]) if (w.match(msg)) { waiting.splice(waiting.indexOf(w), 1); w.resolve(msg); }
  };
  const next = (type) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`no ${type}`)), 5000);
    waiting.push({ match: (m) => m.type === type, resolve: (m) => { clearTimeout(timer); resolve(m); } });
  });
  const send = (m) => sock.send(JSON.stringify(m));
  const ready = new Promise((resolve) => { sock.onopen = () => resolve(); }).then(() => {
    const p = next('AUTHED');
    send({ type: 'AUTH', token });
    return p;
  });
  return { sock, inbox, next, send, ready, ask: (m, type) => { const p = next(type); send(m); return p; } };
}

async function fixture(competition, homeId, awayId, matchday, kickoff, leagueId = null) {
  const [f] = await q(
    `INSERT INTO fixtures(season_id, competition, league_id, matchday, home_club_id, away_club_id, kickoff_utc)
     VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`, [seasonId, competition, leagueId, matchday, homeId, awayId, kickoff.toISOString()]);
  return String(f.id);
}
let leagueId;

test.before(async () => {
  pool = createTestPool();
  server = createApp({ pool, now: () => new Date('2028-01-01T00:00:00Z') });
  live = createLive({ pool, lobbySeconds: 0, now: () => clock, log: () => {} });
  live.attach(server);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  wsUrl = `${base.replace('http', 'ws')}/live`;
  home = await register('live_home');
  away = await register('live_away');
  seasonId = await createSeason(pool, 2028, 1);
  [{ id: leagueId }] = await q("INSERT INTO leagues(season_id, continent, division, group_no) VALUES ($1,'SOUTH_AMERICA','DIV_TERRA',1) RETURNING id", [seasonId]);
  for (const [i, u] of [home, away].entries()) {
    await q("INSERT INTO league_entries(league_id, season_id, continent, club_id, slot) VALUES ($1,$2,'SOUTH_AMERICA',$3,$4)", [leagueId, seasonId, u.clubId, i + 1]);
  }
});
test.after(async () => { live.stop(); server.close(); await pool.end(); });

let id, inputsSent;

test('live match: starts at kickoff, streams frames, takes commands from the owner only', async () => {
  id = await fixture('LEAGUE', home.clubId, away.clubId, 1, KICKOFF, leagueId);
  at(-1);
  assert.strictEqual(await live.startDue(), 0);
  at(0);
  assert.strictEqual(await live.startDue(), 1);
  assert.strictEqual((await q('SELECT status FROM fixtures WHERE id=$1', [id]))[0].status, 'LIVE');

  const watcher = await register('live_watcher');
  const [h, a, w] = [client(home.token), client(away.token), client(watcher.token)];
  await Promise.all([h.ready, a.ready, w.ready]);
  const joined = await h.ask({ type: 'SUBSCRIBE', fixtureId: id }, 'JOINED');
  assert.ok(joined.clubs.home && joined.clubs.away, 'club names for the live screen');
  assert.strictEqual(joined.yourSide, 'home');
  assert.doesNotMatch(JSON.stringify(joined), /attributes|consistency|dirtiness|seed|morale/);
  await a.ask({ type: 'SUBSCRIBE', fixtureId: id }, 'JOINED');
  await w.ask({ type: 'SUBSCRIBE', fixtureId: id }, 'JOINED');

  const frame = h.next('FRAME');
  at(60);
  await live.pump();
  assert.ok((await frame).tick > 0);

  assert.strictEqual((await w.ask({ type: 'COMMAND', fixtureId: id, command: { type: 'STRATEGY', value: 'OVERLOAD' } }, 'ERROR')).code, 'NOT_YOUR_MATCH');
  assert.strictEqual((await h.ask({ type: 'COMMAND', fixtureId: id, command: { type: 'PAUSE' } }, 'ERROR')).code, 'BAD_COMMAND');
  assert.strictEqual((await h.ask({ type: 'COMMAND', fixtureId: id, command: { type: 'MENTALITY', value: 'PANIC' } }, 'ERROR')).code, 'BAD_COMMAND');
  const ok = await h.ask({ type: 'COMMAND', fixtureId: id, command: { type: 'STRATEGY', value: 'ATTACKING', side: 'away' } }, 'ACCEPTED');
  assert.strictEqual(ok.tick, 60 * config.match.tickHz); // stamped by the server
  await h.ask({ type: 'COMMAND', fixtureId: id, command: { type: 'MENTALITY', value: 'VERY_ATTACKING' } }, 'ACCEPTED');
  await a.ask({ type: 'COMMAND', fixtureId: id, command: { type: 'TWEAK', value: 'DISRUPT' } }, 'ACCEPTED');
  await h.ask({ type: 'COMMAND', fixtureId: id, command: { type: 'TWEAK', value: 'PRESS_AGGRESSIVELY' } }, 'ACCEPTED');
  const mine = joined.lineups.home;
  // outfield for outfield: the bench order varies, and a keeper swap would be rejected
  const onPitch = new Set(live.matches.get(id).engine.snapshot().players.map((p) => p.id));
  const out = mine.find((p) => p.starter && p.position !== 'GK' && onPitch.has(p.id));
  const on = mine.find((p) => !p.starter && p.position !== 'GK');
  await h.ask({ type: 'COMMAND', fixtureId: id, command: { type: 'SUB', out: out.id, in: on.id } }, 'ACCEPTED');
  inputsSent = 5;
  // events are held back during a VAR check, so run on until it is over
  let second = 62;
  do { at(second++); await live.pump(); } while (live.matches.get(id).engine.snapshot().phase === 'VAR_CHECK');
  await a.ask({ type: 'SUBSCRIBE', fixtureId: id }, 'JOINED'); // round trip, so earlier messages have arrived
  const seen = (c, type, side) => c.inbox.some((m) => m.type === 'EVENT' && m.event.type === type && m.event.side === side);
  assert.ok(seen(a, 'SUBSTITUTION', 'home'));
  assert.ok(!seen(a, 'STRATEGY', 'home'), 'opponent tactics stay private');
  assert.ok(!seen(a, 'MENTALITY', 'home'), 'opponent mentality stays private');
  [h, a, w].forEach((c) => c.sock.close());
});

test('restart mid-match: the match is rebuilt from the log, finishes once and pays rewards', async () => {
  const before = live.matches.get(id).engine.snapshot();
  await live.heartbeat();
  live.matches.clear(); // the process "dies"
  const second = createLive({ pool, lobbySeconds: 0, now: () => clock, log: () => {} });
  assert.strictEqual(await second.recover(), 0, 'lease still held');
  at(62 + config.live.leaseSeconds + 1);
  assert.strictEqual(await second.recover(), 1);
  assert.ok(second.matches.get(id).engine.snapshot().tick > before.tick);

  const start = await q('SELECT club_balance_cash::text AS cr FROM clubs WHERE id IN ($1,$2)', [home.clubId, away.clubId]);
  assert.strictEqual(start.length, 2);
  at(600);
  await second.pump();
  assert.strictEqual(second.matches.size, 0);

  const [m] = await q('SELECT f.status, m.home_goals, m.away_goals FROM fixtures f JOIN matches m ON m.fixture_id=f.id WHERE f.id=$1', [id]);
  assert.strictEqual(m.status, 'FINISHED');
  const replayed = await replayFixture(pool, id);
  assert.deepStrictEqual(replayed.score, { home: m.home_goals, away: m.away_goals });
  assert.strictEqual(replayed.inputs.length, inputsSent);
  const events = await q('SELECT tick, event_type FROM match_events WHERE fixture_id=$1 ORDER BY seq', [id]);
  assert.deepStrictEqual(events.map((e) => [e.tick, e.event_type]), replayed.events.map((e) => [e.tick, e.type]));

  const diff = m.home_goals - m.away_goals;
  for (const [user, sign, isHome] of [[home, 1, true], [away, -1, false]]) {
    const outcome = diff * sign > 0 ? 'win' : diff * sign < 0 ? 'loss' : 'draw';
    const [{ jersey, sponsor, tv, ticket_cr: tickets, ...r }] = await q('SELECT match_cr::int AS match_cr, ticket_cr::int AS ticket_cr, jersey_cr::int AS jersey, sponsor_cr::int AS sponsor, tv_cr::int AS tv, xp FROM match_rewards WHERE fixture_id=$1 AND club_id=$2', [id, user.clubId]);
    assert.deepStrictEqual(r, {
      match_cr: config.pyramid.divisions.at(-1).matchCr[outcome],
      xp: { win: 250, draw: 150, loss: 80 }[outcome],
    });
    // About 70% of 5,000 seats at 15 CR, a little different every match
    if (isHome) assert.ok(tickets > 3300 * 15 && tickets < 3700 * 15); else assert.strictEqual(tickets, 0);
    const [u] = await q(`SELECT u.current_xp + (u.level-1)*250 AS xp, c.club_balance_cash::int AS cr FROM users u JOIN clubs c ON c.user_id=u.id WHERE u.id=$1`, [user.userId]);
    assert.deepStrictEqual(u, { xp: r.xp, cr: 1000000 + r.match_cr + tickets + jersey + sponsor + tv });
  }
});

test('the assistant plays for an absent manager, also across a restart, and the match replays', async () => {
  await q("UPDATE clubs SET assistant_text=$2 WHERE id=$1", [home.clubId, 'After minute 10, defend\nAfter minute 30, attack\nAfter minute 60, play 4-4-2\nAfter minute 75, press']);
  const kick = new Date('2028-01-20T12:00:00Z');
  const fx = await fixture('LEAGUE', away.clubId, home.clubId, 9, kick, leagueId);
  const go = (s) => { clock = new Date(kick.getTime() + s * 1000); };
  go(0);
  const first = createLive({ pool, lobbySeconds: 0, now: () => clock, log: () => {} });
  await first.startDue(); go(150); await first.pump(); await first.heartbeat();
  await new Promise((r) => setTimeout(r, 100));
  first.matches.clear();
  const again = createLive({ pool, lobbySeconds: 0, now: () => clock, log: () => {} });
  go(152 + config.live.leaseSeconds); await again.recover();
  go(700); await again.pump();
  const result = await replayFixture(pool, fx);
  const told = result.inputs.map((i) => [i.side, i.command.by, i.command.type, i.command.value]);
  assert.deepStrictEqual(told.map((t) => t.slice(0, 3)), [['away', 'AI', 'STRATEGY'], ['away', 'AI', 'STRATEGY'], ['away', 'AI', 'FORMATION'], ['away', 'AI', 'TWEAK']], 'each order once');
  const [m] = await q('SELECT home_goals, away_goals FROM matches WHERE fixture_id=$1', [fx]);
  assert.deepStrictEqual(result.score, { home: m.home_goals, away: m.away_goals });
  assert.strictEqual((await q('SELECT assistant_matches AS n FROM clubs WHERE id=$1', [home.clubId]))[0].n, 9);
  await q('UPDATE clubs SET assistant_text=NULL WHERE id=$1', [home.clubId]);
});

test('LoC final pays prizes, shares the gate and has a winner', async () => {
  const bot = (await q("INSERT INTO clubs(name, continent) VALUES ('Cup Bot','SOUTH_AMERICA') RETURNING id"))[0].id;
  await seedClub(pool, bot);
  // Two entrants in the league, so the only cup round is the final (matchday 26)
  const cup = await fixture('LOC_CUP', home.clubId, away.clubId, 26, new Date('2028-01-26T22:30:00Z'));
  assert.deepStrictEqual((await runDue(pool, new Date('2028-01-27T00:00:00Z'))).failed, []);
  const rows = await q('SELECT prize_cr::int AS prize, ticket_cr::int AS tickets, xp FROM match_rewards WHERE fixture_id=$1 ORDER BY prize_cr', [cup]);
  assert.deepStrictEqual(rows.map((r) => [r.prize, r.xp]), [[1500000, 300], [3000000, 300]]);
  assert.strictEqual(rows[0].tickets, rows[1].tickets);
  assert.ok(rows[0].tickets > 20000);
});

test('during a VAR check the verdict is not sent to viewers', async () => {
  const saved = structuredClone(config.var.triggers);
  for (const k of Object.keys(config.var.triggers)) config.var.triggers[k] = { review: 1, overturn: 1 };
  try {
    let reviews = 0;
    for (let n = 0; n < 6 && !reviews; n++) {
      const start = new Date(Date.UTC(2028, 0, 28, 1 + n));
      const f = await fixture('QUICK', home.clubId, away.clubId, 28, start);
      clock = start;
      assert.strictEqual(await live.startDue(), 1);
      const c = client(home.token);
      await c.ready;
      await c.ask({ type: 'SUBSCRIBE', fixtureId: f }, 'JOINED');
      const m = live.matches.get(f);
      for (let s = 1; s <= 600 && live.matches.has(f); s++) {
        clock = new Date(start.getTime() + s * 1000);
        await live.pump();
        if (m.engine.snapshot().phase === 'VAR_CHECK') {
          assert.strictEqual(m.public.at(-1).type, 'VAR_CHECK', 'nothing after the check is released yet');
          assert.ok(!('overturned' in m.public.at(-1).detail));
          reviews++;
        }
      }
      c.sock.close();
    }
    assert.ok(reviews > 0, 'no VAR check happened');
  } finally { Object.assign(config.var.triggers, saved); }
});

test('real timers: the server clock drives the match at 20 ticks a second', async () => {
  const offset = new Date('2028-02-01T20:30:00Z').getTime() - Date.now();
  const f = await fixture('QUICK', home.clubId, away.clubId, 1, new Date('2028-02-01T20:30:00Z'));
  const timed = createLive({ pool, lobbySeconds: 0, now: () => new Date(Date.now() + offset), log: () => {} });
  await timed.start();
  await new Promise((r) => setTimeout(r, 2600));
  const tick = timed.matches.get(f)?.engine.snapshot().tick;
  timed.stop();
  assert.ok(tick >= 15 && tick <= 55, `tick ${tick}`);
});
