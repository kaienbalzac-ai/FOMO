'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const rules = require('../shared/rules');
const { createApp } = require('../server/api/app');
const { transaction } = require('../server/src/db');
const { awardXp, talentPoints } = require('../server/src/progression');
const { createTestPool } = require('./support/pool');

const SECRET = 'test-secret';
let pool, server, base, clock = new Date('2027-01-02T12:00:00Z'), n = 0;

test.before(async () => {
  pool = createTestPool();
  server = createApp({ pool, now: () => clock, discordSecret: SECRET });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => { server.close(); await pool.end(); });

async function call(path, { token, key, body, headers = {}, method = 'POST' } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { ...(token && { authorization: `Bearer ${token}` }), ...(key && { 'x-idempotency-key': key }), ...headers },
    body: method === 'GET' ? undefined : typeof body === 'string' ? body : JSON.stringify(body ?? {}),
  });
  return { status: res.status, body: await res.json() };
}
async function newUser() {
  const username = `user_${++n}`;
  const r = await call('/auth/register', { body: { username, password: 'correct horse', clubName: `Club ${n}`, continent: 'ASIA' } });
  assert.strictEqual(r.status, 201);
  return { ...r.body, username };
}
const me = async (u) => (await call('/me', { token: u.token, method: 'GET' })).body;
const claim = (u, key, choice = 'cr') => call('/daily/claim', { token: u.token, key, body: { choice } });
const setUser = (u, sql, params = []) => pool.query(`UPDATE users SET ${sql} WHERE id = $1`, [u.userId, ...params]);

test('T1: 150,000 XP takes level 1 to 200 with 200 talent points', async () => {
  const u = await newUser();
  await transaction(pool, (db) => awardXp(db, u.userId, 150000, 'TEST'));
  const s = await me(u);
  assert.deepStrictEqual([s.level, s.current_xp, s.talentPoints], [200, 0, 200]);
  assert.strictEqual(await talentPoints(pool, u.userId), 200);
  assert.strictEqual(rules.addXp({ level: 1, currentXp: 0 }, 149999).level, 199);
});

test('T4: two simultaneous claims, different keys: one succeeds, one gets 409', async () => {
  for (let i = 0; i < 10; i++) {
    const u = await newUser();
    const r = await Promise.all([claim(u, 'a'), claim(u, 'b')]);
    assert.deepStrictEqual(r.map((x) => x.status).sort(), [200, 409]);
    assert.strictEqual((await me(u)).current_xp, 100);
  }
});

test('T4: two simultaneous claims, same key: same cached answer, paid once', async () => {
  const u = await newUser();
  const [a, b] = await Promise.all([claim(u, 'same'), claim(u, 'same')]);
  assert.deepStrictEqual([a.status, b.status], [200, 200]);
  assert.deepStrictEqual(a.body, b.body);
  const s = await me(u);
  assert.deepStrictEqual([s.current_xp, Number(s.cr)], [100, 1025000]);
  assert.strictEqual((await claim(u, 'same', 'fans')).status, 422);
});

for (const [type, excluded] of [['earned', false], ['bought', true]]) {
  test(`T6: streak 40, one ${type} freeze, 2-day gap`, async () => {
    const u = await newUser();
    await setUser(u, `streak_count = 40, last_streak_date = '2026-12-31', freezes_${type} = 1`);
    const r = await claim(u, 'k');
    assert.deepStrictEqual([r.status, r.body.streak, r.body.freezeUsed], [200, 40, type]);
    assert.deepStrictEqual(r.body.freezes, { earned: 0, bought: 0 });
    const inbox = await pool.query('SELECT kind FROM inbox_messages WHERE user_id=$1', [u.userId]);
    assert.strictEqual(inbox.rows[0].kind, 'STREAK_FREEZE_USED');
    const flag = await pool.query('SELECT streak_used_bought_freeze AS f FROM users WHERE id=$1', [u.userId]);
    assert.strictEqual(flag.rows[0].f, excluded);
    assert.strictEqual(rules.leaderboardReward(1, excluded).cr, excluded ? 0 : 2500000);
  });
}

test('streak rules: earned first, long gap resets and clears the bought flag', () => {
  const s = { count: 9, lastDate: '2027-01-01', earned: 1, bought: 1, usedBought: false };
  assert.strictEqual(rules.advanceStreak(s, '2027-01-03').consumed, 'earned');
  const r = rules.advanceStreak({ ...s, usedBought: true }, '2027-01-04');
  assert.deepStrictEqual([r.count, r.usedBought, r.earned, r.bought], [1, false, 1, 1]);
});

test('earned freeze overflow pays CR; bought freezes do not count toward it', async () => {
  clock = new Date('2027-01-14T12:00:00Z');
  const u = await newUser();
  await setUser(u, 'freezes_earned = 5, freezes_bought = 5');
  const r = await claim(u, 'd14');
  assert.deepStrictEqual(r.body.freezes, { earned: 5, bought: 5 });
  assert.strictEqual(r.body.cr, 350000); // 200k day-14 reward + 150k overflow
  clock = new Date('2027-01-02T12:00:00Z');
});

test('season day wraps at 28 and skips the buffer day', () => {
  const d = (s) => rules.seasonDay(new Date(`${s}T00:00:00Z`));
  assert.deepStrictEqual([d('2027-01-28'), d('2027-01-29'), d('2027-12-30'), d('2027-12-31')], [28, 1, 28, null]);
});

test('login, logout, lockout and duplicate username', async () => {
  const u = await newUser();
  const good = { username: u.username.toUpperCase(), password: 'correct horse' };
  const t = (await call('/auth/login', { body: good })).body.token;
  await call('/auth/logout', { token: t });
  assert.strictEqual((await call('/me', { token: t, method: 'GET' })).status, 401);
  for (let i = 0; i < 5; i++) assert.strictEqual((await call('/auth/login', { body: { ...good, password: 'wrong password' } })).status, 401);
  assert.strictEqual((await call('/auth/login', { body: good })).status, 429);
  const dup = { username: u.username.toUpperCase(), password: 'correct horse', clubName: 'Again', continent: 'ASIA' };
  assert.strictEqual((await call('/auth/register', { body: dup })).status, 409);
});

test('Discord link needs a valid signature; one Discord per account', async () => {
  const [u, v] = [await newUser(), await newUser()];
  const link = (user, secret) => {
    const body = JSON.stringify({ userId: user.userId, discordId: '123456789' });
    const ts = String(Math.floor(clock.getTime() / 1000));
    const sig = crypto.createHmac('sha256', secret).update(`${ts}.${body}`).digest('hex');
    return call('/discord/link', { body, headers: { 'x-timestamp': ts, 'x-signature': sig } });
  };
  assert.strictEqual((await link(u, 'wrong')).status, 401);
  assert.strictEqual((await link(u, SECRET)).status, 200);
  assert.strictEqual((await link(v, SECRET)).status, 409);
  assert.strictEqual((await claim(u, 'x')).body.xpGained, 200);
});

test('a new club gets 25 players and 4 tier-1 staff, with hidden attributes never sent', async () => {
  const u = await newUser();
  const { players, staff } = (await call('/squad', { token: u.token, method: 'GET' })).body;
  assert.strictEqual(players.length, 25);
  assert.strictEqual(new Set(players.map((p) => p.name)).size, 25);
  assert.strictEqual(players.filter((p) => p.position === 'GK').length, 3);
  for (const p of players) {
    const values = Object.values(p.attributes);
    assert.ok(p.ovr >= 48 && p.ovr <= 60);
    assert.strictEqual(values.reduce((a, b) => a + b, 0), p.ovr * values.length);
    assert.strictEqual(values.length, p.position === 'GK' ? 10 : 17);
  }
  assert.deepStrictEqual(staff.map((s) => s.tier), [1, 1, 1, 1]);
  assert.ok(staff.every((s) => s.salary_cr >= 40000 && s.salary_cr <= 70000));
  assert.doesNotMatch(JSON.stringify(players), /consistency|injury_proneness|dirtiness|versatility|important_matches/);
  const hidden = await pool.query(
    'SELECT count(*)::int AS n FROM player_hidden h JOIN players p ON p.id=h.player_id JOIN clubs c ON c.id=p.club_id WHERE c.user_id=$1', [u.userId]);
  assert.strictEqual(hidden.rows[0].n, 25);
});
