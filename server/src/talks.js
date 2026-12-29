'use strict';
// Living players: once a day somebody may knock on the manager's door. What he wants comes from what really
// happened: how he played, how long he has sat on the bench, and who has noticed him.
const { config, utcDate, daysBetween } = require('../../shared/rules');
const { RULES, answersFor, silence } = require('../../shared/talks');
const { dailyDrift } = require('../../engine/morale');
const { transaction, HttpError } = require('./db');
const { post } = require('./inbox');
const { chance, fairFee, saleTerms, sellTo } = require('./transfers');

const HOUR = 3600000, DAY = 24 * HOUR;
const rows = async (db, sql, params) => (await db.query(sql, params)).rows;
const PLAYER = `p.id, p.name, p.position, p.ovr, p.potential, p.age, p.wage_cr AS "wageCr", p.contract_months AS months, p.personality, p.morale::float AS morale, p.morale_date::text AS morale_date`;
const FREE = `NOT EXISTS (SELECT 1 FROM player_loans l WHERE l.player_id=p.id AND l.ended_at_utc IS NULL)`;

async function changeMorale(db, player, by, now) {
  const today = utcDate(now);
  let morale = Number(player.morale);
  for (let d = player.morale_date ? daysBetween(player.morale_date, today) : 0; d > 0; d--) morale = dailyDrift(morale);
  await db.query('UPDATE players SET morale=$2, morale_date=$3 WHERE id=$1', [player.id, Math.max(0, Math.min(100, morale + by)), today]);
}

// Everyone's matches for this club lately: how many of the last few he played, and how well
async function lately(db, clubId) {
  const matches = await rows(db,
    `SELECT f.id FROM fixtures f WHERE f.status='FINISHED' AND f.competition IN ('LEAGUE','LOC_CUP','ULC','PLAYOFF') AND $1 IN (f.home_club_id, f.away_club_id)
      ORDER BY f.kickoff_utc DESC, f.id DESC LIMIT $2`, [clubId, RULES.formMatches]);
  const played = new Map();
  for (const r of await rows(db, 'SELECT player_id, count(*)::int AS apps, avg(rating)::float AS rating, sum(goals)::int AS goals FROM player_match_stats WHERE club_id=$1 AND fixture_id = ANY($2::bigint[]) GROUP BY player_id',
    [clubId, matches.map((m) => m.id)])) played.set(r.player_id, { ...r, rating: Number(r.rating) });
  return { count: matches.length, of: (id) => played.get(id) ?? { apps: 0, rating: null, goals: 0 } };
}

// The wishes that make sense today, best reason first
async function wishes(db, club, now) {
  const day = utcDate(now), form = await lately(db, club.id);
  if (form.count < RULES.formMatches) return []; // a new manager is left in peace at first
  const squad = await rows(db,
    `SELECT ${PLAYER} FROM players p WHERE p.club_id=$1 AND ${FREE}
        AND NOT EXISTS (SELECT 1 FROM player_talks t WHERE t.player_id=p.id AND t.club_id=$1 AND t.opened_at_utc > $2)
      ORDER BY p.ovr DESC, p.id`, [club.id, new Date(now - RULES.restDays * DAY).toISOString()]);
  const good = squad.slice(0, 14), found = [];
  const add = (player, kind, data) => found.push({ player, kind, data, luck: chance('talk', club.id, player.id, kind, day) });
  for (const p of squad) {
    const f = form.of(p.id);
    if (f.apps >= RULES.raise.apps && f.rating >= RULES.raise.rating) {
      const [low, high] = RULES.raise.pct;
      add(p, 'RAISE', { pct: Math.round(low + (high - low) * Math.min(1, (f.rating - RULES.raise.rating) / 0.6)), apps: f.apps, rating: Math.round(f.rating * 10) / 10, goals: f.goals });
    }
    if (f.apps >= 3 && Number(p.morale) >= RULES.contract.morale && p.months <= RULES.contract.months) add(p, 'CONTRACT', { months: 24, pct: RULES.contract.pct });
    if (f.apps === 0 && good.includes(p) && p.position !== 'GK') add(p, 'BENCHED', { matches: form.count });
  }
  for (const p of good.slice(0, 5)) if (p.position !== 'GK') add(p, 'OFFER', null);
  return found.sort((a, b) => a.luck - b.luck);
}

// A club that wants him now and can pay for it
async function buyerFor(db, club, player, day) {
  const [low, high] = RULES.offer.share;
  const fee = Math.round(fairFee(player) * (low + (high - low) * chance('offer', player.id, day)) / 100) * 100;
  const [buyer] = await rows(db,
    `SELECT c.id, c.name FROM clubs c WHERE c.user_id IS NULL AND c.nation IS NULL AND c.continent=$1 AND c.club_balance_cash >= $2
        AND EXISTS (SELECT 1 FROM players q WHERE q.club_id=c.id AND q.position=$3) ORDER BY md5(c.id::text || $4) LIMIT 1`, [club.continent, fee, player.position, `${player.id}${day}`]);
  return buyer ? { clubId: buyer.id, club: buyer.name, feeCr: fee } : null;
}

async function open(db, club, now) {
  const day = utcDate(now);
  const [{ n }] = await rows(db, 'SELECT count(*)::int AS n FROM player_talks WHERE club_id=$1 AND answer IS NULL', [club.id]);
  if (n >= RULES.maxOpen || chance('knock', club.id, day) >= RULES.chancePerDay) return 0;
  for (const wish of await wishes(db, club, now)) {
    let { data } = wish;
    if (wish.kind === 'OFFER') {
      data = await buyerFor(db, club, wish.player, day);
      if (!data || (await saleTerms(db, club.id, wish.player, now).catch((e) => { if (!(e instanceof HttpError)) throw e; return null; })) === null) continue;
    }
    const expires = new Date(now.getTime() + RULES.hours[wish.kind] * HOUR);
    const [t] = await rows(db, 'INSERT INTO player_talks(club_id, player_id, kind, data, opened_at_utc, expires_at_utc) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id',
      [club.id, wish.player.id, wish.kind, JSON.stringify(data), now.toISOString(), expires.toISOString()]);
    await post(db, club.user_id, 'TALK', `talk:${t.id}`, { talk: wish.kind, player: wish.player.name, club: data.club ?? null, hours: RULES.hours[wish.kind] }, now);
    return 1;
  }
  return 0;
}

// Now and then an academy boy grows overnight
async function wonder(db, club, now) {
  const day = utcDate(now);
  if (chance('wonder', club.id, day) >= RULES.wonder.chancePerDay) return;
  const [boy] = await rows(db, `SELECT p.id, p.name, p.potential FROM players p WHERE p.club_id=$1 AND p.age<=$2 AND p.potential<=$3 AND ${FREE} ORDER BY md5(p.id::text || $4) LIMIT 1`,
    [club.id, RULES.wonder.maxAge, 95 - RULES.wonder.potential, day]);
  if (!boy) return;
  await db.query('UPDATE players SET potential=potential+$2 WHERE id=$1', [boy.id, RULES.wonder.potential]);
  await post(db, club.user_id, 'WONDERKID', `wonder:${day}`, { player: boy.name, by: RULES.wonder.potential }, now);
}

// Talks nobody answered, and promises that were kept or broken
async function settle(db, club, now) {
  for (const t of await rows(db, `SELECT t.id, t.kind, ${PLAYER.replace('p.id,', 'p.id AS pid,')} FROM player_talks t JOIN players p ON p.id=t.player_id WHERE t.club_id=$1 AND t.answer IS NULL AND t.expires_at_utc <= $2 ORDER BY t.id`, [club.id, now.toISOString()])) {
    const player = { ...t, id: t.pid }, morale = t.kind === 'OFFER' ? 0 : silence(player);
    await db.query("UPDATE player_talks SET answer='NONE', answered_at_utc=$2, result=$3 WHERE id=$1", [t.id, now.toISOString(), JSON.stringify({ morale })]);
    if (morale) await changeMorale(db, player, morale, now);
  }
  for (const t of await rows(db,
    `SELECT t.id, t.answered_at_utc, t.promise_until_utc, ${PLAYER.replace('p.id,', 'p.id AS pid,')}, p.club_id=$1 AS here,
            EXISTS (SELECT 1 FROM player_match_stats s JOIN fixtures f ON f.id=s.fixture_id WHERE s.player_id=p.id AND s.club_id=$1 AND f.kickoff_utc > t.answered_at_utc) AS kept
       FROM player_talks t JOIN players p ON p.id=t.player_id WHERE t.club_id=$1 AND t.promise_until_utc IS NOT NULL ORDER BY t.id`, [club.id])) {
    if (!t.kept && t.here && t.promise_until_utc > now) continue;
    await db.query('UPDATE player_talks SET promise_until_utc=NULL WHERE id=$1', [t.id]);
    if (!t.here) continue;
    const morale = t.kept ? RULES.promise.kept : RULES.promise.broken;
    await changeMorale(db, { ...t, id: t.pid }, morale, now);
    await post(db, club.user_id, 'PROMISE', `promise:${t.id}`, { player: t.name, kept: t.kept, morale }, now);
  }
}

const lockClub = async (db, where, value) => {
  await db.query(`SELECT id FROM users WHERE id=(SELECT user_id FROM clubs WHERE ${where}=$1) FOR UPDATE`, [value]);
  return (await rows(db, `SELECT id, user_id, continent, talks_date::text AS talks_date FROM clubs WHERE ${where}=$1 AND user_id IS NOT NULL FOR UPDATE`, [value]))[0];
};

// Once a day for every manager. Safe to run as often as you like.
async function dailyTalks(pool, now) {
  const today = utcDate(now);
  let opened = 0;
  for (const { id } of await rows(pool,
    `SELECT c.id FROM clubs c WHERE c.user_id IS NOT NULL AND ((c.talks_date IS NULL OR c.talks_date < $1::date)
        OR EXISTS (SELECT 1 FROM player_talks t WHERE t.club_id=c.id AND ((t.answer IS NULL AND t.expires_at_utc <= $2) OR t.promise_until_utc <= $2))) ORDER BY c.id`, [today, now.toISOString()])) {
    opened += await transaction(pool, async (db) => {
      const club = await lockClub(db, 'id', id);
      if (!club) return 0;
      await settle(db, club, now);
      if (club.talks_date && club.talks_date >= today) return 0;
      await db.query('UPDATE clubs SET talks_date=$2 WHERE id=$1', [id, today]);
      await wonder(db, club, now);
      return open(db, club, now);
    });
  }
  return opened;
}

const view = (t) => {
  const player = { id: t.pid, name: t.name, position: t.position, ovr: t.ovr, age: Number(t.age), wageCr: Number(t.wageCr), months: t.months, morale: Math.round(t.morale), personality: t.personality };
  return { id: String(t.id), kind: t.kind, data: t.data, player, openedAtUtc: t.opened_at_utc.toISOString(), expiresAtUtc: t.expires_at_utc.toISOString(),
    answer: t.answer, result: t.result, silence: t.kind === 'OFFER' ? 0 : silence(player), answers: t.answer ? [] : answersFor(t, player) };
};
const LISTED = `SELECT t.*, ${PLAYER.replace('p.id,', 'p.id AS pid,')} FROM player_talks t JOIN players p ON p.id=t.player_id`;

async function talksView(db, userId, now) {
  const [club] = await rows(db, 'SELECT id FROM clubs WHERE user_id=$1', [userId]);
  if (!club) throw new HttpError(404, 'CLUB_NOT_FOUND');
  return {
    open: (await rows(db, `${LISTED} WHERE t.club_id=$1 AND t.answer IS NULL AND t.expires_at_utc > $2 ORDER BY t.expires_at_utc`, [club.id, now.toISOString()])).map(view),
    past: (await rows(db, `${LISTED} WHERE t.club_id=$1 AND t.answer IS NOT NULL ORDER BY t.answered_at_utc DESC LIMIT 10`, [club.id])).map(view),
  };
}

function answer(pool, userId, id, body, now) {
  return transaction(pool, async (db) => {
    const club = await lockClub(db, 'user_id', userId);
    if (!club) throw new HttpError(404, 'CLUB_NOT_FOUND');
    const [t] = await rows(db, `${LISTED} WHERE t.id=$1 AND t.club_id=$2 FOR UPDATE OF t, p`, [id, club.id]);
    if (!t) throw new HttpError(404, 'TALK_NOT_FOUND');
    if (t.answer || t.expires_at_utc <= now) throw new HttpError(409, 'TALK_OVER');
    const talk = view(t), choice = talk.answers.find((a) => a.id === body?.answer);
    if (!choice) throw new HttpError(400, 'BAD_ANSWER');
    if ((await rows(db, 'SELECT 1 FROM players WHERE id=$1 AND club_id=$2', [t.pid, club.id])).length === 0) throw new HttpError(409, 'TALK_OVER');
    let { morale, wageCr } = choice, taken = true;
    if (choice.gamble) { // half a raise: some are content with it
      taken = chance('half', t.id) < RULES.halfAccepted;
      morale = taken ? 4 : Math.round(silence(talk.player) / 2);
      if (!taken) wageCr = undefined;
    }
    const result = { morale, ...(wageCr && { wageCr }), ...(choice.gamble && { taken }) };
    if (choice.sale) {
      const player = { id: t.pid, name: t.name, position: t.position, ovr: t.ovr, potential: t.potential };
      await sellTo(db, { userId, club, player, offer: { ...t.data, jackpot: false }, now });
      Object.assign(result, { club: t.data.club, feeCr: t.data.feeCr });
    } else {
      if (wageCr) await db.query('UPDATE players SET wage_cr=$2 WHERE id=$1', [t.pid, wageCr]);
      if (choice.months) await db.query('UPDATE players SET contract_months=contract_months+$2 WHERE id=$1', [t.pid, choice.months]);
      if (morale) await changeMorale(db, { id: t.pid, morale: t.morale, morale_date: t.morale_date }, morale, now);
    }
    await db.query('UPDATE player_talks SET answer=$2, answered_at_utc=$3, result=$4, promise_until_utc=$5 WHERE id=$1',
      [t.id, choice.id, now.toISOString(), JSON.stringify(result), choice.promise ? new Date(now.getTime() + RULES.promise.days * DAY).toISOString() : null]);
    return { status: 200, body: { result, ...await talksView(db, userId, now) } };
  });
}

module.exports = { dailyTalks, talksView, answer };
