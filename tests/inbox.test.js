'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { createApp } = require('../server/api/app');
const { createTestPool } = require('./support/pool');
const { createSeason, scheduleLeagues } = require('../server/src/schedule');
const { runDue } = require('../server/src/runner');
const { rollover } = require('../server/src/season');
const { seasonGoals, isMet, nextConfidence } = require('../shared/board');
const { config } = require('../shared/rules');

let pool, server, base, a, b;
let clock = new Date('2032-01-01T00:00:00Z');
const q = async (sql, p) => (await pool.query(sql, p)).rows;
const call = async (user, method, url, body) => {
  const r = await fetch(base + url, { method, headers: { authorization: `Bearer ${user.token}` }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json() };
};
const inbox = async (user) => (await call(user, 'GET', '/inbox')).body;
const kinds = async (user) => (await inbox(user)).messages.map((m) => m.kind);

test.before(async () => {
  pool = createTestPool();
  await q('TRUNCATE users, clubs, seasons CASCADE');
  server = createApp({ pool, now: () => new Date(clock) });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  const season = await createSeason(pool, 2032, 1);
  await scheduleLeagues(pool, season, 'ASIA');
  const join = async (username) => {
    const u = await (await fetch(`${base}/auth/register`, { method: 'POST', body: JSON.stringify({ username, password: 'correct horse', clubName: `Club ${username}`, continent: 'ASIA' }) })).json();
    return { ...u, clubId: (await q('SELECT id FROM clubs WHERE user_id=$1', [u.userId]))[0].id };
  };
  [a, b] = [await join('inbox_a'), await join('inbox_b')];
});
test.after(async () => {
  server.close();
  await q('TRUNCATE users, clubs, seasons, fixtures CASCADE');
  await pool.end();
});

test('board: goals fit the squad and division, and trust changes the bonus', () => {
  const [apex, , , , terra] = config.pyramid.divisions;
  const make = (strength, division, confidence = 50) => seasonGoals({ strength, division, homeMatches: 13, confidence });
  assert.deepStrictEqual([make(1, terra), make(5, terra), make(14, terra)].map((g) => g[0].target), [2, 7, 10]);
  assert.deepStrictEqual([make(1, apex), make(14, apex)].map((g) => g[0].target), [4, 12]);
  assert.ok(make(1, terra, 100)[0].rewardCr > make(1, terra, 0)[0].rewardCr);
  assert.deepStrictEqual([isMet('LEAGUE_RANK', 7, 7), isMet('LEAGUE_RANK', 7, 8), isMet('LEAGUE_RANK', 7, null), isMet('YOUTH', 5, 5)], [true, false, false, true]);
  assert.strictEqual(nextConfidence(50, [{ goal: 'LEAGUE_RANK', met: true }, { goal: 'YOUTH', met: false }]), 65);
  assert.strictEqual(nextConfidence(5, [{ goal: 'LEAGUE_RANK', met: false }]), 0);
});

test('inbox: a new manager is welcomed and given goals once', async () => {
  assert.deepStrictEqual(await kinds(a), ['WELCOME']);
  const board = (await call(a, 'GET', '/board')).body;
  assert.deepStrictEqual([board.confidence, board.goals.map((g) => g.goal), board.goals[0].value], [50, ['LEAGUE_RANK', 'HOME_WINS', 'YOUTH'], null]);
  await Promise.all([call(a, 'GET', '/board'), rollover(pool, clock)]);
  assert.strictEqual((await kinds(a)).filter((k) => k === 'BOARD_GOALS').length, 1);
  assert.ok((await kinds(b)).includes('BOARD_GOALS'), 'also without opening the page');
  assert.ok((await kinds(a)).includes('YOUTH'));
});

test('inbox: reading marks what was seen, only for that manager', async () => {
  const before = await inbox(a);
  assert.strictEqual(before.unread, before.messages.length);
  const middle = before.messages.map((m) => Number(m.id)).sort((x, y) => x - y)[0];
  assert.strictEqual((await call(a, 'POST', '/inbox/read', { upToId: String(middle) })).body.unread, before.unread - 1);
  await call(a, 'POST', '/inbox/read', { upToId: '999999' });
  assert.strictEqual((await call(a, 'GET', '/inbox/unread')).body.unread, 0);
  assert.ok((await inbox(b)).unread > 0);
  assert.strictEqual((await call(b, 'POST', '/inbox/read', { upToId: 'x' })).body.unread, (await inbox(b)).unread);
});

test('inbox: challenges reach the other manager, and so does the answer', async () => {
  const sent = (await call(a, 'POST', '/friendlies/challenges', { opponentClubId: b.clubId })).body;
  const [news] = (await inbox(b)).messages.filter((m) => m.kind === 'CHALLENGE');
  assert.strictEqual(news.data.club, 'Club inbox_a');
  assert.strictEqual((await call(a, 'POST', `/friendlies/${sent.id}/instant`)).body.error, 'INSTANT_BOTS_ONLY');
  await call(b, 'POST', `/friendlies/${sent.id}/decline`);
  assert.ok((await kinds(a)).includes('CHALLENGE_NO'));
});

test('instant friendly: a bot match is played at once, with report, highlights and news', async () => {
  const bot = (await q('SELECT id FROM clubs WHERE user_id IS NULL ORDER BY id LIMIT 1'))[0].id;
  const c = (await call(a, 'POST', '/friendlies/challenges', { opponentClubId: bot })).body;
  const both = await Promise.all([call(a, 'POST', `/friendlies/${c.id}/instant`), call(a, 'POST', `/friendlies/${c.id}/instant`)]);
  assert.deepStrictEqual(both.map((r) => r.status).sort(), [200, 409], 'two taps play it once');
  const played = both.find((r) => r.status === 200).body;
  assert.strictEqual(played.status, 'COMPLETED');
  const report = (await call(a, 'GET', `/matches/${played.fixtureId}/report`)).body;
  assert.strictEqual(report.hasHighlights, true);
  const show = (await call(a, 'GET', `/matches/${played.fixtureId}/highlights`)).body;
  const goals = show.clips.filter((x) => x.result === 'GOAL');
  assert.strictEqual(goals.length, report.score.home + report.score.away);
  if (goals.length) assert.deepStrictEqual(goals.at(-1).score, report.score);
  const { clipFrame, caption } = await import(path.join(__dirname, '../app/src/highlights.js'));
  for (const clip of show.clips) {
    assert.ok(clip.frames.length >= 5 && clip.frames.every((f) => f.length === 3 + clip.players.length * 2));
    const end = clipFrame(clip, 999);
    assert.ok(end.players.length >= 14 && end.players.every((p) => p.x >= 0 && p.x <= 105 && p.y >= 0 && p.y <= 68));
    const target = clip.side === 'home' ? 105 : 0;
    if (clip.result === 'GOAL') assert.ok(Math.abs(end.ball.x - target) < 6, `the ball is at the goal: ${end.ball.x}`);
    assert.ok(caption(clip, () => 'X', 'Y').title.length > 3);
  }
  assert.strictEqual((await call(b, 'GET', `/matches/${played.fixtureId}/highlights`)).status, 404, 'not your match');
  assert.ok((await inbox(a)).messages.some((m) => m.kind === 'MATCH' && m.data.fixtureId === played.fixtureId));
});

test('season end: goals are paid once and explained in one message; every message has words', async () => {
  clock = new Date('2032-01-04T00:00:00Z');
  assert.deepStrictEqual((await runDue(pool, clock)).failed, []);
  const live = (await call(a, 'GET', '/board')).body.goals;
  assert.ok(live[0].value >= 1 && live[0].value <= 14);
  const wins = (await q(`SELECT count(*)::int AS n FROM fixtures f JOIN matches m ON m.fixture_id=f.id WHERE f.competition='LEAGUE' AND f.home_club_id=$1 AND m.home_goals>m.away_goals`, [a.clubId]))[0].n;
  assert.strictEqual(live[1].value, wins);
  await q('UPDATE league_entries SET points=999 WHERE club_id=$1', [a.clubId]);
  await q("UPDATE fixtures SET status='VOID' WHERE status='SCHEDULED'");
  clock = new Date('2032-01-27T00:00:00Z');
  await rollover(pool, clock);
  await rollover(pool, clock);
  const [paid] = await q("SELECT count(*)::int AS n, COALESCE(sum(amount),0)::int AS cr FROM cr_ledger WHERE reason='BOARD_BONUS' AND club_id=$1", [a.clubId]);
  const season = (await inbox(a)).messages.filter((m) => m.kind === 'SEASON');
  assert.strictEqual(season.length, 1);
  assert.deepStrictEqual([season[0].data.rank, season[0].data.move, season[0].data.bonusCr], [1, 'UP', paid.cr]);
  assert.strictEqual(paid.n, 1);
  const board = (await call(a, 'GET', '/board')).body;
  assert.strictEqual(board.confidence, season[0].data.confidence);
  assert.ok(board.confidence > 50 && board.goals.length === 3 && board.last.goals.length === 3, 'the next season already has goals');

  // Kinds that older parts of the game post by themselves
  await q("INSERT INTO inbox_messages(user_id, kind, payload) VALUES ($1,'STREAK_LEADERBOARD','{\"rank\":2,\"streak\":9,\"cr\":5000}'), ($1,'STREAK_FREEZE_USED','{\"type\":\"earned\",\"streak\":9}')", [a.userId]);
  const { KINDS, describe } = await import(path.join(__dirname, '../app/src/inbox.js'));
  for (const user of [a, b]) for (const m of (await inbox(user)).messages) {
    assert.ok(KINDS.includes(m.kind), m.kind);
    const text = describe(m);
    assert.ok(text.icon && text.title && text.body && !/undefined|null|NaN/.test(text.title + text.body), JSON.stringify(text));
  }
  assert.ok(describe({ kind: 'SOMETHING_NEW', data: {} }).title);
});
