'use strict';
// Run every minute (cron): plays all fixtures that are due.
const { Pool } = require('pg');
const { runDue } = require('../src/runner');

async function main() {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const { played, failed } = await runDue(pool);
  console.log(`played ${played.length}, failed ${failed.length}`);
  for (const f of failed) console.error(`fixture ${f.id}: ${f.error}`);
  await pool.end();
  process.exit(failed.length ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
