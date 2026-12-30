'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Pool } = require('pg');
const { empower, accounts, devAccount } = require('../src/power');

// Kept outside the repository, so the same login works every time
function devPassword() {
  const file = path.join(os.homedir(), '.fomo-dev-password');
  if (!fs.existsSync(file)) fs.writeFileSync(file, `fomo${crypto.randomInt(100000, 1000000)}${crypto.randomInt(100000, 1000000)}`, { mode: 0o600 });
  return fs.readFileSync(file, 'utf8').trim();
}

async function main() {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const name = process.argv[2], password = name ? null : devPassword(), now = new Date();
  const done = name ? await empower(pool, name, now) : await devAccount(pool, password, now);
  if (done) {
    console.log(`\nDONE: ${done.club} is ready.\n`);
    console.log(`  Username: ${done.username}${password ? `\n  Password: ${password}` : ''}\n`);
    console.log(`Level ${done.level} · ${done.cr.toLocaleString('en')} CR · ${done.diamonds} diamonds · room for 35 players · stadium and scouting finish at once\n`);
  } else {
    console.log(`\nThere is no account called "${name}".\nAccounts here: ${(await accounts(pool)).map((u) => u.username).join(', ') || 'none'}\n`);
    process.exitCode = 1;
  }
  await pool.end();
}
main().catch((e) => { console.error(e.message); process.exit(1); });
