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
test.after(async () => {
  server.close();
  await pool.query('TRUNCATE users, clubs, seasons CASCADE');
  await pool.end();
});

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
    const inbox = await pool.query('SELECT kind FROM inbox_messages WHERE user_id=$1 AND message_key IS NULL', [u.userId]);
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

test('shop: bought freezes debit CR once and return the updated inventory', async () => {
  const u = await newUser();
  const initial = await call('/shop', { token: u.token, method: 'GET' });
  assert.deepStrictEqual([initial.status, Number(initial.body.cr), initial.body.freezes.bought], [200, 1000000, 0]);
  assert.deepStrictEqual(initial.body.items.map(({ id, priceCr }) => [id, priceCr]), [['STREAK_FREEZE', 150000]]);

  const purchase = () => call('/shop/purchase', {
    token: u.token, key: 'freeze-once', body: { itemId: 'STREAK_FREEZE' },
  });
  const first = await purchase();
  assert.deepStrictEqual([first.status, Number(first.body.cr), first.body.freezes.bought], [200, 850000, 1]);
  assert.deepStrictEqual(await purchase(), first);
  assert.strictEqual((await call('/shop/purchase', {
    token: u.token, key: 'freeze-once', body: { itemId: 'UNKNOWN' },
  })).status, 422);

  const club = (await pool.query('SELECT id FROM clubs WHERE user_id=$1', [u.userId])).rows[0];
  const ledger = await pool.query("SELECT amount, balance_after, reason FROM cr_ledger WHERE club_id=$1 AND reason='SHOP_STREAK_FREEZE'", [club.id]);
  assert.deepStrictEqual(ledger.rows.map((r) => [Number(r.amount), Number(r.balance_after), r.reason]),
    [[-150000, 850000, 'SHOP_STREAK_FREEZE']]);
});

test('shop rejects purchases without enough CR or beyond the bought freeze cap', async () => {
  const u = await newUser();
  await pool.query('UPDATE clubs SET club_balance_cash=149999 WHERE user_id=$1', [u.userId]);
  const poor = await call('/shop/purchase', { token: u.token, key: 'poor', body: { itemId: 'STREAK_FREEZE' } });
  assert.deepStrictEqual([poor.status, poor.body.error], [409, 'INSUFFICIENT_CR']);
  assert.strictEqual((await me(u)).freezes_bought, 0);

  await pool.query('UPDATE clubs SET club_balance_cash=1000000 WHERE user_id=$1', [u.userId]);
  await setUser(u, 'freezes_bought = 5');
  const capped = await call('/shop/purchase', { token: u.token, key: 'cap', body: { itemId: 'STREAK_FREEZE' } });
  assert.deepStrictEqual([capped.status, capped.body.error], [409, 'FREEZE_CAP_REACHED']);
  assert.strictEqual(Number((await me(u)).cr), 1000000);
});

test('shop serializes concurrent purchases at the bought freeze cap', async () => {
  const u = await newUser();
  await setUser(u, 'freezes_bought = 4');
  const purchase = (key) => call('/shop/purchase', {
    token: u.token, key, body: { itemId: 'STREAK_FREEZE' },
  });
  const results = await Promise.all([purchase('last-freeze-a'), purchase('last-freeze-b')]);
  assert.deepStrictEqual(results.map((result) => result.status).sort(), [200, 409]);
  const state = await call('/shop', { token: u.token, method: 'GET' });
  assert.deepStrictEqual([Number(state.body.cr), state.body.freezes.bought], [850000, 5]);
  const club = (await pool.query('SELECT id FROM clubs WHERE user_id=$1', [u.userId])).rows[0];
  assert.strictEqual((await pool.query(
    "SELECT count(*)::int AS n FROM cr_ledger WHERE club_id=$1 AND reason='SHOP_STREAK_FREEZE'", [club.id])).rows[0].n, 1);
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

test('admin tools require a hidden role and safely grant rewards, inspect abilities and start Season 1', async () => {
  await pool.query('TRUNCATE users, clubs, seasons CASCADE');
  const admin = await newUser();
  const recipient = await newUser();
  assert.strictEqual((await call('/admin/seasons', { token: admin.token, body: { year: 2040 } })).status, 403);
  assert.strictEqual((await call('/admin/access', { token: admin.token, method: 'GET' })).status, 403);
  assert.strictEqual(Object.hasOwn(await me(admin), 'role'), false);

  await pool.query("UPDATE users SET role='ADMIN' WHERE id=$1", [admin.userId]);
  assert.deepStrictEqual((await call('/admin/access', { token: admin.token, method: 'GET' })).body, { available: true });
  assert.strictEqual((await call('/admin/users?q=user', { token: recipient.token, method: 'GET' })).status, 403);
  const foundUsers = await call('/admin/users?q=Club', { token: admin.token, method: 'GET' });
  assert.strictEqual(foundUsers.status, 200);
  assert.ok(foundUsers.body.users.some((user) => user.id === recipient.userId && user.club_name));
  const foundPlayers = await call('/admin/players?q=Club', { token: admin.token, method: 'GET' });
  assert.strictEqual(foundPlayers.status, 200);
  const foundRecipientPlayer = foundPlayers.body.players.find((player) => player.username === recipient.username);
  assert.ok(foundRecipientPlayer);
  assert.ok(Number.isInteger(foundRecipientPlayer.ovr));
  assert.ok(foundRecipientPlayer.attributes && foundRecipientPlayer.abilities);
  const beforeFunds = Number((await pool.query('SELECT club_balance_cash FROM clubs WHERE user_id=$1', [recipient.userId])).rows[0].club_balance_cash);
  const fundsPath = `/admin/users/${recipient.userId}/funds`;
  const injected = await call(fundsPath, { token: admin.token, key: 'funds-once', body: { amount: 5000, reason: 'Launch fund' } });
  assert.strictEqual(injected.status, 201);
  assert.strictEqual(Number(injected.body.grant.amount), 5000);
  assert.strictEqual((await call(fundsPath, { token: admin.token, key: 'funds-once', body: { amount: 5000, reason: 'Launch fund' } })).status, 409);
  const afterFunds = Number((await pool.query('SELECT club_balance_cash FROM clubs WHERE user_id=$1', [recipient.userId])).rows[0].club_balance_cash);
  assert.strictEqual(afterFunds, beforeFunds + 5000);
  assert.strictEqual((await pool.query(
    "SELECT count(*)::int AS n FROM cr_ledger WHERE club_id=(SELECT id FROM clubs WHERE user_id=$1) AND reason='ADMIN_FUND_INJECTION'",
    [recipient.userId])).rows[0].n, 1);

  const grantsPath = `/admin/users/${recipient.userId}/grants`;
  assert.strictEqual((await call(grantsPath, {
    token: admin.token, key: 'xp-once', body: { type: 'XP', amount: 250, reason: 'Personal XP bonus' },
  })).status, 201);
  assert.strictEqual((await pool.query(
    "SELECT amount FROM xp_ledger WHERE user_id=$1 AND source='ADMIN_GRANT'", [recipient.userId])).rows[0].amount, 250);
  assert.strictEqual((await call(grantsPath, {
    token: admin.token, key: 'item-once',
    body: { type: 'CUSTOM_ITEM', payload: { item: 'founders_pack' }, reason: 'Pre-launch item' },
  })).status, 201);
  const grantLog = (await call(grantsPath, { token: admin.token, method: 'GET' })).body.grants;
  assert.strictEqual(grantLog.length, 3);
  assert.deepStrictEqual(grantLog[0].payload, { item: 'founders_pack' });
  assert.ok(grantLog[0].created_at_utc);

  const player = (await pool.query(
    'SELECT p.id FROM players p JOIN clubs c ON c.id=p.club_id WHERE c.user_id=$1 LIMIT 1', [recipient.userId])).rows[0];
  const hiddenBefore = (await pool.query('SELECT * FROM player_hidden WHERE player_id=$1', [player.id])).rows[0];
  assert.strictEqual((await call(`/admin/players/${player.id}/hidden-abilities`, { token: recipient.token, method: 'GET' })).status, 403);
  const hiddenWhileUnscouted = await call(`/admin/players/${player.id}/hidden-abilities`, { token: admin.token, method: 'GET' });
  assert.equal(hiddenWhileUnscouted.body.ovr, Number((await pool.query(
    'SELECT ovr FROM players WHERE id=$1', [player.id])).rows[0].ovr));
  assert.ok(hiddenWhileUnscouted.body.attributes);
  assert.deepStrictEqual(hiddenWhileUnscouted.body.abilities, {
    consistency: hiddenBefore.consistency,
    important_matches: hiddenBefore.important_matches,
    injury_proneness: hiddenBefore.injury_proneness,
    dirtiness: hiddenBefore.dirtiness,
    versatility: hiddenBefore.versatility,
  });
  const playerAudit = await pool.query(
    `SELECT action_type FROM admin_audit_log
      WHERE admin_user_id=$1 AND target_player_id=$2`,
    [admin.userId, player.id]);
  assert.ok(playerAudit.rows.some((entry) => entry.action_type === 'PLAYER_DATA_VIEWED'));
  assert.ok(playerAudit.rows.some((entry) => entry.action_type === 'HIDDEN_ABILITIES_VIEWED'));
  const scout = (await pool.query(
    `SELECT id FROM staff WHERE role='SCOUT' AND club_id=(SELECT id FROM clubs WHERE user_id=$1)`,
    [admin.userId])).rows[0];
  await pool.query(
    `INSERT INTO recruitment_market(player_id, listing_type, asking_fee_cr)
     VALUES ($1,'TRANSFER_LIST',1000) ON CONFLICT (player_id) DO UPDATE SET listing_type='TRANSFER_LIST', asking_fee_cr=1000`,
    [player.id]);
  const finishesAt = new Date(clock);
  const startedAt = new Date(finishesAt.getTime() - 4 * 60 * 60 * 1000);
  await pool.query(
    `INSERT INTO scouting_reports(user_id, player_id, scout_id, duration_hours, scouted_percent, status,
                                  started_at_utc, finishes_at_utc, completed_at_utc, updated_at_utc)
     VALUES ($1,$2,$3,4,100,'SCOUTED',$4,$5,$5,$5)`,
    [admin.userId, player.id, scout.id, startedAt, finishesAt]);

  const hidden = await call(`/admin/players/${player.id}/hidden-abilities`, { token: admin.token, method: 'GET' });
  assert.strictEqual(hidden.status, 200);
  assert.strictEqual(hidden.body.playerId, player.id);
  assert.ok(hidden.body.attributes && hidden.body.name);
  assert.deepStrictEqual(hidden.body.abilities, {
    consistency: hiddenBefore.consistency,
    important_matches: hiddenBefore.important_matches,
    injury_proneness: hiddenBefore.injury_proneness,
    dirtiness: hiddenBefore.dirtiness,
    versatility: hiddenBefore.versatility,
  });
  assert.strictEqual(JSON.stringify((await call('/squad', { token: recipient.token, method: 'GET' })).body).includes('consistency'), false);
  assert.deepStrictEqual((await pool.query('SELECT * FROM player_hidden WHERE player_id=$1', [player.id])).rows[0], hiddenBefore);

  const rolePath = `/admin/users/${recipient.userId}/role`;
  assert.deepStrictEqual((await call(rolePath, { token: admin.token, method: 'PATCH', body: { role: 'ADMIN' } })).body.role, 'ADMIN');
  assert.strictEqual((await call('/admin/seasons', { token: recipient.token, method: 'GET' })).status, 200);
  assert.strictEqual(Object.hasOwn(await me(recipient), 'role'), false);
  assert.deepStrictEqual((await call(rolePath, { token: admin.token, method: 'PATCH', body: { role: 'PLAYER' } })).body.role, 'PLAYER');
  assert.strictEqual((await call(`/admin/users/${admin.userId}/role`, {
    token: admin.token, method: 'PATCH', body: { role: 'PLAYER' },
  })).status, 409);

  const draft = await call('/admin/seasons', { token: admin.token, body: { year: 2040 } });
  assert.deepStrictEqual([draft.status, draft.body.number, draft.body.status], [201, 1, 'DRAFT']);
  const lateJoiner = await newUser();
  assert.strictEqual((await pool.query('SELECT count(*)::int AS n FROM league_entries WHERE season_id=$1', [draft.body.id])).rows[0].n, 0);
  const startPath = `/admin/seasons/${draft.body.id}/start`;
  const started = await call(startPath, { token: admin.token, body: {} });
  assert.deepStrictEqual([started.status, started.body.status], [200, 'ACTIVE']);
  assert.ok((await pool.query('SELECT 1 FROM clubs WHERE user_id=$1', [lateJoiner.userId])).rows.length);
  assert.ok((await pool.query('SELECT count(*)::int AS n FROM fixtures WHERE season_id=$1', [draft.body.id])).rows[0].n > 0);
  const fixtureCount = (await pool.query('SELECT count(*)::int AS n FROM fixtures WHERE season_id=$1', [draft.body.id])).rows[0].n;
  assert.strictEqual((await call(startPath, { token: admin.token, body: {} })).status, 409);
  assert.strictEqual((await pool.query('SELECT count(*)::int AS n FROM fixtures WHERE season_id=$1', [draft.body.id])).rows[0].n, fixtureCount);
});
