'use strict';
// Usage: DATABASE_URL=... npm run season -- <year> <season 1-13>
const { Pool } = require('pg');
const { config } = require('../../shared/rules');
const { createSeason, scheduleLeagues, drawCupRound } = require('../src/schedule');

async function main() {
  const [year, number] = process.argv.slice(2).map(Number);
  if (!year || !(number >= 1 && number <= 13)) throw new Error('usage: schedule-season <year> <1-13>');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const found = (await pool.query('SELECT id FROM seasons WHERE year=$1 AND number=$2', [year, number])).rows[0];
  const seasonId = found?.id ?? await createSeason(pool, year, number);
  for (const { id } of config.continents) {
    const done = (await pool.query('SELECT 1 FROM leagues WHERE season_id=$1 AND continent=$2 LIMIT 1', [seasonId, id])).rows.length;
    if (!done) await scheduleLeagues(pool, seasonId, id);
    await drawCupRound(pool, seasonId, id);
    console.log(`${id} scheduled`);
  }
  await pool.end();
}
main().catch((e) => { console.error(e.message); process.exit(1); });
