'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const path = require('node:path');
const { createApp } = require('../server/api/app');
const { clubSongs } = require('../server/src/songs');
const { TUNES, STEPS, SONG_SECONDS, validSong, validClip, songFor, songNotes } = require('../shared/songs');
const { botClubName } = require('../shared/clubNames');
const { createMatch } = require('../engine/match');
const { setup } = require('../scripts/fixtures');
const { createTestPool } = require('./support/pool');

const load = (file) => import(path.join(__dirname, '../app/src', file));
let pool, server, base;
test.before(async () => {
  pool = createTestPool();
  server = createApp({ pool });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => { server.close(); await pool.end(); });
const call = async (url, { token, body, method = body ? 'POST' : 'GET' } = {}) => {
  const res = await fetch(base + url, { method, headers: token ? { authorization: `Bearer ${token}` } : {}, body: body && JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
};
const wav = (seconds = 5, rate = 16000) => {
  const data = Buffer.alloc(seconds * rate * 2), head = Buffer.alloc(44);
  head.write('RIFF', 0); head.writeUInt32LE(36 + data.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22); head.writeUInt32LE(rate, 24); head.writeUInt32LE(rate * 2, 28);
  head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
};

test('tunes are valid, last five seconds, and a club without a choice always gets the same one', () => {
  for (const [name, tune] of TUNES) {
    assert.ok(validSong(tune), name);
    assert.ok(songNotes(tune).every((n) => n.at + n.seconds <= SONG_SECONDS + 1e-9 && n.note >= 1 && n.note <= 8));
  }
  assert.strictEqual(songFor('abc'), songFor('abc'));
  for (const bad of ['BRASS:', `BRASS:${'0'.repeat(STEPS)}`, `DRUM:${'1'.repeat(STEPS)}`, `BRASS:${'9'.repeat(STEPS)}`, null]) assert.ok(!validSong(bad));
  assert.ok(validClip(wav()));
  for (const bad of [wav(7), wav(5, 44100), wav().fill(0, 0, 4), Buffer.from('ID3 not a wav')]) assert.ok(!validClip(bad));
});

test('a manager saves a tune or his own five seconds, others can hear it, and bad files are refused', async () => {
  const name = `song_${crypto.randomBytes(4).toString('hex')}`;
  const reg = (n) => call('/auth/register', { body: { username: n, password: 'correct horse', clubName: 'Song FC', continent: 'AFRICA' } });
  const [me, other] = [(await reg(name)).body.token, (await reg(`${name}b`)).body.token];
  const first = (await call('/settings/club', { token: me })).body;
  assert.strictEqual(first.song, songFor(first.clubId));
  assert.strictEqual(first.ownSong, false);
  const put = (url, body, token = me) => call(url, { token, method: 'PUT', body });
  assert.strictEqual((await put('/settings/club', { song: TUNES[3][1] })).body.song, TUNES[3][1]);
  assert.strictEqual((await put('/settings/club', { song: 'BRASS:abc' })).body.error, 'BAD_SONG');
  assert.strictEqual((await call(`/clubs/${first.clubId}/song`, { token: other })).status, 404);
  const clip = wav().toString('base64');
  assert.strictEqual((await put('/settings/song', { clip })).body.ownSong, true);
  assert.strictEqual((await call(`/clubs/${first.clubId}/song`, { token: other })).body.clip, clip);
  assert.strictEqual((await call(`/clubs/${first.clubId}/song`)).status, 401);
  assert.strictEqual((await put('/settings/song', { clip: Buffer.from('<script>').toString('base64') })).body.error, 'BAD_SONG_CLIP');
  assert.deepStrictEqual(await clubSongs(pool, [first.clubId]), [{ clubId: first.clubId, tune: TUNES[3][1], own: true }]);
  assert.strictEqual((await put('/settings/song', { clip: null })).body.ownSong, false);
  assert.strictEqual((await call('/settings/club', { token: me })).body.ownSong, false);
});

test('bots have ordinary club names with (Bot) after them', async () => {
  for (let i = 0; i < 50; i++) {
    const name = botClubName((n) => crypto.randomInt(n));
    assert.match(name, /^[A-Z][a-z]+ [A-Z][A-Za-z]+ \(Bot\)$/);
    assert.ok(name.length <= 48);
  }
  const strange = (await pool.query("SELECT count(*)::int AS n FROM clubs WHERE name ~ '^Bot [0-9A-F]{6}$'")).rows[0].n;
  assert.strictEqual(strange, 0);
});

test('app: every kick, whistle and roar comes from the match, and old events stay silent', async () => {
  const { newSounds, ballKicked, crowdLevel } = await load('matchSounds.js');
  const m = createMatch(setup(77)), frames = [], heard = {};
  let seq = -1, kicks = 0;
  while (m.step()) {
    const snap = m.snapshot();
    if (snap.tick % 2) continue;
    const { sounds, lastSeq } = newSounds(m.eventsFrom(0), seq, snap.tick); seq = lastSeq;
    for (const x of sounds) heard[x] = (heard[x] ?? 0) + 1;
    frames.push(snap);
    if (ballKicked(...frames.slice(-3))) kicks += 1;
    const level = crowdLevel(snap);
    assert.ok(level >= 0.25 && level <= 1);
  }
  assert.ok(heard.whistle >= 2 && heard.whistle2 === 1 && heard.shot > 3, JSON.stringify(heard));
  const passes = m.dataHub().players.reduce((n, p) => n + p.passesAttempted, 0);
  assert.ok(kicks > passes * 0.6 && kicks < passes * 1.8, `${kicks} kicks for ${passes} passes`);
  assert.deepStrictEqual(newSounds([{ seq: 1, tick: 10, type: 'GOAL' }], -1, 5000).sounds, []);
});

test('app: both teams walk out and line up, each song plays, and everyone ends in his place', async () => {
  const { walkout, songNow, TOSS_FROM, TOSS_SECONDS, SETTLE } = await load('walkout.js');
  const m = createMatch(setup(78));
  const at = (tick) => { while (m.snapshot().tick < tick) m.step(); return m.snapshot(); };
  const side = (frame, s) => walkout(frame).players.filter((p) => p.side === s);
  const early = at(90);
  assert.strictEqual(songNow(early).side, 'home');
  assert.ok(side(early, 'home').length === 11 && side(early, 'away').length === 11);
  const later = at(150);
  assert.deepStrictEqual(songNow(later), { side: 'away', offset: 2.5 });
  assert.strictEqual(new Set(walkout(later).players.map((p) => p.y)).size, 1, 'one straight row');
  for (const p of walkout(later).players) assert.ok(p.x >= 0 && p.x <= 105 && p.y >= 0 && p.y <= 68);
  const captains = walkout(at((TOSS_FROM + 2) * 20)).players.filter((p) => Math.abs(p.y - 34) < 0.1);
  assert.ok(captains.length === 2 && captains[0].side !== captains[1].side);
  const done = at((TOSS_FROM + TOSS_SECONDS + SETTLE) * 20);
  assert.strictEqual(done.phase, 'PRE_MATCH', 'all of it fits before the whistle');
  assert.strictEqual(walkout(done), done);
  assert.strictEqual(walkout(null), null);
});

test('app: a face depends only on the player, and the manual has no empty page', async () => {
  const { faceOf, PARTS } = await load('face.js');
  const { MANUAL, TIPS } = await load('manual.js');
  const faces = Array.from({ length: 500 }, () => crypto.randomUUID()).map((id) => { assert.deepStrictEqual(faceOf(id), faceOf(id)); return faceOf(id); });
  for (const [part, count] of Object.entries(PARTS)) assert.strictEqual(new Set(faces.map((f) => f[part])).size, count, part);
  assert.ok(new Set(faces.map((f) => JSON.stringify(f))).size > 495);
  assert.ok(MANUAL.every((x) => x.title && x.lines.length >= 3) && TIPS.length >= 5);
});
