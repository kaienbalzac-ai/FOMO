'use strict';
// The live server runs this every minute; use it by hand when that is not running.
const { Pool } = require('pg');
const { rollover } = require('../src/season');

async function main() {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  console.log(`settled ${(await rollover(pool)).length} season(s)`);
  await pool.end();
}
main().catch((e) => { console.error(e.message); process.exit(1); });
