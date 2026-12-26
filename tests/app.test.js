'use strict';
// The app's pure logic, and the static serving used by the web preview.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { serveWeb } = require('../server/static');

const load = (file) => import(path.join(__dirname, '../app/src', file));

test('app: formatting', async () => {
  const f = await load('format.js');
  assert.deepStrictEqual([f.num(1025000), f.num('500'), f.short(1500000), f.short(600000)], ['1,025,000', '500', '1.5M', '600k']);
  assert.deepStrictEqual([f.countdown(-5), f.countdown(3723000), f.countdown(90061000)], ['00:00:00', '01:02:03', '1d 01:01:01']);
  assert.match(f.when('2027-01-10T12:00:00Z', new Date('2027-01-04T12:00:00Z')), /^10 Jan \d\d:\d\d$/);
  assert.strictEqual(f.rewardText({ cr: 200000, freezes: 1 }), '200,000 CR + 1 freeze');
});

test('app: live state tracks substitutions, red cards, strategy and cooldown', async () => {
  const s = await load('liveState.js');
  const player = (id, starter) => ({ id, name: id, position: 'CM', starter });
  const join = {
    type: 'JOINED', yourSide: 'home', clubs: { home: 'A', away: 'B' }, score: { home: 0, away: 0 }, frame: { tick: 200 }, events: [],
    lineups: { home: [player('a', true), player('b', true), player('c', false)], away: [player('z', true)] },
  };
  let state = s.liveReducer(s.initialLive, join);
  const send = (seq, type, extra) => { state = s.liveReducer(state, { type: 'EVENT', event: { seq, type, side: 'home', tick: 100, minute: 3, ...extra } }); };
  send(1, 'SUBSTITUTION', { playerId: 'c', detail: { out: 'a' } });
  send(1, 'SUBSTITUTION', { playerId: 'c', detail: { out: 'a' } }); // the same event twice counts once
  send(2, 'RED_CARD', { playerId: 'b' });
  send(3, 'STRATEGY', { detail: { value: 'ATTACKING' } });
  send(4, 'TWEAK', { detail: { value: 'DISRUPT' } });
  const sheet = s.teamSheet(state, 'home');
  assert.deepStrictEqual([sheet.pitch.map((p) => p.id), sheet.bench, sheet.subs], [['c'], [], 1]);
  assert.strictEqual(s.currentStrategy(state), 'ATTACKING');
  assert.deepStrictEqual([s.cooldownLeft(state, 'DISRUPT'), s.cooldownLeft(state, 'ALL_OUT')], [55, 0]);
  state = s.liveReducer(state, { type: 'ERROR', code: 'NOT_LIVE' });
  assert.ok(state.over);
});

test('web preview: serves its files and never anything outside them', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fomo-web-'));
  const dir = path.join(tmp, 'dist');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'index.html'), 'app');
  fs.writeFileSync(path.join(tmp, 'secret'), 'secret');
  const server = http.createServer((req, res) => { res.writeHead(404); res.end('api'); });
  assert.strictEqual(serveWeb(server, dir), true);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const get = (p) => new Promise((resolve) => http.get({ port: server.address().port, host: '127.0.0.1', path: p }, (res) => {
    let body = '';
    res.on('data', (d) => { body += d; });
    res.on('end', () => resolve(body));
  }));
  assert.strictEqual(await get('/'), 'app');
  assert.strictEqual(await get('/me'), 'api');
  for (const p of ['/../secret', '/%2e%2e/secret', '/%2e%2e%2fsecret']) assert.strictEqual(await get(p), 'api', p);
  server.close();
  fs.rmSync(tmp, { recursive: true });
});
