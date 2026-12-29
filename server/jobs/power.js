'use strict';
const { Pool } = require('pg');
const { empower, accounts } = require('../src/power');

async function main() {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const name = process.argv[2], done = name ? await empower(pool, name, new Date()) : null;
  if (done) console.log(`\nDONE: ${done.username} (${done.club}) is now an admin.\nLevel ${done.level} · ${done.cr.toLocaleString('en')} CR · ${done.diamonds} diamonds · ${done.matches} assistant matches · every look and pass\n`);
  else {
    const all = await accounts(pool);
    console.log(name ? `\nThere is no account called "${name}".` : '\nWrite your username after the command: bash scripts/power.sh USERNAME');
    console.log(all.length ? `Accounts here: ${all.map((u) => u.username).join(', ')}\n` : 'There are no accounts yet. Register in the game first.\n');
    process.exitCode = 1;
  }
  await pool.end();
}
main().catch((e) => { console.error(e.message); process.exit(1); });
