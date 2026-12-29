'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { roles, availableRoles } = require('../shared/tactics');

const app = path.join(__dirname, '..', 'app', 'src');
test('menus: every card and tab opens a real screen, and nothing is lost', async () => {
  const { GROUPS, MENU, groupOf } = await import('../app/src/places.js');
  const source = fs.readFileSync(path.join(app, 'App.js'), 'utf8');
  const all = [...new Set([...MENU.map((m) => m.id), ...Object.values(GROUPS).flat().map(([id]) => id)])];
  for (const id of all) assert.ok(source.includes(`route.name === '${id}'`), id);
  for (const id of ['talks', 'stats', 'news', 'competitions', 'assistant', 'cups', 'awards', 'reputation', 'sponsorship']) assert.ok(MENU.some((m) => m.id === groupOf(id)), id);
  assert.ok(MENU.length <= 12, 'the Club Hub fits on one screen');
});

test('advice on changes: the tired and the ones playing badly, only for somebody who fits', async () => {
  const { recommendSubs } = await import('../app/src/lineupHelp.js');
  const man = (id, position, ovr, rating, energy) => ({ id, name: id, position, place: position, ovr, rating, energy, morale: 50 });
  const playing = [man('k', 'GK', 60, 5, 90), man('bad', 'ST', 60, 5.7, 80), man('tired', 'CM', 60, 7, 15), man('fine', 'W', 60, 7, 80)];
  const bench = [man('st', 'ST', 58, undefined, 100), man('cm', 'CM', 59, undefined, 100), man('w', 'W', 60, undefined, 100)];
  const list = recommendSubs(playing, bench);
  assert.deepEqual(list.map((x) => [x.out.id, x.in.id, x.why]).sort(), [['bad', 'st', 'Playing badly'], ['tired', 'cm', 'Tired']]);
  assert.deepEqual(recommendSubs(playing, [man('kid', 'ST', 30, undefined, 100)]), []);
});

test('roles: each says what it gives and costs, and a striker has real choices', () => {
  assert.ok(roles.every((r) => r.good && r.bad));
  const names = availableRoles('IP', 'ST').map((r) => r.name);
  for (const name of ['Poacher', 'Advanced Forward', 'Target Forward', 'False Nine', 'Complete Forward', 'Deep-Lying Forward']) assert.ok(names.includes(name), name);
});

test('the game speaks English only', () => {
  const files = fs.readdirSync(path.join(app, 'screens')).map((f) => path.join(app, 'screens', f)).concat(fs.readdirSync(app).filter((f) => f.endsWith('.js')).map((f) => path.join(app, f)));
  for (const file of files) assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /\b(kalau|tukar|pemain|serang|lepas minit|menang|kalah)\b/i, file);
});
