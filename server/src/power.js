'use strict';
// Test powers for the owner's own account. Reached only from the server's terminal (scripts/power.sh), never over the web.
const { config } = require('../../shared/rules');
const { SKINS } = require('../../shared/stadiumSkins');
const { transaction } = require('./db');
const { creditClub, awardXp } = require('./progression');
const { giveDiamonds } = require('./diamonds');
const { PASSES } = require('./skins');

const CR = 1e9, DIAMONDS = 10000, MATCHES = 1000, XP = 150000;

const accounts = async (db) => (await db.query('SELECT u.id, u.username, u.role, c.name AS club FROM users u JOIN clubs c ON c.user_id=u.id ORDER BY u.username')).rows;

// Money, diamonds, matches and levels are filled up to the amounts above, so running it again is a refill
async function empower(pool, username, now) {
  return transaction(pool, async (db) => {
    const user = (await accounts(db)).find((u) => u.username.toLowerCase() === String(username).toLowerCase());
    if (!user) return null;
    await db.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [user.id]);
    await db.query("UPDATE users SET role='ADMIN' WHERE id=$1", [user.id]);
    const [c] = (await db.query('SELECT id, club_balance_cash::float8 AS cr FROM clubs WHERE user_id=$1 FOR UPDATE', [user.id])).rows;
    if (user.role !== 'ADMIN') await awardXp(db, user.id, XP, 'ADMIN_GRANT');
    if (c.cr < CR) await creditClub(db, user.id, Math.ceil(CR - c.cr), 'ADMIN_FUND_INJECTION');
    const [u] = (await db.query('SELECT diamonds FROM users WHERE id=$1', [user.id])).rows;
    await giveDiamonds(db, user.id, Math.max(0, DIAMONDS - u.diamonds), 'ADMIN', now);
    await db.query('UPDATE clubs SET assistant_matches=GREATEST(assistant_matches,$2) WHERE id=$1', [c.id, MATCHES]);
    for (const s of SKINS) await db.query('INSERT INTO user_looks(user_id, look, got_at_utc) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [user.id, s.id, now.toISOString()]);
    for (const p of PASSES) await db.query('INSERT INTO user_passes(user_id, pass, given_by, given_at_utc) VALUES ($1,$2,$1,$3) ON CONFLICT DO NOTHING', [user.id, p, now.toISOString()]);
    // Whatever is being built is ready now, and the players are fresh
    await db.query('UPDATE stadium_stands SET construction_finish_utc=$2 WHERE user_id=$1 AND upgrade_in_progress', [user.id, now.toISOString()]);
    await db.query('UPDATE players SET energy=100 WHERE club_id=$1', [c.id]);
    await db.query(`INSERT INTO admin_audit_log(admin_user_id, action_type, target_user_id, metadata, created_at_utc) VALUES ($1,'TEST_POWERS',$1,'{}',$2)`, [user.id, now.toISOString()]);
    const [after] = (await db.query('SELECT u.level, u.diamonds, c.club_balance_cash::float8 AS cr, c.assistant_matches AS matches FROM users u JOIN clubs c ON c.user_id=u.id WHERE u.id=$1', [user.id])).rows;
    return { username: user.username, club: user.club, ...after };
  });
}
module.exports = { empower, accounts, CR, DIAMONDS, MATCHES };
