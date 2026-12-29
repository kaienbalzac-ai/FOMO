'use strict';
// Hosting runs this before each new version starts: applies new migrations, and on a brand-new database
// opens the current season and plays the matches it has already missed. Safe to run again.
const fs = require('node:fs');
const path = require('node:path');
const { config } = require('../../shared/rules');
const { createSeason, scheduleLeagues, drawCupRound } = require('../src/schedule');
const { transaction } = require('../src/db');
const { runDue } = require('../src/runner');

const DIR = path.join(__dirname, '../db/migrations');
const SEASONS = 13; // a year

// Same table and order as scripts/migrate.sh, without needing psql
async function migrate(pool, log = console.log) {
  await pool.query('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())');
  const done = new Set((await pool.query('SELECT name FROM schema_migrations')).rows.map((r) => r.name));
  for (const name of fs.readdirSync(DIR).filter((f) => f.endsWith('.sql')).sort()) {
    if (done.has(name)) continue;
    await transaction(pool, async (db) => {
      await db.query(fs.readFileSync(path.join(DIR, name), 'utf8'));
      await db.query('INSERT INTO schema_migrations(name) VALUES ($1)', [name]);
    });
    log(`applied ${name}`);
  }
}

// The last day or two of a year belong to no season, so they count towards the next one
function currentSeason(at) {
  const year = at.getUTCFullYear();
  const number = Math.floor((at - Date.UTC(year, 0, 1)) / 86400000 / config.calendar.season_days) + 1;
  return number > SEASONS ? { year: year + 1, number: 1 } : { year, number };
}

// Later seasons are opened by the server itself. Finishes the job if an earlier try stopped halfway.
async function openFirstSeason(pool, at = new Date(), log = console.log) {
  const seasons = (await pool.query('SELECT id, status FROM seasons ORDER BY id LIMIT 2')).rows;
  if (seasons.length > 1 || (seasons[0] && seasons[0].status !== 'ACTIVE')) return false;
  const missing = [];
  for (const { id } of config.continents) {
    const found = (await pool.query('SELECT 1 FROM leagues WHERE continent=$1 LIMIT 1', [id])).rows.length;
    if (!found) missing.push(id);
  }
  if (!missing.length) return false;
  const { year, number } = currentSeason(at);
  const seasonId = seasons[0]?.id ?? await createSeason(pool, year, number);
  for (const id of missing) {
    await scheduleLeagues(pool, seasonId, id);
    await drawCupRound(pool, seasonId, id);
  }
  log(`opened season ${number} of ${year}`);
  const { played, failed } = await runDue(pool, at);
  log(`played ${played.length} missed matches, ${failed.length} failed`);
  return true;
}

async function main() {
  const { Pool } = require('pg');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  await migrate(pool);
  await openFirstSeason(pool);
  await pool.end();
}
if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });

module.exports = { migrate, currentSeason, openFirstSeason };
