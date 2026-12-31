'use strict';
// Read-only data for the app screens. Nothing here writes, locks or exposes hidden attributes.
const { config, utcDate, daysBetween, seasonDay, xpForLevel } = require('../../shared/rules');
const { pickDualLineup } = require('../../engine/lineup');
const {
  definitions: tacticsConfig, formation, style, styleFit, depthWarnings,
  roles, playerInstructions, defaultRoles, defaultRole, roleSuitability, instructionLockReason,
  resolvePlayerTactics, defaultInstructions, normalizeInstructions, assessTactics,
  oppositionInstructionOptions, oppositionTargetPositions, setPieceArchetypes,
  normalizeOppositionInstructions, defaultSetPiecePlan, normalizeSetPiecePlan,
} = require('../../shared/tactics');
const { loadClubTactics, loadTacticalContext } = require('./tactics');
const { traits, traitDetails } = require('../../shared/playerTraits');
const { evaluateTacticalFit } = require('../../shared/tacticalFit');
const { HttpError } = require('./db');
const { dailyDrift } = require('../../engine/morale');
const { leagueTable } = require('./runner');
const { groupTables } = require('./ulc');
const { playerHistory, titlesOf } = require('./stats');
const { playerTitle } = require('../../shared/playerTitles');
const { renewalDiscount } = require('./squad');
const { talentTotals } = require('./talents');
const { canReplay, seasonNow } = require('./watch');
const { groundOf } = require('./ground');
const { canDrill, understandingOf } = require('./understanding');

const DIVISIONS = config.pyramid.divisions; // Apex first
const PLAYOFFS = config.pyramid.playoffs;

const grade = (value) => Object.entries(config.grades).find(([, min]) => value >= min)[0];
const rows = async (db, sql, params) => (await db.query(sql, params)).rows;
const myClub = async (db, userId) => (await rows(db, 'SELECT id, name, continent, current_division FROM clubs WHERE user_id=$1', [userId]))[0];

function rosterTactics(players, saved, active, inPossession, outOfPossession, instructions) {
  const activeById = new Map(active.map((player) => [player.playerId, player]));
  const ipPositions = new Map(inPossession.map((player) => [player.id, player.slotPosition]));
  const oopPositions = new Map(outOfPossession.map((player) => [player.id, player.slotPosition]));
  return players.map((player) => {
    const current = activeById.get(player.id);
    const previous = saved[player.id] ?? {};
    const ipPosition = ipPositions.get(player.id) ?? player.position;
    const oopPosition = oopPositions.get(player.id) ?? player.position;
    const chooseRole = (phase, position, requested) => roles.some((item) => (
      item.id === requested && item.phase === phase && item.positions.includes(position)
    )) ? requested : defaultRole(phase, position);
    const ipRoleId = current?.ipRoleId ?? chooseRole('IP', ipPosition, previous.ipRoleId);
    const oopRoleId = current?.oopRoleId ?? chooseRole('OOP', oopPosition, previous.oopRoleId);
    const roleFor = (roleId) => roles.find((item) => item.id === roleId);
    const instructionLocks = Object.fromEntries(playerInstructions.map((item) => [
      item.id,
      instructionLockReason(item.id, item.phase === 'IP' ? ipRoleId : oopRoleId, instructions),
    ]));
    const selectedInstructions = current?.instructions ?? previous.instructions ?? [];
    return {
      playerId: player.id,
      ipPosition,
      oopPosition,
      ipRoleId,
      oopRoleId,
      instructions: selectedInstructions.filter((id) => playerInstructions.some((item) => (
        item.id === id && !instructionLocks[id]
      ))),
      ipSuitability: current?.ipSuitability ?? roleSuitability(player, ipPosition, ipRoleId),
      oopSuitability: current?.oopSuitability ?? roleSuitability(player, oopPosition, oopRoleId),
      instructionLocks,
      ipRole: roleFor(ipRoleId),
      oopRole: roleFor(oopRoleId),
    };
  });
}

// Home: club name, XP needed, claim and streak status
async function homeStatus(db, userId, now) {
  const [u] = await rows(db,
    `SELECT u.level, u.streak_count, u.last_streak_date::text AS last_date, u.freezes_earned + u.freezes_bought AS freezes,
            u.discord_id IS NOT NULL AS discord, c.name AS club_name
       FROM users u JOIN clubs c ON c.user_id = u.id WHERE u.id=$1`, [userId]);
  const today = utcDate(now);
  const gap = u.last_date ? daysBetween(u.last_date, today) : null;
  const claimedToday = gap === 0;
  let streakStatus = 'NONE';
  if (claimedToday) streakStatus = 'CLAIMED';
  else if (gap === 1) streakStatus = 'DUE';
  else if (gap === config.streak.maxGapDaysCoveredByFreeze && u.freezes > 0) streakStatus = 'FREEZE_WILL_COVER';
  else if (gap !== null) streakStatus = 'BROKEN';

  const day = seasonDay(now);
  const { milestones, standardChooseOne } = config.dailyTrack;
  const ahead = day === null ? undefined : Object.keys(milestones).map(Number).find((d) => d > day);
  return {
    clubName: u.club_name,
    xpForNextLevel: u.level >= config.xp.maxLevel ? null : xpForLevel(u.level),
    daily: {
      claimedToday,
      streakStatus,
      seasonDay: day,
      baseXp: config.xp.dailyLogin,
      discordXp: u.discord ? config.xp.dailyDiscord : 0,
      fixedReward: day === null ? null : milestones[day] ?? null,
      choices: day === null || milestones[day] ? null : standardChooseOne,
      nextMilestone: ahead ? { day: ahead, reward: milestones[ahead] } : null,
      nextResetUtc: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)).toISOString(),
    },
  };
}

// Morale as it would be on `date`, after the daily pull toward neutral
function moraleOn(value, from, date) {
  let morale = Number(value);
  for (let d = from ? daysBetween(from, date) : 0; d > 0; d--) morale = dailyDrift(morale);
  return Math.round(morale * 10) / 10;
}

async function squadView(db, userId, now) {
  const club = await myClub(db, userId);
  const lineup = await tacticsView(db, userId, now);
  const starters = new Set(lineup.starters.map((player) => player.id));
  const reserves = new Set(lineup.bench.map((player) => player.id));
  const saved = await loadClubTactics(db, club.id);
  const primary = saved.profiles.find((profile) => profile.isPrimary);
  const slotIndex = primary?.slotIndex ?? 1;
  const activeTacticSlot = {
    styleId: primary?.styleId ?? tacticsConfig.defaultStyle,
    formationIpId: primary?.formationIpId ?? tacticsConfig.defaultFormation,
    inPossession: {
      formationId: primary?.formationIpId ?? tacticsConfig.defaultFormation,
      slots: saved.slots.get(`${slotIndex}:IP`) ?? [],
    },
    playerTactics: primary?.playerTactics ?? {},
  };
  const players = await rows(db,
    `SELECT p.id, p.name, p.position, p.ovr, p.attributes, p.avatar, p.traits, p.preferred_foot AS "preferredFoot",
            p.preferred_foot_rating AS "preferredFootRating", p.age, p.country_code AS "countryCode",
            p.personality, p.energy, p.potential, p.experience, p.contract_months AS "contractMonths",
            p.wage_cr AS "wageCr", p.morale, p.morale_date::text AS morale_date,
            p.injured_until_utc, p.suspended_matches, st.task_type AS "taskType",
            st.finishes_at_utc AS "taskFinishesAt",
            (SELECT round(avg(x.rating), 1)::float FROM (SELECT s.rating FROM player_match_stats s JOIN fixtures f ON f.id=s.fixture_id
              WHERE s.player_id=p.id AND s.rating IS NOT NULL ORDER BY f.kickoff_utc DESC LIMIT 5) x) AS form
       FROM players p
       LEFT JOIN LATERAL (
         SELECT t.task_type, t.finishes_at_utc
           FROM squad_task_players tp JOIN squad_tasks t ON t.id=tp.task_id
          WHERE tp.player_id=p.id AND t.completed_at_utc IS NULL
          ORDER BY t.finishes_at_utc
          LIMIT 1
       ) st ON true
      WHERE p.club_id=$1 ORDER BY p.ovr DESC, p.name`, [club.id]);
  const today = utcDate(now);
  const titles = await titlesOf(db, club.id, now);
  return players.map(({ morale_date: from, injured_until_utc: injured, suspended_matches: banned, ...p }) => {
    const injuredUntilUtc = injured && injured > now ? injured.toISOString() : null;
    return {
      ...p,
      age: Number(p.age),
      energy: Number(p.energy),
      potential: Number(p.potential),
      experience: Number(p.experience),
      preferredFootRating: Number(p.preferredFootRating),
      contractMonths: Number(p.contractMonths),
      wageCr: Number(p.wageCr),
      traits: p.traits ?? [],
      traitDetails: traitDetails(p.traits ?? []),
      tacticalFit: evaluateTacticalFit(p, activeTacticSlot),
      grade: grade(p.ovr),
      attributeGrades: Object.fromEntries(Object.entries(p.attributes).map(([k, v]) => [k, grade(v)])),
      morale: moraleOn(p.morale, from, today),
      injuredUntilUtc,
      suspendedMatches: banned,
      available: !injuredUntilUtc && banned === 0,
      title: playerTitle({ age: Number(p.age), position: p.position, ...titles.get(p.id) }),
      squadStatus: starters.has(p.id) ? 'FIRST_ELEVEN' : reserves.has(p.id) ? 'RESERVE' : 'IDLE',
    };
  });
}

async function playerProfile(db, userId, playerId, now) {
  const club = await myClub(db, userId);
  const player = (await rows(db,
    `SELECT p.id, p.name, p.position, p.age, p.country_code AS "countryCode", p.personality,
            p.ovr, p.potential, p.attributes, p.avatar, p.traits, p.preferred_foot AS "preferredFoot",
            p.preferred_foot_rating AS "preferredFootRating", p.morale, p.morale_date::text AS "moraleDate",
            p.energy, p.experience, p.contract_months AS "contractMonths", p.wage_cr AS "wageCr",
            p.club_id
       FROM players p WHERE p.id=$1 AND p.club_id=$2`, [playerId, club.id]))[0];
  if (!player) throw new HttpError(404, 'SQUAD_PLAYER_NOT_FOUND');

  const chemistry = await rows(db,
    `SELECT teammate.id, teammate.name, teammate.position, teammate.morale, teammate.morale_date::text AS "moraleDate",
            CASE WHEN partnership.player_a_id=$2 THEN partnership.player_b_id ELSE partnership.player_a_id END AS "playerId",
            partnership.adjacent_appearances AS appearances,
            partnership.adjacent_minutes AS "minutesTogether"
       FROM club_player_partnerships partnership
       JOIN players teammate ON teammate.id=CASE
         WHEN partnership.player_a_id=$2 THEN partnership.player_b_id ELSE partnership.player_a_id END
      WHERE partnership.club_id=$1 AND (partnership.player_a_id=$2 OR partnership.player_b_id=$2)
      ORDER BY partnership.adjacent_appearances DESC, teammate.name LIMIT 8`,
    [club.id, player.id]);
  const awards = await rows(db,
    `SELECT award_name AS name, category, season_label AS season, awarded_at_utc AS "awardedAt"
       FROM player_awards WHERE player_id=$1 ORDER BY awarded_at_utc DESC LIMIT 20`, [player.id]);
  const form = await rows(db,
    `SELECT f.id, f.competition, f.kickoff_utc AS "kickoffUtc", played.rating::float AS rating, played.goals, played.assists,
            CASE WHEN f.home_club_id=$2 THEN a.name ELSE h.name END AS opponent,
            CASE WHEN f.home_club_id=$2 THEN m.home_goals ELSE m.away_goals END AS "goalsFor",
            CASE WHEN f.home_club_id=$2 THEN m.away_goals ELSE m.home_goals END AS "goalsAgainst"
       FROM match_lineups lineup
       JOIN fixtures f ON f.id=lineup.fixture_id
       JOIN matches m ON m.fixture_id=f.id
       JOIN player_match_stats played ON played.fixture_id=f.id AND played.player_id=lineup.player_id
       JOIN clubs h ON h.id=f.home_club_id JOIN clubs a ON a.id=f.away_club_id
      WHERE lineup.player_id=$1 AND lineup.club_id=$2 AND f.status='FINISHED' AND m.finished_at_utc IS NOT NULL
        AND f.competition NOT IN ('FRIENDLY','RANKED')
      ORDER BY f.kickoff_utc DESC LIMIT 5`,
    [player.id, club.id]);

  const currentMorale = moraleOn(player.morale, player.moraleDate, utcDate(now));
  return {
    ...player,
    countryCode: player.countryCode.trim(),
    morale: currentMorale,
    energy: Number(player.energy),
    ovr: Number(player.ovr),
    potential: Number(player.potential),
    experience: Number(player.experience),
    title: playerTitle({ age: Number(player.age), position: player.position, ...(await titlesOf(db, club.id, now)).get(player.id) }),
    preferredFootRating: Number(player.preferredFootRating),
    wageCr: Number(player.wageCr),
    contract: {
      club: club.name,
      type: 'Full-Time',
      durationMonths: Number(player.contractMonths),
      wageCr: Number(player.wageCr),
      clause: await clauseOf(db, player.id),
      status: 'Not For Sale',
      loanFrom: (await rows(db, 'SELECT c.name FROM player_loans l JOIN clubs c ON c.id=l.owner_club_id WHERE l.player_id=$1 AND l.ended_at_utc IS NULL', [player.id]))[0]?.name ?? null,
      bonusDiscountPct: await renewalDiscount(db, userId),
      seesFairValue: (await talentTotals(db, club.id)).seesFairValue,
    },
    traits: player.traits ?? [],
    traitDetails: traitDetails(player.traits ?? []),
    chemistry: chemistry.map(({ morale, moraleDate, ...teammate }) => ({
      ...teammate,
      morale: moraleOn(morale, moraleDate, utcDate(now)),
      strength: Math.min(100, Number(teammate.appearances) * 8 + Math.floor(Number(teammate.minutesTogether) / 10)),
    })),
    awards,
    history: await playerHistory(db, player.id, now),
    recentForm: form.map((match) => {
      const goalsFor = Number(match.goalsFor);
      const goalsAgainst = Number(match.goalsAgainst);
      return {
        ...match,
        rating: match.rating === null ? null : Number(match.rating),
        goalsFor,
        goalsAgainst,
        result: goalsFor > goalsAgainst ? 'WIN' : goalsFor < goalsAgainst ? 'LOSS' : 'DRAW',
      };
    }),
  };
}

// The saved primary tactic, or its automatic default if the club has not saved one.
async function tacticsView(db, userId, now, requestedSlot = null) {
  const club = await myClub(db, userId);
  const [next] = await rows(db,
    `SELECT kickoff_utc FROM fixtures WHERE (home_club_id=$1 OR away_club_id=$1) AND status='SCHEDULED'
      ORDER BY kickoff_utc LIMIT 1`, [club.id]);
  const players = await rows(db,
    `SELECT id, name, position, ovr, attributes, traits, preferred_foot AS "preferredFoot",
            morale, morale_date::text AS morale_date,
            (suspended_matches > 0 OR COALESCE(injured_until_utc > $2, FALSE)) AS unavailable
       FROM players WHERE club_id=$1`, [club.id, (next?.kickoff_utc ?? now).toISOString()]);
  const today = utcDate(now);
  const roster = players.map((player) => ({
    ...player,
    morale: moraleOn(player.morale, player.morale_date, today),
  }));
  const saved = await loadClubTactics(db, club.id);
  const staffContext = await loadTacticalContext(db, club.id);
  const primarySlotIndex = saved.profiles.find((profile) => profile.isPrimary)?.slotIndex ?? 1;
  const slotIndex = requestedSlot ?? primarySlotIndex;
  if (!Number.isInteger(slotIndex) || slotIndex < 1 || slotIndex > tacticsConfig.slotLimit) throw new HttpError(400, 'BAD_TACTIC_SLOT');
  const profile = saved.profiles.find((item) => item.slotIndex === slotIndex);
  const formationIpId = profile?.formationIpId ?? tacticsConfig.defaultFormation;
  const formationOopId = profile?.formationOopId ?? tacticsConfig.defaultFormation;
  const styleId = profile?.styleId ?? tacticsConfig.defaultStyle;
  const instructions = normalizeInstructions(profile?.instructions ?? defaultInstructions());
  const oppositionInstructions = normalizeOppositionInstructions(profile?.oppositionInstructions ?? []);
  const setPiecePlan = normalizeSetPiecePlan(profile?.setPiecePlan ?? defaultSetPiecePlan());
  const captainPriority = profile?.captainPriority ?? [];
  const known = await understandingOf(db, club.id, profile);
  const understanding = { areas: known.levels, mean: Math.round(known.mean), canDrill: await canDrill(db, club.id, now) };
  const slots = Array.from({ length: tacticsConfig.slotLimit }, (_, index) => {
    const i = index + 1;
    const tactic = saved.profiles.find((item) => item.slotIndex === i);
    return {
      slotIndex: i,
      name: `Tactic ${i}`,
      saved: !!tactic,
      isPrimary: tactic ? tactic.isPrimary : !saved.profiles.length && i === 1,
    };
  });
  const display = ({ unavailable, attributes, morale_date, ...player }) => ({
    ...player,
    grade: grade(player.ovr),
  });
  let picked;
  try {
    picked = pickDualLineup(roster,
      { formationId: formationIpId, slots: saved.slots.get(`${slotIndex}:IP`) ?? null },
      { formationId: formationOopId, slots: saved.slots.get(`${slotIndex}:OOP`) ?? null });
  } catch (err) {
    if (err.message !== 'not enough eligible players or no available goalkeeper') throw err;
    const assessment = assessTactics([], [], [], instructions, {
      staffContributions: staffContext.staffContributions,
      managerReputation: staffContext.managerReputation,
      oppositionInstructions,
      familiarity: known.mean,
    });
    return {
      slotIndex, primarySlotIndex, primary: slots.find((item) => item.slotIndex === slotIndex)?.isPrimary ?? false,
      saved: !!profile, tacticSlots: slots, formationId: formationIpId, formation: formation(formationIpId).name,
      formationOopId, styleId, styleName: style(styleId).name, styleApproach: style(styleId).approach,
      understanding, automatic: !profile, pitch: tacticsConfig.pitch, depthWarnings: depthWarnings(roster),
      styleFit: styleFit([], styleId), complexity: assessment.complexity,
      pillars: assessment.pillars, effectiveness: assessment.effectiveness,
      staffContributions: staffContext.staffContributions,
      managerReputation: staffContext.managerReputation,
      nextMatchInfo: staffContext.nextMatchInfo,
      dressingRoomSupport: assessment.dressingRoomSupport,
      philosophyAlignment: assessment.philosophyAlignment,
      rosterPlayerTactics: rosterTactics(roster, profile?.playerTactics ?? {}, [], [], [], instructions),
      inPossession: { formationId: formationIpId, formation: formation(formationIpId).name, instructions: instructions.inPossession, starters: [] },
      outOfPossession: { formationId: formationOopId, formation: formation(formationOopId).name, instructions: instructions.outOfPossession, starters: [] },
      instructions, playerTactics: [], oppositionInstructions, setPiecePlan, captainPriority,
      starters: [], bench: [], problem: 'NOT_ENOUGH_ELIGIBLE',
    };
  }
  const playerTactics = resolvePlayerTactics(picked, profile?.playerTactics ?? {}, instructions);
  const rosterPlayerTactics = rosterTactics(
    roster, profile?.playerTactics ?? {}, playerTactics,
    picked.inPossession.starters, picked.outOfPossession.starters, instructions,
  );
  const fit = styleFit(picked.starters, styleId);
  const assessment = assessTactics(
    picked.starters, picked.inPossession.starters, picked.outOfPossession.starters, instructions,
    {
      playerTactics,
      oppositionInstructions,
      setPiecePlan,
      captainPriority,
      staffContributions: staffContext.staffContributions,
      managerReputation: staffContext.managerReputation,
      philosophyAlignment: fit.rating,
      familiarity: known.mean,
    },
  );
  const showPhase = (playersForPhase) => playersForPhase.map(display);
  const inPossession = {
    formationId: formationIpId,
    formation: formation(formationIpId).name,
    instructions: instructions.inPossession,
    starters: showPhase(picked.inPossession.starters),
  };
  const outOfPossession = {
    formationId: formationOopId,
    formation: formation(formationOopId).name,
    instructions: instructions.outOfPossession,
    starters: showPhase(picked.outOfPossession.starters),
  };
  const activeStyle = style(styleId);
  const base = {
    slotIndex,
    primarySlotIndex,
    primary: profile ? profile.isPrimary : !saved.profiles.length && slotIndex === 1,
    saved: !!profile,
    tacticSlots: slots,
    formationId: formationIpId,
    formation: inPossession.formation,
    formationOopId,
    styleId,
    styleName: activeStyle.name,
    styleApproach: activeStyle.approach,
    understanding,
    automatic: !profile,
    pitch: tacticsConfig.pitch,
    depthWarnings: depthWarnings(roster),
    styleFit: fit,
    complexity: assessment.complexity,
    pillars: assessment.pillars,
    effectiveness: assessment.effectiveness,
    staffContributions: staffContext.staffContributions,
    managerReputation: staffContext.managerReputation,
    nextMatchInfo: staffContext.nextMatchInfo,
    dressingRoomSupport: assessment.dressingRoomSupport,
    philosophyAlignment: assessment.philosophyAlignment,
    playerTactics,
    rosterPlayerTactics,
    oppositionInstructions,
    setPiecePlan,
    captainPriority,
    inPossession,
    outOfPossession,
    instructions,
  };
  const bench = picked.bench.map(display);
  return {
    ...base,
    starters: inPossession.starters,
    bench,
    problem: null,
  };
}

// Backwards-compatible view of the primary tactic's in-possession shape.
async function lineupView(db, userId, now) {
  const view = await tacticsView(db, userId, now);
  return {
    formation: view.inPossession.formation,
    formationId: view.inPossession.formationId,
    styleId: view.styleId,
    styleName: view.styleName,
    styleApproach: view.styleApproach,
    automatic: view.automatic,
    pitch: view.pitch,
    depthWarnings: view.depthWarnings,
    styleFit: view.styleFit,
    starters: view.starters,
    inPossession: view.inPossession,
    outOfPossession: view.outOfPossession,
    complexity: view.complexity,
    pillars: view.pillars,
    effectiveness: view.effectiveness,
    staffContributions: view.staffContributions,
    managerReputation: view.managerReputation,
    nextMatchInfo: view.nextMatchInfo,
    dressingRoomSupport: view.dressingRoomSupport,
    philosophyAlignment: view.philosophyAlignment,
    playerTactics: view.playerTactics,
    oppositionInstructions: view.oppositionInstructions,
    setPiecePlan: view.setPiecePlan,
    captainPriority: view.captainPriority,
    bench: view.bench,
    problem: view.problem,
  };
}

const clauseOf = async (db, playerId) => {
  const [p] = await rows(db, 'SELECT clause_type AS type, clause_cr AS cr FROM players WHERE id=$1 AND clause_type IS NOT NULL', [playerId]);
  return p ? { type: p.type, cr: Number(p.cr) } : null;
};

async function tacticsMetadata(db, userId, now, requestedSlot = null) {
  const active = await tacticsView(db, userId, now, requestedSlot);
  const club = await myClub(db, userId);
  const players = await rows(db,
    `SELECT id, name, position, ovr, attributes, preferred_foot AS "preferredFoot",
            traits,
            NOT (suspended_matches > 0 OR COALESCE(injured_until_utc > $2, FALSE)) AS available
       FROM players WHERE club_id=$1 ORDER BY ovr DESC, name`,
    [club.id, (await rows(db,
      `SELECT kickoff_utc FROM fixtures WHERE (home_club_id=$1 OR away_club_id=$1) AND status='SCHEDULED'
        ORDER BY kickoff_utc LIMIT 1`, [club.id]))[0]?.kickoff_utc ?? now]);
  return {
    ...active,
    formations: tacticsConfig.formations,
    styles: tacticsConfig.styles.map(({ modifiers, ...shown }) => shown),
    roles,
    playerInstructions,
    defaultRoles,
    oppositionOptions: {
      instructions: oppositionInstructionOptions,
      targetPositions: oppositionTargetPositions,
      maximum: tacticsConfig.oppositionInstructions.maximum,
    },
    setPieceArchetypes,
    traits,
    partnerships: await partnershipView(db, club.id, active.inPossession.starters),
    defaultSetPiecePlan: defaultSetPiecePlan(),
    instructionOptions: tacticsConfig.instructionOptions,
    defaultInstructions: defaultInstructions(),
    familiarity: {
      secondary: tacticsConfig.familiarity.secondary,
      penaltyPercent: tacticsConfig.familiarity.penaltyPercent,
    },
    players: players.map((player) => ({
      ...player,
      traits: player.traits ?? [],
      traitDetails: traitDetails(player.traits ?? []),
      tacticalFit: evaluateTacticalFit(player, active),
    })),
  };
}

async function partnershipView(db, clubId, starters) {
  const ids = starters.map((player) => player.id);
  if (ids.length < 2) return [];
  const records = await rows(db,
    `SELECT player_a_id, player_b_id, adjacent_appearances, adjacent_minutes
       FROM club_player_partnerships
      WHERE club_id=$1 AND player_a_id=ANY($2::uuid[]) AND player_b_id=ANY($2::uuid[])`,
    [clubId, ids]);
  return records.map((record) => ({
    playerAId: record.player_a_id,
    playerBId: record.player_b_id,
    appearances: record.adjacent_appearances,
    minutesTogether: record.adjacent_minutes,
    strength: Math.min(100, record.adjacent_appearances * 8 + Math.floor(record.adjacent_minutes / 10)),
  }));
}

// The club's running season, or its next one if it has not started yet
async function myLeague(db, clubId, now) {
  return (await rows(db,
    `SELECT l.id, l.season_id, l.continent, l.division, l.group_no, s.year, s.number
       FROM league_entries e JOIN leagues l ON l.id = e.league_id JOIN seasons s ON s.id = l.season_id
      WHERE e.club_id=$1
      ORDER BY (s.starts_utc <= $2::timestamptz) DESC,
               CASE WHEN s.starts_utc <= $2::timestamptz THEN s.starts_utc END DESC, s.starts_utc
      LIMIT 1`, [clubId, now.toISOString()]))[0];
}

function zoneOf(divisionIndex, rank) {
  const d = DIVISIONS[divisionIndex];
  if (d.autoPromoteRanks.includes(rank)) return 'PROMOTION';
  if (d.autoRelegateRanks.includes(rank)) return 'RELEGATION';
  if (PLAYOFFS.enabled && divisionIndex < DIVISIONS.length - 1 && rank === PLAYOFFS.upperRank) return 'PLAYOFF';
  if (PLAYOFFS.enabled && divisionIndex > 0 && rank === PLAYOFFS.lowerRank) return 'PLAYOFF';
  return null;
}

async function leagueView(db, userId, now) {
  const club = await myClub(db, userId);
  const league = await myLeague(db, club.id, now);
  if (!league) return { league: null, table: [] };
  const info = new Map((await rows(db,
    `SELECT c.id, c.name, c.user_id IS NULL AS bot FROM clubs c JOIN league_entries e ON e.club_id = c.id
      WHERE e.league_id=$1`, [league.id])).map((c) => [c.id, c]));
  const tier = DIVISIONS.findIndex((d) => d.id === league.division);
  let ulcPlaces = tier === 0 ? 4 : 0; // only human managers qualify
  const table = (await leagueTable(db, league.id)).map((r, i) => {
    const c = info.get(r.club_id);
    let zone = zoneOf(tier, i + 1);
    if (!zone && ulcPlaces > 0 && !c.bot) { zone = 'ULC'; ulcPlaces -= 1; }
    return {
      rank: i + 1, clubId: r.club_id, name: c.name, isYou: r.club_id === club.id, isBot: c.bot,
      played: r.wins + r.draws + r.losses, wins: r.wins, draws: r.draws, losses: r.losses,
      goalsFor: r.goals_for, goalsAgainst: r.goals_against, goalDifference: r.goals_for - r.goals_against,
      points: r.points, zone,
    };
  });
  return {
    league: {
      season: { year: league.year, number: league.number }, continent: league.continent,
      division: league.division, divisionName: DIVISIONS[tier].name, group: league.group_no,
    },
    table,
  };
}

// Scores appear only once a match is finished: a live match is watched, not read here.
const TIE_COLUMNS = `f.id, f.matchday, f.kickoff_utc, f.status, f.home_club_id, f.away_club_id, h.name AS home_name, a.name AS away_name,
  m.home_goals, m.away_goals, m.home_pens, m.away_pens, m.winner_club_id`;
const TIE_JOINS = `JOIN clubs h ON h.id = f.home_club_id JOIN clubs a ON a.id = f.away_club_id
  LEFT JOIN matches m ON m.fixture_id = f.id`;

function tie(r, clubId, divisions) {
  const done = r.status === 'FINISHED';
  const side = (id, name) => ({ clubId: id, name, isYou: id === clubId, ...(divisions && { division: divisions.get(id) }) });
  return {
    fixtureId: String(r.id), matchday: r.matchday, kickoffUtc: r.kickoff_utc.toISOString(), status: r.status,
    home: side(r.home_club_id, r.home_name), away: side(r.away_club_id, r.away_name),
    score: done ? { home: r.home_goals, away: r.away_goals } : null,
    penalties: done && r.home_pens !== null ? { home: r.home_pens, away: r.away_pens } : null,
    winnerClubId: done ? r.winner_club_id : null,
  };
}

const roundName = (round, total) => ['FINAL', 'SF', 'QF'][total - round] ?? `R${round}`;

async function cupView(db, userId, now) {
  const club = await myClub(db, userId);
  const league = await myLeague(db, club.id, now);
  const empty = { totalRounds: 0, rounds: [], yourStatus: 'NOT_ENTERED', outInRound: null, prizesCr: config.locCup.prizesCr };
  if (!league) return empty;
  const divisions = new Map((await rows(db,
    `SELECT e.club_id, l.division FROM league_entries e JOIN leagues l ON l.id = e.league_id
      WHERE e.season_id=$1 AND e.continent=$2`, [league.season_id, league.continent])).map((e) => [e.club_id, e.division]));
  const ties = await rows(db,
    `SELECT ${TIE_COLUMNS} FROM fixtures f ${TIE_JOINS}
      WHERE f.season_id=$1 AND f.competition='LOC_CUP' AND h.continent=$2 ORDER BY f.matchday, f.id`,
    [league.season_id, league.continent]);
  const totalRounds = Math.ceil(Math.log2(divisions.size));
  const rounds = [...new Set(ties.map((t) => t.matchday))].map((matchday, i) => ({
    round: i + 1, name: roundName(i + 1, totalRounds), matchday,
    ties: ties.filter((t) => t.matchday === matchday).map((t) => tie(t, club.id, divisions)),
  }));
  let yourStatus = 'IN', outInRound = null;
  for (const r of rounds) {
    for (const t of r.ties) {
      if (!t.winnerClubId || !(t.home.isYou || t.away.isYou)) continue;
      if (t.winnerClubId !== club.id) { yourStatus = 'OUT'; outInRound = r.name; } else if (r.name === 'FINAL') yourStatus = 'WINNER';
    }
  }
  return { totalRounds, rounds, yourStatus, outInRound, prizesCr: config.locCup.prizesCr };
}

const KNOCKOUT = ['R16', 'QF', 'SF', 'FINAL'];

// Global competition, so every club sees the same draw
async function ulcView(db, userId, now) {
  const club = await myClub(db, userId);
  const league = await myLeague(db, club.id, now);
  const seasonId = league?.season_id ?? (await rows(db,
    'SELECT id FROM seasons WHERE starts_utc <= $1 ORDER BY starts_utc DESC LIMIT 1', [now.toISOString()]))[0]?.id;
  const entries = seasonId ? await rows(db,
    'SELECT e.club_id, e.group_no, c.name, c.continent FROM ulc_entries e JOIN clubs c ON c.id = e.club_id WHERE e.season_id=$1',
    [seasonId]) : [];
  const info = new Map(entries.map((e) => [e.club_id, e]));
  const ties = entries.length ? await rows(db,
    `SELECT u.stage, u.slot, ${TIE_COLUMNS} FROM ulc_fixtures u JOIN fixtures f ON f.id = u.fixture_id ${TIE_JOINS}
      WHERE u.season_id=$1 ORDER BY f.matchday, u.slot`, [seasonId]) : [];
  const grouped = entries.some((e) => e.group_no !== null);
  const tables = grouped ? await groupTables(db, seasonId) : [];
  return {
    held: entries.length > 0,
    qualified: info.has(club.id),
    groups: tables.map((t, g) => ({
      group: String.fromCharCode(65 + g),
      table: t.map((r, i) => ({
        rank: i + 1, clubId: r.club_id, name: info.get(r.club_id).name, continent: info.get(r.club_id).continent,
        isYou: r.club_id === club.id, played: r.played, goalDifference: r.gd, goalsFor: r.gf, points: r.points,
      })),
      matches: ties.filter((x) => x.stage === 'GROUP' && info.get(x.home_club_id).group_no === g + 1).map((x) => tie(x, club.id)),
    })),
    knockout: KNOCKOUT.map((stage) => ({ stage, ties: ties.filter((x) => x.stage === stage).map((x) => tie(x, club.id)) }))
      .filter((k) => k.ties.length),
    prizesCr: config.ulc.prizesCr,
  };
}

// The club's finished matches, newest first, with what each one paid. Friendlies are listed by /friendlies.
async function resultsView(db, userId) {
  const club = await myClub(db, userId);
  // A club taken over from a bot shows only matches since the new manager arrived
  const list = await rows(db,
    `SELECT f.competition, ${TIE_COLUMNS}, r.match_cr, r.ticket_cr, r.prize_cr, r.jersey_cr, r.sponsor_cr, r.xp
       FROM fixtures f ${TIE_JOINS}
       JOIN clubs me ON me.id=$1
       LEFT JOIN match_rewards r ON r.fixture_id = f.id AND r.club_id = $1
      WHERE (f.home_club_id=$1 OR f.away_club_id=$1) AND f.status='FINISHED' AND f.competition NOT IN ('FRIENDLY','RANKED')
        AND (me.managed_since_utc IS NULL OR f.kickoff_utc >= me.managed_since_utc)
      ORDER BY f.kickoff_utc DESC, f.id DESC LIMIT 20`, [club.id]);
  return list.map((r) => {
    const t = tie(r, club.id);
    const own = t.home.isYou ? r.home_goals - r.away_goals : r.away_goals - r.home_goals;
    let outcome = own > 0 ? 'W' : own < 0 ? 'L' : 'D';
    if (r.winner_club_id) outcome = r.winner_club_id === club.id ? 'W' : 'L';
    return {
      ...t, competition: r.competition, outcome,
      rewards: r.xp === null ? null
        : { matchCr: Number(r.match_cr), ticketCr: Number(r.ticket_cr), prizeCr: Number(r.prize_cr), jerseyCr: Number(r.jersey_cr), sponsorCr: Number(r.sponsor_cr), xp: r.xp },
    };
  });
}

async function matchDataHubView(db, userId, fixtureId) {
  const [match] = await rows(db,
    `SELECT f.status, m.data_hub
       FROM fixtures f JOIN matches m ON m.fixture_id=f.id
       JOIN clubs h ON h.id=f.home_club_id JOIN clubs a ON a.id=f.away_club_id
      WHERE f.id=$1 AND (h.user_id=$2 OR a.user_id=$2)`,
    [fixtureId, userId]);
  if (!match) throw new HttpError(404, 'MATCH_NOT_FOUND');
  if (match.status !== 'FINISHED') throw new HttpError(409, 'MATCH_NOT_FINISHED');
  return { fixtureId: String(fixtureId), dataHub: match.data_hub };
}

// Everything the report page draws, for a manager who played in the match
async function matchReportView(db, userId, fixtureId, now = new Date()) {
  const [match] = await rows(db,
    `SELECT ${TIE_COLUMNS}, f.competition, f.season_id, m.data_hub, m.engine_version, m.config_version, h.user_id AS home_user,
            EXISTS (SELECT 1 FROM match_replays r WHERE r.fixture_id=f.id) AS kept
       FROM fixtures f ${TIE_JOINS}
      WHERE f.id=$1 AND (h.user_id=$2 OR a.user_id=$2)`,
    [fixtureId, userId]);
  if (!match) throw new HttpError(404, 'MATCH_NOT_FOUND');
  if (match.status !== 'FINISHED') throw new HttpError(409, 'MATCH_NOT_FINISHED');
  const people = await rows(db,
    `SELECT l.club_id, l.is_starter, p.id, p.name, p.position
       FROM match_lineups l JOIN players p ON p.id=l.player_id WHERE l.fixture_id=$1 ORDER BY p.id`, [fixtureId]);
  const lineup = (clubId) => people.filter((p) => p.club_id === clubId)
    .map((p) => ({ id: p.id, name: p.name, position: p.position, starter: p.is_starter }));
  const { score, penalties, kickoffUtc } = tie(match, null);
  return {
    fixtureId: String(fixtureId), competition: match.competition, kickoffUtc, score, penalties,
    yourSide: match.home_user === userId ? 'home' : 'away',
    clubs: { home: match.home_name, away: match.away_name },
    lineups: { home: lineup(match.home_club_id), away: lineup(match.away_club_id) },
    dataHub: match.data_hub,
    replay: canReplay(match, await seasonNow(db, now)),
    hasHighlights: (await rows(db, 'SELECT 1 FROM match_highlights WHERE fixture_id=$1', [fixtureId])).length > 0,
  };
}

async function highlightsView(db, userId, fixtureId) {
  const report = await matchReportView(db, userId, fixtureId); // also checks that it is your match
  const [saved] = await rows(db, 'SELECT clips FROM match_highlights WHERE fixture_id=$1', [fixtureId]);
  if (!saved) throw new HttpError(404, 'NO_HIGHLIGHTS');
  const { dataHub, ...match } = report;
  const [home] = await rows(db, 'SELECT home_club_id FROM fixtures WHERE id=$1', [fixtureId]);
  return { ...match, ground: await groundOf(db, home.home_club_id, fixtureId), framesPerSecond: config.highlights.framesPerSecond, clips: saved.clips };
}

// The three lines on the Home competitions card
async function competitionsSummary(db, userId, now) {
  const league = await leagueView(db, userId, now);
  const cup = await cupView(db, userId, now);
  const ulc = await ulcView(db, userId, now);
  return {
    league: league.league && { rank: league.table.find((r) => r.isYou).rank, divisionName: league.league.divisionName },
    cup: { status: cup.yourStatus, round: cup.outInRound ?? cup.rounds.at(-1)?.name ?? null },
    ulc: { held: ulc.held, qualified: ulc.qualified },
  };
}

module.exports = {
  grade, homeStatus, squadView, playerProfile, lineupView, tacticsView, tacticsMetadata,
  leagueView, cupView, ulcView, resultsView, matchDataHubView, matchReportView, highlightsView, competitionsSummary,
};
