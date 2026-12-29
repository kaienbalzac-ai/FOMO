'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { createApp } = require('../server/api/app');
const { settleIn, seedClub } = require('../server/src/squad');
const { generateYouth } = require('../shared/starter');
const { nameFrom, LISTS } = require('../shared/names');
const { config } = require('../shared/rules');
const codes = require('../shared/countryCodes.json');
const { createTestPool } = require('./support/pool');

let pool, server, base;
const q = async (sql, p) => (await pool.query(sql, p)).rows;
test.before(async () => {
  pool = createTestPool();
  server = createApp({ pool });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => { server.close(); await pool.end(); });
const call = async (url, token, body, method = body ? 'POST' : 'GET') => {
  const res = await fetch(base + url, { method, headers: token ? { authorization: `Bearer ${token}` } : {}, body: body && JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
};
const join = (countryCode, continent = 'OCEANIA') => call('/auth/register', null, {
  username: `c_${crypto.randomBytes(5).toString('hex')}`, password: 'correct horse', clubName: 'Harimau FC', continent, countryCode });

test('the country list is open before login, and an unknown country is refused', async () => {
  const { status, body } = await call('/settings/countries');
  assert.strictEqual(status, 200);
  assert.ok(body.length > 200 && body.some((c) => c.code === 'MY' && c.name === 'Malaysia') && !body.some((c) => c.code === 'AQ'));
  assert.strictEqual((await join('XX')).body.error, 'BAD_COUNTRY_CODE');
});

test('a Malaysian manager in any league gets a Malaysian squad and an academy only he can sign from', async () => {
  const { body: me } = await join('MY'), { body: other } = await join('BR');
  const [club] = await q('SELECT id, country_code FROM clubs WHERE user_id=$1', [me.userId]);
  assert.strictEqual(club.country_code.trim(), 'MY');
  const squad = await q('SELECT name, country_code FROM players WHERE club_id=$1', [club.id]);
  assert.strictEqual(squad.length, 25);
  assert.ok(squad.every((p) => p.country_code.trim() === 'MY'));
  assert.strictEqual(new Set(squad.map((p) => p.name)).size, 25);
  const malaysian = new Set(['MALAY', 'MALAYSIA_CN', 'MALAYSIA_IN'].flatMap((id) => LISTS[id][1]));
  assert.ok(squad.every((p) => malaysian.has(p.name.split(' ').at(-1))));
  const list = async (token) => (await call('/recruitment/players?type=ALL', token)).body.players;
  const mine = (await list(me.token)).filter((p) => p.academy);
  assert.strictEqual(mine.length, config.youth.academyPlayers);
  assert.ok(mine.every((p) => p.countryCode === 'MY' && p.age <= 19));
  const theirs = await list(other.token);
  assert.ok(theirs.every((p) => !mine.some((x) => x.id === p.id)));
  const deal = { playerId: mine[0].id, wageCr: mine[0].minimumWageCr, years: 1 };
  assert.strictEqual((await call('/recruitment/agreements', other.token, deal)).body.error, 'RECRUITMENT_PLAYER_NOT_AVAILABLE');
  assert.strictEqual((await call('/recruitment/agreements', me.token, deal)).status, 201);
});

test('every country is equally strong: only names and flags change', async () => {
  const [{ id }] = await q("INSERT INTO clubs(name, continent) VALUES ('Fair Test (Bot)','ASIA') RETURNING id");
  await seedClub(pool, id);
  const strength = () => q('SELECT id, position, ovr, potential, attributes, traits, age, wage_cr FROM players WHERE club_id=$1 ORDER BY id', [id]);
  const before = await strength();
  for (const country of ['MY', 'BR', 'DE', 'NG']) {
    await settleIn(pool, id, country);
    assert.deepStrictEqual(await strength(), before);
  }
  await q('DELETE FROM clubs WHERE id=$1', [id]).catch(() => {});
  // The same dice give the same boy, whatever his passport says; only the name draws differ
  const { ovr, growth } = config.youth, mean = {};
  for (const country of ['MY', 'BR']) {
    const boys = Array.from({ length: 3000 }, () => generateYouth('ST', undefined, country));
    assert.ok(boys.every((b) => b.countryCode === country && b.ovr >= ovr[0] && b.ovr <= ovr[1] && b.potential >= b.ovr + growth[0]));
    mean[country] = boys.reduce((t, b) => t + b.ovr + b.potential, 0) / boys.length;
  }
  assert.ok(Math.abs(mean.MY - mean.BR) < 1, JSON.stringify(mean));
});

test('every country on the list has names, enough for a whole squad', () => {
  for (const code of codes) {
    const used = new Set();
    for (let i = 0; i < 30; i++) assert.match(nameFrom(code, (n) => crypto.randomInt(n), used), /^\S.* \S/);
    assert.ok(used.size >= 30, code);
  }
});
