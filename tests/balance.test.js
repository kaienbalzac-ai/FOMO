const test = require('node:test');
const assert = require('node:assert');
const c = require('../config/balance.json');

const total = (effect) => c.talents.effects.filter((e) => e.effect === effect)
  .reduce((s, e) => s + e.perNode * e.nodes.length, 0);
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

test('XP curve covers levels 1-200 and totals 150,000', () => {
  let level = 1, xp = 0;
  for (const s of c.xp.segments) {
    assert.strictEqual(s.fromLevel, level);
    xp += (s.toLevel - s.fromLevel) * s.xpPerLevel;
    level = s.toLevel;
  }
  assert.strictEqual(level, 200);
  assert.strictEqual(xp, 150000);
});

test('talent totals match caps', () => {
  near(c.squad.baseSlots + total('SQUAD_SLOT'), c.squad.maxSlots);
  near(c.watchlist.baseSlots + total('WATCHLIST_SLOT'), c.watchlist.maxSlots);
  const caps = { SCOUT_TIME: -35, RELEASE_CLAUSE: -15, RENEWAL: -15, EARLY_TERMINATION: -20,
    TRANSFER_FEE: -10, WAGE_BILL: -12, SPONSOR: 25, STADIUM_UPGRADE: -7.5, FACILITY_BUILD: -7.5,
    MAINTENANCE: -10, LOSS_MORALE: -40, STAMINA: 20, CHEMISTRY: 15, ADAPTATION: -50 };
  for (const [k, v] of Object.entries(caps)) near(total(k), v);
  near(-total('STADIUM_UPGRADE') / 100, c.stadium.discount.talentMax);
  const covered = new Set(c.talents.effects.flatMap((e) => e.nodes));
  covered.add(c.talents.syndicateNode);
  assert.strictEqual(covered.size, c.talents.count);
});

test('T3: stadium price is clamped at the global floor', () => {
  const d = c.stadium.discount, base = 2000000;
  const sub = base * (1 - d.talentMax) * d.bundleAll4Multiplier;
  const facility = Math.max(sub, base * d.facilityComboFloor);
  assert.strictEqual(Math.round(Math.max(facility * (1 - 0.18), base * d.globalFloor)), 1300000);
});

test('every division boundary moves the same number of clubs up and down', () => {
  const d = c.pyramid.divisions;
  for (let i = 0; i < d.length - 1; i++)
    assert.strictEqual(d[i].autoRelegateRanks.length, d[i + 1].autoPromoteRanks.length, d[i].id);
});

test('tiebreakers and freeze rule are as approved', () => {
  assert.deepStrictEqual(c.pyramid.tiebreakers, ['points', 'goalDifference', 'goalsFor']);
  assert.strictEqual(c.streak.leaderboard.excludeFromCrIfBoughtFreezeUsed, true);
});

test('approved Phase 3 rules are active and consistent', () => {
  assert.strictEqual(c.proposals, undefined);
  const part = (x) => x > 0 && x < 1;
  for (const [kind, v] of Object.entries(c.var.triggers)) assert.ok(part(v.review) && part(kind === 'goal' ? v.close : v.overturn));
  assert.strictEqual(c.var.maxReviewsPerMatch, 2);
  assert.strictEqual(c.ulc.matchDays.length, 6);
  const m = c.match, max = (r) => r[1];
  assert.strictEqual(m.preMatchSeconds[0] + m.halfTimeSeconds[0] + 2 * m.halfSeconds, m.lengthSeconds[0]);
  assert.strictEqual(max(m.preMatchSeconds) + max(m.halfTimeSeconds) + 2 * m.halfSeconds + m.maxStoppageSeconds +
    c.var.maxReviewsPerMatch * max(c.var.durationSeconds), m.lengthSeconds[1]);
});

test('starter squad config fills exactly the base squad', () => {
  const total = Object.values(c.newClub.composition).reduce((a, b) => a + b, 0);
  assert.strictEqual(total, c.newClub.squadSize);
  assert.strictEqual(c.newClub.staffRoles.length, c.newClub.tier1Staff);
});
