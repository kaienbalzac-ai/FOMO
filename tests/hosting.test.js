'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createTestPool } = require('./support/pool');
const { migrate, currentSeason, openFirstSeason } = require('../server/jobs/prepare');

const quiet = () => {};
let hasPg = true;
try { require.resolve('pg'); } catch { hasPg = false; }

test('the calendar gives thirteen seasons a year and leaves the last day to the next year', () => {
  const at = (s) => currentSeason(new Date(s));
  assert.deepEqual(at('2027-01-01T00:00:00Z'), { year: 2027, number: 1 });
  assert.deepEqual(at('2027-01-28T23:59:00Z'), { year: 2027, number: 1 });
  assert.deepEqual(at('2027-01-29T00:00:00Z'), { year: 2027, number: 2 });
  assert.deepEqual(at('2027-12-30T23:59:00Z'), { year: 2027, number: 13 });
  assert.deepEqual(at('2027-12-31T00:00:00Z'), { year: 2028, number: 1 });
});

test('a brand-new database is ready to play after one run, and a second run changes nothing', { skip: !hasPg && 'needs the pg driver' }, async () => {
  const { Pool } = require('pg');
  const outer = createTestPool();
  await outer.query('CREATE DATABASE hosting_test');
  const pool = new Pool({ host: process.env.PGHOST, user: process.env.PGUSER, database: 'hosting_test' });
  try {
    await migrate(pool, quiet);
    const at = new Date('2027-01-02T09:00:00Z'); // Oceania has played two matchdays, everyone else one
    assert.equal(await openFirstSeason(pool, at, quiet), true);
    const count = async (sql) => (await pool.query(sql)).rows[0].n;
    const finished = "SELECT count(*)::int AS n FROM fixtures WHERE status='FINISHED'";
    assert.ok(await count(finished) > 0);
    assert.equal(await count("SELECT count(*)::int AS n FROM fixtures WHERE status='SCHEDULED' AND kickoff_utc < '2027-01-02T09:00:00Z'"), 0);
    const before = [await count(finished), await count('SELECT count(*)::int AS n FROM fixtures'), await count('SELECT count(*)::int AS n FROM schema_migrations')];
    await migrate(pool, quiet);
    assert.equal(await openFirstSeason(pool, at, quiet), false);
    assert.deepEqual([await count(finished), await count('SELECT count(*)::int AS n FROM fixtures'), await count('SELECT count(*)::int AS n FROM schema_migrations')], before);
  } finally {
    await pool.end();
    await outer.query('DROP DATABASE IF EXISTS hosting_test');
    await outer.end();
  }
});
