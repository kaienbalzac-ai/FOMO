'use strict';
const crypto = require('node:crypto');
const { config, utcDate, daysBetween } = require('../../shared/rules');
const { replay } = require('../../engine/match');
const { pickDualLineup } = require('../../engine/lineup');
const { applyResult, dailyDrift } = require('../../engine/morale');
const { transaction } = require('./db');
const { drawCupRound } = require('./schedule');
const { advanceUlc } = require('./ulc');
const { runMatch } = require('../../engine/assistant');
const { ordersFor } = require('./assistant');
const { loadStanding, gateOf } = require('./reputation');
const { settleMatch } = require('./ranked');
const { clauseDue } = require('../../shared/contracts');
const { creditClub } = require('./progression');
const RANKED = config.ranked;
const { cupRules, payCupMatch, advanceCup, cupIdOf } = require('./cups');
const { payRewards, payFriendly } = require('./rewards');
const {
  definitions: tacticsConfig, style: getStyle, styleFit, defaultInstructions, normalizeInstructions,
  assessTactics, resolvePlayerTactics,
} = require('../../shared/tactics');
const { loadClubTactics, loadTacticalContext } = require('./tactics');
const { recoverEnergy, spendEnergy } = require('./energy');
const { post } = require('./inbox');
const { learnFromMatch, plain, understandingOf } = require('./understanding');
const { matchModifier } = require('../../shared/understanding');
const { buildHighlights } = require('../../engine/highlights');
const { saveMatchStats } = require('./stats');
const { loadReadiness } = require('./preparation');
const { fillNumbers } = require('./numbers');
const { keepFinal } = require('./watch');
const { weatherOf } = require('../../shared/weather');

// Cup, playoff and ULC knockout ties must produce a winner; ULC group matches may be drawn
const OUTSIDE = new Set(['FRIENDLY', 'QUICK', 'WORLD_CUP', 'RANKED']); // saved like any match, but they leave the season alone
const isKnockout = (f) => f.competition === 'QUICK' || (f.competition === 'WORLD_CUP' && f.cup_stage !== 'GROUP') || f.competition === 'LOC_CUP' || f.competition === 'PLAYOFF' || (f.competition === 'ULC' && f.stage !== 'GROUP');

const FIXTURE_COLUMNS = `f.id, f.season_id, f.competition, f.league_id, f.matchday, f.home_club_id, f.away_club_id,
  f.kickoff_utc, (SELECT continent FROM clubs WHERE id = f.home_club_id) AS continent,
  (SELECT division FROM leagues WHERE id = f.league_id) AS division,
  (SELECT stage FROM ulc_fixtures WHERE fixture_id = f.id) AS stage, (SELECT stage FROM cup_ties WHERE fixture_id = f.id) AS cup_stage`;
const MIN_PARTNERSHIP_APPEARANCE_MINUTES = 10;

// Earliest due fixture whose two clubs have nothing older still waiting. A friendly never holds up a real match.
async function claimFixture(db, now, skip) {
  const params = [now.toISOString(), ...skip];
  // A fixture that failed is left out, and must not hold back the matches after it
  const marks = skip.map((_, i) => `$${i + 2}`).join(',');
  const notSkipped = (alias) => (skip.length ? `AND ${alias}.id NOT IN (${marks})` : '');
  const { rows } = await db.query(
    `SELECT ${FIXTURE_COLUMNS}
       FROM fixtures f
      WHERE f.status='SCHEDULED' AND f.kickoff_utc <= $1 ${notSkipped('f')}
        AND NOT EXISTS (SELECT 1 FROM fixtures e WHERE e.status IN ('SCHEDULED','LIVE') AND e.kickoff_utc < f.kickoff_utc ${notSkipped('e')}
              AND (e.competition NOT IN ('FRIENDLY','RANKED') OR f.competition IN ('FRIENDLY','RANKED'))
              AND (e.home_club_id IN (f.home_club_id, f.away_club_id) OR e.away_club_id IN (f.home_club_id, f.away_club_id)))
      ORDER BY f.kickoff_utc, f.id LIMIT 1 FOR UPDATE OF f SKIP LOCKED`, params);
  return rows[0];
}

// Loads a squad and applies the daily pull toward neutral morale up to the match date.
async function loadSquad(db, clubId, date, kickoffUtc, cup = null) {
  // A nation plays with the men it called up, wherever they earn their living
  const nation = cup?.kind === 'WORLD', ranked = cup?.kind === 'RANKED', fit = nation || ranked;
  const { rows } = await db.query(
    `SELECT p.id, p.name, p.position, p.age, p.ovr, p.attributes, p.energy, p.morale, p.morale_date::text AS morale_date,
            (p.suspended_matches > 0 OR COALESCE(p.injured_until_utc > $2, FALSE)) AS unavailable,
            p.preferred_foot, p.traits, h.consistency, h.dirtiness,
            EXISTS (SELECT 1 FROM player_loans l JOIN clubs c ON c.id=l.borrower_club_id
                     WHERE l.player_id=p.id AND l.ended_at_utc IS NULL AND l.borrower_club_id=p.club_id AND c.user_id IS NULL) AS promised
       FROM players p LEFT JOIN player_hidden h ON h.player_id = p.id
      WHERE ${nation ? 'p.id IN (SELECT player_id FROM nation_squads WHERE club_id = $1 AND cup_id = $3)' : 'p.club_id = $1'} ORDER BY p.id FOR UPDATE OF p`,
    [clubId, kickoffUtc.toISOString(), ...(nation ? [cup.cupId] : [])]);
  // In the Youth Cup older players are far below their best, so the young ones decide it
  const weaker = (p) => (cup?.theme === 'YOUTH' && Number(p.age) > config.cups.youthAge ? config.cups.overagePenalty : 0);
  return rows.map((p) => {
    let morale = Number(p.morale);
    for (let d = p.morale_date ? daysBetween(p.morale_date, date) : 0; d > 0; d--) morale = dailyDrift(morale);
    // Ranked is about tactics: nobody is better than the cap, and everyone is fit
    const less = ranked ? Math.max(0, p.ovr - RANKED.abilityCap) : weaker(p);
    return {
      id: p.id, name: p.name, position: p.position, ovr: Math.max(1, p.ovr - less),
      attributes: less ? Object.fromEntries(Object.entries(p.attributes).map(([k, v]) => [k, Math.max(1, Number(v) - less)])) : p.attributes,
      energy: fit ? 100 : Number(p.energy), morale: fit ? config.morale.neutral : morale, unavailable: fit ? false : p.unavailable,
      preferredFoot: p.preferred_foot,
      traits: p.traits ?? [],
      ...(p.promised && { promised: true }),
      hidden: { consistency: p.consistency ?? 50, dirtiness: p.dirtiness ?? 50 },
    };
  });
}

async function moraleContext(db, clubId) {
  const north = (await db.query(
    `SELECT s.level FROM stadium_stands s JOIN clubs c ON c.user_id = s.user_id WHERE c.id=$1 AND s.side='NORTH'`, [clubId])).rows[0];
  const nodes = (await db.query(
    'SELECT t.node_id FROM talent_unlocks t JOIN clubs c ON c.user_id = t.user_id WHERE c.id=$1', [clubId])).rows;
  const unlocked = new Set(nodes.map((n) => n.node_id));
  const lossMoraleReductionPct = config.talents.effects.filter((e) => e.effect === 'LOSS_MORALE')
    .reduce((sum, e) => sum - e.perNode * e.nodes.filter((n) => unlocked.has(n)).length, 0);
  return { northLevel: north?.level ?? 0, lossMoraleReductionPct };
}

async function loadPartnerships(db, clubId, players) {
  const ids = players.map((player) => player.id);
  if (ids.length < 2) return [];
  const rows = (await db.query(
    `SELECT player_a_id, player_b_id, adjacent_appearances, adjacent_minutes
       FROM club_player_partnerships
      WHERE club_id=$1 AND player_a_id=ANY($2::uuid[]) AND player_b_id=ANY($2::uuid[])`,
    [clubId, ids])).rows;
  return rows.map((row) => ({
    playerAId: row.player_a_id,
    playerBId: row.player_b_id,
    strength: Math.min(100, row.adjacent_appearances * 8 + Math.floor(row.adjacent_minutes / 10)),
  }));
}

const insertRows = (db, sql, rows) => (rows.length ? db.query(sql, [JSON.stringify(rows)]) : null);

// Users before clubs, each in id order: the same order daily claims use, so no deadlocks
async function lockParties(db, f) {
  const ids = [f.home_club_id, f.away_club_id];
  await db.query('SELECT id FROM users WHERE id IN (SELECT user_id FROM clubs WHERE id IN ($1,$2)) ORDER BY id FOR UPDATE', ids);
  await db.query('SELECT id FROM clubs WHERE id IN ($1,$2) ORDER BY id FOR UPDATE', ids);
}

// Snapshots both squads and records the match before the first tick.
async function prepareFixture(db, f, startedAt, lease = null) {
  await lockParties(db, f);
  const date = utcDate(f.kickoff_utc);
  const clubs = { home: f.home_club_id, away: f.away_club_id };
  const lineups = {}, tiers = {}, tactics = {};
  await recoverEnergy(db, date, Object.values(clubs));
  const cup = f.cup_stage ? await cupRules(db, f.id) : f.competition === 'RANKED' ? { kind: 'RANKED' } : null;
  for (const [side, clubId] of Object.entries(clubs)) {
    const squad = await loadSquad(db, clubId, date, f.kickoff_utc, cup);
    // A nation plays the way its coach's own club does
    const [{ coach }] = (await db.query('SELECT (SELECT o.id FROM clubs o WHERE o.user_id=c.coach_user_id) AS coach FROM clubs c WHERE c.id=$1', [clubId])).rows;
    const saved = await loadClubTactics(db, coach ?? clubId);
    const staffContext = await loadTacticalContext(db, coach ?? clubId);
    const primaryIndex = saved.profiles.find((item) => item.isPrimary)?.slotIndex ?? 1;
    const profile = saved.profiles.find((item) => item.slotIndex === primaryIndex);
    const slotIndex = profile?.slotIndex ?? primaryIndex;
    const formationIpId = cup?.formation ?? profile?.formationIpId ?? tacticsConfig.defaultFormation;
    const formationOopId = cup?.formation ?? profile?.formationOopId ?? tacticsConfig.defaultFormation;
    // Someone else's shape, or other players: the best eleven is picked for it
    const own = !cup?.formation && !coach && cup?.theme !== 'YOUTH';
    const instructions = normalizeInstructions(profile?.instructions ?? defaultInstructions());
    const oppositionInstructions = profile?.oppositionInstructions ?? [];
    const setPiecePlan = profile?.setPiecePlan ?? tacticsConfig.setPieces.defaultPlan;
    const captainPriority = profile?.captainPriority ?? [];
    lineups[side] = pickDualLineup(squad,
      { formationId: formationIpId, slots: (own && saved.slots.get(`${slotIndex}:IP`)) || null },
      { formationId: formationOopId, slots: (own && saved.slots.get(`${slotIndex}:OOP`)) || null });
    await fillNumbers(db, clubId, lineups[side].starters.map((p) => p.id));
    const partnerships = await loadPartnerships(db, clubId, lineups[side].starters);
    const ready = await loadReadiness(db, clubId, f.id, partnerships, staffContext, startedAt);
    const styleId = profile?.styleId ?? tacticsConfig.defaultStyle;
    const known = await understandingOf(db, clubId, profile);
    const preset = getStyle(styleId);
    const playerTactics = resolvePlayerTactics(lineups[side], profile?.playerTactics ?? {}, instructions);
    const selectedStyleFit = styleFit(lineups[side].starters, styleId);
    const assessment = assessTactics(
      lineups[side].starters,
      lineups[side].inPossession.starters,
      lineups[side].outOfPossession.starters,
      instructions,
      {
        playerTactics,
        oppositionInstructions,
        staffContributions: staffContext.staffContributions,
        managerReputation: staffContext.managerReputation,
        philosophyAlignment: selectedStyleFit.rating,
        familiarity: known.mean,
      },
    );
    tactics[side] = {
      choices: plain(profile),
      slotIndex,
      primary: true,
      styleId,
      style: preset,
      instructions,
      complexity: assessment.complexity,
      pillars: assessment.pillars,
      effectiveness: assessment.effectiveness,
      staffContributions: staffContext.staffContributions,
      managerReputation: staffContext.managerReputation,
      nextMatchInfo: {
        ...staffContext.nextMatchInfo, readiness: ready,
        preparationModifier: staffContext.nextMatchInfo.preparationModifier + ready.bonusPct / 100 + matchModifier(known.mean),
      },
      playerTactics,
      oppositionInstructions,
      setPiecePlan,
      captainPriority,
      partnerships,
      styleFit: selectedStyleFit,
      inPossession: {
        formationId: formationIpId,
        slots: lineups[side].inPossession.starters.map(({ id, slot, slotPosition, x, y, familiarity, familiarityPenaltyPct }) => ({
          slotId: slot, playerId: id, position: slotPosition, x, y, familiarity, familiarityPenaltyPct,
        })),
      },
      outOfPossession: {
        formationId: formationOopId,
        slots: lineups[side].outOfPossession.starters.map(({ id, slot, slotPosition, x, y, familiarity, familiarityPenaltyPct }) => ({
          slotId: slot, playerId: id, position: slotPosition, x, y, familiarity, familiarityPenaltyPct,
        })),
      },
    };
    const division = (await db.query('SELECT current_division FROM clubs WHERE id=$1', [clubId])).rows[0].current_division;
    tiers[side] = config.pyramid.divisions.find((d) => d.id === division).tier;
  }
  const orders = {};
  for (const [side, clubId] of Object.entries(clubs)) orders[side] = await ordersFor(db, clubId);
  const seed = crypto.randomBytes(32).toString('hex');
  // A big, full stadium lifts its own team a little. Cups on neutral ground and friendly matches have none of it.
  const standing = f.competition === 'LEAGUE' || f.competition === 'LOC_CUP' ? await loadStanding(db, clubs.home) : null;
  const homeEdge = standing ? Math.round((standing.input.levels.reduce((a, b) => a + b, 0) / standing.input.levels.length - 1) / 4 * gateOf(standing, f.id).fill * 100) / 100 : 0;
  const setup = {
    ...(homeEdge > 0 && { homeEdge }),
    matchId: String(f.id), seed, competition: f.competition, knockout: isKnockout(f), weather: weatherOf(f.id), ...(cup?.theme === 'PENALTY' && { penaltiesOnly: true }), ...(cup?.formation && { fixedFormation: cup.formation }),
    home: { divisionTier: tiers.home, ...lineups.home, tactics: tactics.home, ...(orders.home.length && { orders: orders.home }) },
    away: { divisionTier: tiers.away, ...lineups.away, tactics: tactics.away, ...(orders.away.length && { orders: orders.away }) },
  };
  await db.query(
    `INSERT INTO matches(fixture_id, seed, engine_version, config_version, setup, started_at_utc, lease_owner, lease_until_utc)
     VALUES ($1, decode($2,'hex'), $3, $4, $5, $6, $7, $8)`,
    [f.id, seed, config.match.engineVersion, config.version, JSON.stringify(setup), startedAt.toISOString(),
      lease?.owner ?? null, lease?.until.toISOString() ?? null]);
  await insertRows(db,
    `INSERT INTO match_lineups(fixture_id, club_id, player_id, is_starter, controlled_by)
     SELECT * FROM jsonb_to_recordset($1::jsonb)
       AS r(fixture_id bigint, club_id uuid, player_id uuid, is_starter boolean, controlled_by text)`,
    Object.entries(lineups).flatMap(([side, l]) => [...l.starters, ...l.bench].map((p, i) => (
      { fixture_id: f.id, club_id: clubs[side], player_id: p.id, is_starter: i < l.starters.length, controlled_by: 'BOT' }))));
  return setup;
}

async function postResult(db, f, clubs, managers, setup, result, started) {
  const at = new Date(started.getTime() + result.seconds * 1000);
  for (const side of ['home', 'away']) {
    const me = managers.find((c) => c.id === clubs[side]), foe = managers.find((c) => c.id !== clubs[side]);
    if (!me.user_id) continue;
    const other = side === 'home' ? 'away' : 'home';
    const best = (result.dataHub?.players ?? []).filter((p) => p.side === side && typeof p.rating === 'number')
      .sort((x, y) => y.rating - x.rating || y.goals - x.goals)[0];
    const reward = (await db.query('SELECT match_cr + ticket_cr + prize_cr + jersey_cr + sponsor_cr + tv_cr AS cr FROM match_rewards WHERE fixture_id=$1 AND club_id=$2', [f.id, me.id])).rows[0];
    await post(db, me.user_id, 'MATCH', `match:${f.id}`, {
      fixtureId: String(f.id), competition: f.competition, opponent: foe.name, home: side === 'home',
      goalsFor: result.score[side], goalsAgainst: result.score[other], outcome: !result.winner ? 'D' : result.winner === side ? 'W' : 'L',
      penalties: result.penalties ? { for: result.penalties[side], against: result.penalties[other] } : null,
      best: best ? { name: [...setup[side].starters, ...setup[side].bench].find((p) => p.id === best.playerId)?.name ?? null, rating: best.rating } : null,
      cr: Number(reward?.cr ?? 0),
    }, at);
  }
}

// Saves the result, standings, morale and rewards, all in the caller's transaction.
// A player who could not go on misses his club's next one to three daily matches. Friendlies, daily cups and World Cups never cost a club a player.
async function recordInjuries(db, f, clubs, result) {
  const [least, most] = config.match.play.knock.missMatches;
  for (const e of result.events.filter((x) => x.type === 'INJURY')) {
    const days = least + crypto.createHash('sha256').update(`${f.id}:${e.playerId}`).digest()[0] % (most - least + 1);
    const until = new Date(f.kickoff_utc.getTime() + (days * 24 + 12) * 3600000); // half a day more, so the match on the last day is missed too
    const [player] = (await db.query(
      `UPDATE players p SET injured_until_utc=GREATEST(COALESCE(p.injured_until_utc, $3::timestamptz), $3::timestamptz) FROM clubs c
        WHERE p.id=$1 AND p.club_id=$2 AND c.id=p.club_id RETURNING p.name, p.injured_until_utc, c.user_id`, [e.playerId, clubs[e.side], until.toISOString()])).rows;
    if (player) await post(db, player.user_id, 'INJURED', `injured:${f.id}:${e.playerId}`, { player: player.name, matches: days, untilUtc: player.injured_until_utc.toISOString() }, f.kickoff_utc);
  }
}

// Bonus clauses: goals, clean sheets, matches and cup wins are paid from the balance right after the match
async function payClauses(db, f, clubs, result) {
  const played = new Map((result.dataHub?.players ?? []).filter((p) => p.minutesPlayed > 0).map((p) => [p.playerId, p]));
  for (const [side, clubId] of Object.entries(clubs)) {
    const owed = (await db.query(
      `SELECT p.id, p.clause_type AS type, p.clause_cr AS cr, c.user_id, c.club_balance_cash AS cash FROM players p JOIN clubs c ON c.id=p.club_id
        WHERE p.club_id=$1 AND c.user_id IS NOT NULL AND p.clause_type IS NOT NULL AND NOT EXISTS (SELECT 1 FROM player_loans l WHERE l.player_id=p.id AND l.ended_at_utc IS NULL) ORDER BY p.id`, [clubId])).rows
      .map((p) => { const m = played.get(p.id); return { ...p, due: m ? clauseDue({ type: p.type, cr: Number(p.cr) }, { goals: m.goals, minutes: m.minutesPlayed, conceded: result.score[side === 'home' ? 'away' : 'home'], cupWin: result.winner === side && f.competition !== 'LEAGUE' }) : 0 }; })
      .filter((p) => p.due > 0);
    const total = owed.reduce((sum, p) => sum + p.due, 0);
    if (!total) continue;
    if (Number(owed[0].cash) >= total) await creditClub(db, owed[0].user_id, -total, 'PLAYER_BONUS');
    // No money for it: they remember
    else await db.query('UPDATE players SET morale=GREATEST(0, morale-$2) WHERE id=ANY($1::uuid[])', [owed.map((p) => p.id), config.contracts.clauseUnpaidMorale]);
  }
}

async function finishFixture(db, f, setup, result) {
  await lockParties(db, f);
  const clubs = { home: f.home_club_id, away: f.away_club_id };
  const date = utcDate(f.kickoff_utc);
  const started = (await db.query('SELECT started_at_utc FROM matches WHERE fixture_id=$1', [f.id])).rows[0].started_at_utc;
  await db.query(
    `UPDATE matches SET home_goals=$2, away_goals=$3, home_pens=$4, away_pens=$5, winner_club_id=$6, stats=$7, data_hub=$8,
            finished_at_utc=$9, lease_owner=NULL, lease_until_utc=NULL WHERE fixture_id=$1`,
    [f.id, result.score.home, result.score.away, result.penalties?.home ?? null, result.penalties?.away ?? null,
      result.winner ? clubs[result.winner] : null, JSON.stringify(result.stats),
      JSON.stringify(result.dataHub ?? {}),
      new Date(started.getTime() + result.seconds * 1000).toISOString()]);

  const friendly = OUTSIDE.has(f.competition);
  for (const partnership of friendly ? [] : result.dataHub?.partnerships ?? []) {
    if (partnership.adjacentMinutes < MIN_PARTNERSHIP_APPEARANCE_MINUTES) continue;
    const [playerAId, playerBId] = [partnership.playerAId, partnership.playerBId].sort();
    await db.query(
      `INSERT INTO club_player_partnerships(club_id, player_a_id, player_b_id, adjacent_appearances, adjacent_minutes)
       VALUES ($1,$2,$3,1,$4)
       ON CONFLICT (club_id, player_a_id, player_b_id) DO UPDATE SET
         adjacent_appearances=club_player_partnerships.adjacent_appearances+1,
         adjacent_minutes=club_player_partnerships.adjacent_minutes+EXCLUDED.adjacent_minutes`,
      [clubs[partnership.side], playerAId, playerBId, Math.floor(partnership.adjacentMinutes)]);
  }

  await insertRows(db,
    `INSERT INTO match_inputs(fixture_id, seq, tick, club_id, command)
     SELECT * FROM jsonb_to_recordset($1::jsonb) AS r(fixture_id bigint, seq int, tick int, club_id uuid, command jsonb)
     ON CONFLICT (fixture_id, seq) DO NOTHING`,
    result.inputs.map((i) => ({ fixture_id: f.id, seq: i.seq, tick: i.tick, club_id: clubs[i.side], command: { side: i.side, ...i.command } })));
  await insertRows(db,
    `INSERT INTO match_events(fixture_id, seq, tick, event_type, payload)
     SELECT * FROM jsonb_to_recordset($1::jsonb) AS r(fixture_id bigint, seq int, tick int, event_type text, payload jsonb)`,
    result.events.map(({ seq, tick, type, ...payload }) => ({ fixture_id: f.id, seq, tick, event_type: type, payload })));

  if (f.competition === 'LEAGUE') {
    for (const [side, foe] of [['home', 'away'], ['away', 'home']]) {
      const gf = result.score[side], ga = result.score[foe];
      const win = gf > ga ? 1 : 0, draw = gf === ga ? 1 : 0;
      await db.query(
        `UPDATE league_entries SET wins=wins+$3, draws=draws+$4, losses=losses+$5,
                goals_for=goals_for+$6, goals_against=goals_against+$7, points=points+$8
          WHERE league_id=$1 AND club_id=$2`,
        [f.league_id, clubs[side], win, draw, 1 - win - draw, gf, ga,
          win * config.pyramid.points.win + draw * config.pyramid.points.draw]);
    }
  }

  if (!friendly) {
    await saveMatchStats(db, f, clubs, result);
    await spendEnergy(db, clubs, result, date);
    await recordInjuries(db, f, clubs, result);
    await payClauses(db, f, clubs, result);
    for (const [side, clubId] of Object.entries(clubs)) await learnFromMatch(db, clubId, setup[side].tactics?.choices);
  }
  const managers = (await db.query('SELECT id, name, user_id FROM clubs WHERE id IN ($1,$2)', [clubs.home, clubs.away])).rows;
  if (managers.some((c) => c.user_id)) {
    await db.query('INSERT INTO match_highlights(fixture_id, clips) VALUES ($1,$2) ON CONFLICT (fixture_id) DO UPDATE SET clips=EXCLUDED.clips',
      [f.id, JSON.stringify(buildHighlights(setup, result))]);
  }
  await keepFinal(db, f);
  if (friendly) {
    if (f.competition === 'RANKED') {
      await settleMatch(db, f, result);
      await postResult(db, f, clubs, managers, setup, result, started);
      await db.query("UPDATE fixtures SET status='FINISHED' WHERE id=$1", [f.id]);
      return;
    }
    if (f.competition !== 'FRIENDLY') {
      await payCupMatch(db, f, result);
      await postResult(db, f, clubs, managers, setup, result, started);
      await db.query("UPDATE fixtures SET status='FINISHED' WHERE id=$1", [f.id]);
      return;
    }
    const inCharge = (id) => managers.find((c) => c.id === id);
    await payFriendly(db, { home: inCharge(clubs.home), away: inCharge(clubs.away) }, result, f.kickoff_utc);
    await postResult(db, f, clubs, managers, setup, result, started);
    await db.query("UPDATE friendly_challenges SET status='COMPLETED', updated_at_utc=$2 WHERE fixture_id=$1", [f.id, f.kickoff_utc.toISOString()]);
    await db.query("UPDATE fixtures SET status='FINISHED' WHERE id=$1", [f.id]);
    return;
  }

  // Morale: everyone in the matchday squad gets the result, everyone else loses a little
  for (const [side, clubId] of Object.entries(clubs)) {
    const squad = await loadSquad(db, clubId, date, f.kickoff_utc);
    const context = await moraleContext(db, clubId);
    const outcome = !result.winner ? 'draw' : result.winner === side ? 'win' : 'loss';
    const inSquad = new Set([...setup[side].starters, ...setup[side].bench].map((p) => p.id));
    await insertRows(db,
      `UPDATE players p SET morale = r.morale, morale_date = r.morale_date
         FROM jsonb_to_recordset($1::jsonb) AS r(id uuid, morale numeric, morale_date date) WHERE p.id = r.id`,
      squad.map((p) => ({
        id: p.id, morale_date: date,
        morale: applyResult(p.morale, inSquad.has(p.id) ? outcome : 'leftOutOfMatchdaySquad', context),
      })));
  }

  await payRewards(db, f, result);
  await postResult(db, f, clubs, managers, setup, result, started);
  await db.query("UPDATE fixtures SET status='FINISHED' WHERE id=$1", [f.id]);
}

// Batch mode: the whole match at once (backfill and tests)
async function playFixture(db, f) {
  const setup = await prepareFixture(db, f, f.kickoff_utc);
  await finishFixture(db, f, setup, runMatch(setup));
}

// Plays everything due at `now`, oldest first. Safe to run from several processes.
async function runDue(pool, now = new Date(), { limit = Infinity } = {}) {
  const played = [], failed = [];
  while (played.length < limit) {
    let fixture;
    try {
      const done = await transaction(pool, async (db) => {
        fixture = await claimFixture(db, now, failed.map((x) => x.id));
        if (!fixture) return false;
        await playFixture(db, fixture);
        return true;
      });
      if (!done) break;
    } catch (err) {
      if (!fixture) throw err;
      failed.push({ id: fixture.id, error: err.message }); // rolled back; stays SCHEDULED
      continue;
    }
    played.push(fixture.id);
    if (fixture.competition === 'LOC_CUP') await drawCupRound(pool, fixture.season_id, fixture.continent);
    if (fixture.competition === 'ULC') await advanceUlc(pool, fixture.season_id);
    if (fixture.cup_stage) await advanceCup(pool, await cupIdOf(pool, fixture.id), now);
  }
  return { played, failed };
}

// Plays one agreed match straight away, for a manager who does not want to wait. Returns false if it has started.
function playNow(pool, fixtureId, now) {
  return transaction(pool, async (db) => {
    const f = (await db.query(`SELECT ${FIXTURE_COLUMNS} FROM fixtures f WHERE f.id=$1 AND f.status='SCHEDULED' FOR UPDATE OF f`, [fixtureId])).rows[0];
    if (!f) return false;
    await db.query('UPDATE fixtures SET kickoff_utc=$2 WHERE id=$1', [f.id, now.toISOString()]);
    await playFixture(db, { ...f, kickoff_utc: now });
    return true;
  });
}

// Rebuilds a saved match from its snapshot, seed and input log.
async function replayFixture(pool, fixtureId) {
  const m = (await pool.query('SELECT setup, config_version FROM matches WHERE fixture_id=$1', [fixtureId])).rows[0];
  if (!m) throw new Error('match not found');
  if (m.config_version !== config.version) throw new Error(`match was played on config ${m.config_version}`);
  const inputs = (await pool.query(
    'SELECT i.tick, i.command FROM match_inputs i WHERE i.fixture_id=$1 ORDER BY i.seq', [fixtureId])).rows;
  return replay(m.setup, inputs.map(({ tick, command: { side, ...command } }) => ({ tick, side, command })));
}

async function leagueTable(db, leagueId) {
  const { rows } = await db.query(
    `SELECT club_id, wins, draws, losses, goals_for, goals_against, points FROM league_entries
      WHERE league_id=$1 ORDER BY points DESC, goals_for - goals_against DESC, goals_for DESC, slot`, [leagueId]);
  return rows;
}

module.exports = { recordInjuries, payClauses, playNow, loadPartnerships, runDue, replayFixture, leagueTable, claimFixture, prepareFixture, finishFixture, FIXTURE_COLUMNS };
