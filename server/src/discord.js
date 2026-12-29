'use strict';
// Posts the top three of a finished cup to a Discord channel, with their badges. The owner puts the channel's
// webhook address in DISCORD_WEBHOOK_URL; without it nothing is sent and nothing breaks.
const { dayOf } = require('./cups');

const MEDAL = { 1: '🥇', 2: '🥈', 3: '🥉' };
const THEME = { KNOCKOUT: 'Knockout Cup', YOUTH: 'Youth Cup', FORMATION: 'Formation Cup', PENALTY: 'Penalty Cup', WORLD: 'World Cup' };
const clean = (text) => String(text).replace(/[@`*_~|>\\[\]()<]/g, '').slice(0, 60); // a club name must not ping anyone or make a link

function announcement(cup, places) {
  const title = cup.kind === 'WORLD' ? 'World Cup' : `${cup.kind === 'INVITE' ? 'Invitational' : THEME[cup.theme]}${cup.tier === 'ALL' ? '' : ` · ${cup.tier === 'PRO' ? 'Pro' : 'Rookie'}`}`;
  const files = [];
  const embeds = places.map((p) => {
    const logo = /^data:image\/(png|jpeg);base64,(.+)$/.exec(p.logo ?? '');
    const embed = { color: { 1: 0xfacc15, 2: 0xc0c0c8, 3: 0xb87333 }[p.place], title: `${MEDAL[p.place]} ${clean(p.name)}`,
      description: `${p.manager ? `Manager: ${clean(p.manager)}\n` : ''}${p.cr ? `${p.cr.toLocaleString('en')} CR` : ''}` };
    if (logo) {
      const name = `place${p.place}-${files.length}.${logo[1] === 'jpeg' ? 'jpg' : 'png'}`;
      files.push({ name, type: `image/${logo[1]}`, bytes: Buffer.from(logo[2], 'base64') });
      embed.thumbnail = { url: `attachment://${name}` };
    }
    return embed;
  });
  return { payload: { username: 'FOMO', content: `🏆 **${title}** · ${dayOf(cup.day)}`, embeds, allowed_mentions: { parse: [] } }, files };
}

async function announce(pool, { url = process.env.DISCORD_WEBHOOK_URL, send = fetch, now, log = console.error }) {
  if (!url) return 0;
  // Only fresh results: switching this on must not flood the channel with old cups
  const { rows: done } = await pool.query("SELECT * FROM cups WHERE status='DONE' AND announced_at_utc IS NULL AND finished_at_utc > $1 ORDER BY finished_at_utc LIMIT 3", [new Date(now - 86400000).toISOString()]);
  let sent = 0;
  for (const cup of done) {
    const { rows } = await pool.query(
      `SELECT e.place, e.prize_cr::int AS cr, c.name, c.logo_data AS logo, u.username AS manager FROM cup_entries e JOIN clubs c ON c.id=e.club_id LEFT JOIN users u ON u.id=COALESCE(c.user_id, c.coach_user_id)
        WHERE e.cup_id=$1 AND e.place <= 3 ORDER BY e.place, c.name`, [cup.id]);
    const { payload, files } = announcement(cup, rows), form = new FormData();
    form.append('payload_json', JSON.stringify(payload));
    files.forEach((f, i) => form.append(`files[${i}]`, new Blob([f.bytes], { type: f.type }), f.name));
    try {
      const res = await send(url, { method: 'POST', body: form, signal: AbortSignal.timeout(10000) });
      if (!res.ok) { log(`Discord refused the cup news: ${res.status}`); break; } // the next minute tries again
    } catch (err) { log(`Discord could not be reached: ${err.name}`); break; }
    await pool.query('UPDATE cups SET announced_at_utc=$2 WHERE id=$1', [cup.id, now.toISOString()]);
    sent += 1;
  }
  return sent;
}

module.exports = { announce, announcement };
