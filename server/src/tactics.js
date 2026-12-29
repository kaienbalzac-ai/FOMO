'use strict';
const { config } = require('../../shared/rules');
const { transaction, HttpError } = require('./db');
const {
  definitions, formation, normalizeInstructions, availableRoles, defaultRole,
  playerInstructions, instructionsClash, instructionLockReason, tacticalStaffContext,
  normalizeOppositionInstructions, defaultSetPiecePlan, normalizeSetPiecePlan,
} = require('../../shared/tactics');

const styleIds = new Set(definitions.styles.map((item) => item.id));
const invalid = () => new HttpError(400, 'BAD_TACTICS');

function validatePhase(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || typeof value.formationId !== 'string'
    || !Array.isArray(value.slots)) throw invalid();
  let shape;
  try { shape = formation(value.formationId); } catch { throw invalid(); }
  if (value.slots.length !== shape.slots.length) throw invalid();
  const expected = new Map(shape.slots.map(([slotId, position]) => [slotId, position]));
  const slotIds = new Set(), playerIds = new Set();
  const slots = value.slots.map((slot) => {
    if (!slot || typeof slot !== 'object' || Array.isArray(slot)
      || typeof slot.slotId !== 'string' || !expected.has(slot.slotId)
      || typeof slot.playerId !== 'string'
      || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(slot.playerId)
      || !Number.isFinite(slot.x) || slot.x < 0 || slot.x > config.tactics.pitch.length
      || !Number.isFinite(slot.y) || slot.y < 0 || slot.y > config.tactics.pitch.width
      || slotIds.has(slot.slotId) || playerIds.has(slot.playerId)) throw invalid();
    slotIds.add(slot.slotId);
    playerIds.add(slot.playerId);
    return {
      slotId: slot.slotId,
      playerId: slot.playerId,
      x: slot.x,
      y: slot.y,
      slotPosition: expected.get(slot.slotId),
    };
  });
  if (slotIds.size !== expected.size || slots.filter((slot) => slot.slotPosition === 'GK').length !== 1) throw invalid();
  return { formationId: value.formationId, slots };
}

function validateBody(body, rosterPositions = new Map()) {
  if (!body || typeof body !== 'object' || Array.isArray(body)
    || !Number.isInteger(body.slotIndex) || body.slotIndex < 1 || body.slotIndex > definitions.slotLimit
    || !styleIds.has(body.styleId)
    || (body.primary !== undefined && typeof body.primary !== 'boolean')) throw invalid();
  const inPossession = validatePhase(body.inPossession);
  const outOfPossession = validatePhase(body.outOfPossession);
  const ipPlayers = new Set(inPossession.slots.map((slot) => slot.playerId));
  if (ipPlayers.size !== outOfPossession.slots.length
    || outOfPossession.slots.some((slot) => !ipPlayers.has(slot.playerId))) throw invalid();
  let instructions;
  try {
    instructions = normalizeInstructions(body.instructions);
  } catch (err) {
    if (err instanceof RangeError) throw invalid();
    throw err;
  }
  let oppositionInstructions, setPiecePlan;
  try {
    oppositionInstructions = normalizeOppositionInstructions(body.oppositionInstructions ?? []);
    setPiecePlan = normalizeSetPiecePlan(body.setPiecePlan ?? defaultSetPiecePlan());
  } catch (err) {
    if (err instanceof RangeError) throw invalid();
    throw err;
  }
  const captainPriority = body.captainPriority ?? [];
  if (!Array.isArray(captainPriority) || captainPriority.length > 4
    || new Set(captainPriority).size !== captainPriority.length
    || captainPriority.some((id) => typeof id !== 'string'
      || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))) {
    throw invalid();
  }
  const ipSlotsByPlayer = new Map(inPossession.slots.map((slot) => [slot.playerId, slot]));
  const oopSlotsByPlayer = new Map(outOfPossession.slots.map((slot) => [slot.playerId, slot]));
  const requested = body.playerTactics;
  if (requested !== undefined && (!Array.isArray(requested) || requested.length > rosterPositions.size)) throw invalid();
  const requestedByPlayer = new Map();
  for (const player of requested ?? []) {
    if (!player || typeof player !== 'object' || Array.isArray(player)
      || typeof player.playerId !== 'string'
      || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(player.playerId)
      || requestedByPlayer.has(player.playerId) || !rosterPositions.has(player.playerId)) throw invalid();
    requestedByPlayer.set(player.playerId, player);
  }
  const playerTactics = {};
  for (const playerId of new Set([...ipPlayers, ...requestedByPlayer.keys()])) {
    const player = requestedByPlayer.get(playerId) ?? {};
    const ipPosition = ipSlotsByPlayer.get(playerId)?.slotPosition ?? rosterPositions.get(playerId);
    const oopPosition = oopSlotsByPlayer.get(playerId)?.slotPosition ?? rosterPositions.get(playerId);
    const ipRoleId = player.ipRoleId ?? defaultRole('IP', ipPosition);
    const oopRoleId = player.oopRoleId ?? defaultRole('OOP', oopPosition);
    if (!availableRoles('IP', ipPosition).some((item) => item.id === ipRoleId)
      || !availableRoles('OOP', oopPosition).some((item) => item.id === oopRoleId)
      || (player.instructions !== undefined && !Array.isArray(player.instructions))
      || new Set(player.instructions ?? []).size !== (player.instructions ?? []).length
      || instructionsClash(player.instructions ?? [])
      || (player.instructions ?? []).some((instructionId) => {
        const definition = playerInstructions.find((item) => item.id === instructionId);
        if (!definition) return true;
        const roleId = definition.phase === 'IP' ? ipRoleId : oopRoleId;
        return !!instructionLockReason(instructionId, roleId, instructions);
      })) throw invalid();
    playerTactics[playerId] = {
      ipRoleId,
      oopRoleId,
      instructions: [...(player.instructions ?? [])],
    };
  }
  return {
    slotIndex: body.slotIndex,
    primary: body.primary,
    styleId: body.styleId,
    inPossession,
    outOfPossession,
    instructions,
    playerTactics,
    oppositionInstructions,
    setPiecePlan,
    captainPriority: [...captainPriority],
  };
}

async function saveTactics(pool, userId, body, now = new Date()) {
  let profile;
  await transaction(pool, async (db) => {
    const club = (await db.query('SELECT id FROM clubs WHERE user_id=$1 FOR UPDATE', [userId])).rows[0];
    if (!club) throw new HttpError(404, 'CLUB_NOT_FOUND');
    const roster = (await db.query(
      'SELECT id, position FROM players WHERE club_id=$1 FOR UPDATE', [club.id])).rows;
    const rosterPositions = new Map(roster.map((player) => [player.id, player.position]));
    profile = validateBody(body, rosterPositions);
    if (profile.captainPriority.length) {
      const marks = profile.captainPriority.map((_, index) => `$${index + 2}`).join(',');
      const captains = (await db.query(
        `SELECT id FROM players WHERE club_id=$1 AND id IN (${marks}) FOR UPDATE`,
        [club.id, ...profile.captainPriority])).rows;
      if (captains.length !== profile.captainPriority.length) throw invalid();
    }
    const nextFixture = (await db.query(
      `SELECT kickoff_utc FROM fixtures
        WHERE (home_club_id=$1 OR away_club_id=$1) AND status='SCHEDULED'
        ORDER BY kickoff_utc LIMIT 1`, [club.id])).rows[0];
    const at = nextFixture?.kickoff_utc ?? now;
    const playerIds = profile.inPossession.slots.map((slot) => slot.playerId);
    const playerMarks = playerIds.map((_, index) => `$${index + 2}`).join(',');
    const availabilityMark = `$${playerIds.length + 2}`;
    const players = (await db.query(
      `SELECT id, position,
              (suspended_matches > 0 OR COALESCE(injured_until_utc > ${availabilityMark}, FALSE)) AS unavailable
         FROM players WHERE club_id=$1 AND id IN (${playerMarks}) FOR UPDATE`,
      [club.id, ...playerIds, at])).rows;
    if (players.length !== playerIds.length) throw invalid();
    const byId = new Map(players.map((player) => [player.id, player]));
    for (const phase of [profile.inPossession, profile.outOfPossession]) {
      const keeper = phase.slots.find((slot) => slot.slotPosition === 'GK');
      if (byId.get(keeper.playerId)?.position !== 'GK') throw invalid();
      for (const slot of phase.slots) {
        const player = byId.get(slot.playerId);
        if (!player || player.unavailable) throw new HttpError(409, 'PLAYER_UNAVAILABLE');
        if ((player.position === 'GK') !== (slot.slotPosition === 'GK')) throw invalid();
      }
    }

    const existing = (await db.query(
      'SELECT slot_index, is_primary, player_tactics FROM club_tactic_slots WHERE club_id=$1 FOR UPDATE', [club.id])).rows;
    const savedPlayerTactics = existing.find((slot) => slot.slot_index === profile.slotIndex)?.player_tactics ?? {};
    profile.playerTactics = Object.fromEntries([...rosterPositions].map(([playerId, position]) => [
      playerId,
      profile.playerTactics[playerId] ?? savedPlayerTactics[playerId] ?? {
        ipRoleId: defaultRole('IP', position),
        oopRoleId: defaultRole('OOP', position),
        instructions: [],
      },
    ]));
    const currentPrimary = existing.find((slot) => slot.is_primary)?.slot_index ?? null;
    const makePrimary = profile.primary === true || currentPrimary === null || currentPrimary === profile.slotIndex;
    if (makePrimary) await db.query('UPDATE club_tactic_slots SET is_primary=FALSE WHERE club_id=$1', [club.id]);
    await db.query(
      `INSERT INTO club_tactic_slots(club_id, slot_index, formation_ip_id, formation_oop_id, style_id, instructions,
         player_tactics, opposition_instructions, set_piece_plan, captain_priority, is_primary, updated_at_utc)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,now())
       ON CONFLICT (club_id, slot_index) DO UPDATE SET formation_ip_id=EXCLUDED.formation_ip_id,
         formation_oop_id=EXCLUDED.formation_oop_id, style_id=EXCLUDED.style_id,
         instructions=EXCLUDED.instructions, player_tactics=EXCLUDED.player_tactics,
         opposition_instructions=EXCLUDED.opposition_instructions, set_piece_plan=EXCLUDED.set_piece_plan,
         captain_priority=EXCLUDED.captain_priority,
         is_primary=EXCLUDED.is_primary, updated_at_utc=EXCLUDED.updated_at_utc`,
      [club.id, profile.slotIndex, profile.inPossession.formationId, profile.outOfPossession.formationId,
        profile.styleId, JSON.stringify(profile.instructions), JSON.stringify(profile.playerTactics),
        JSON.stringify(profile.oppositionInstructions), JSON.stringify(profile.setPiecePlan),
        JSON.stringify(profile.captainPriority), makePrimary]);
    await db.query('DELETE FROM club_lineup_slots WHERE club_id=$1 AND slot_index=$2', [club.id, profile.slotIndex]);
    const rows = [
      ...profile.inPossession.slots.map((slot) => ({ ...slot, phase: 'IP' })),
      ...profile.outOfPossession.slots.map((slot) => ({ ...slot, phase: 'OOP' })),
    ].map(({ slotId, playerId, x, y, phase }) => ({
      slot_id: slotId, player_id: playerId, x, y, phase,
    }));
    await db.query(
      `INSERT INTO club_lineup_slots(club_id, slot_index, phase, slot_id, player_id, x, y)
       SELECT $1, $2, phase, slot_id, player_id, x, y
         FROM jsonb_to_recordset($3::jsonb)
           AS r(phase varchar(3), slot_id text, player_id uuid, x numeric, y numeric)`,
      [club.id, profile.slotIndex, JSON.stringify(rows)]);
  });
  return profile;
}

async function loadClubTactics(db, clubId) {
  const profiles = (await db.query(
    `SELECT slot_index AS "slotIndex", formation_ip_id AS "formationIpId",
            formation_oop_id AS "formationOopId", style_id AS "styleId", instructions,
            player_tactics AS "playerTactics", opposition_instructions AS "oppositionInstructions",
            set_piece_plan AS "setPiecePlan", captain_priority AS "captainPriority",
            is_primary AS "isPrimary"
       FROM club_tactic_slots WHERE club_id=$1 ORDER BY slot_index`, [clubId])).rows;
  const rows = (await db.query(
    `SELECT slot_index AS "slotIndex", phase, slot_id AS "slotId", player_id AS "playerId", x, y
       FROM club_lineup_slots WHERE club_id=$1 ORDER BY slot_index, phase, slot_id`, [clubId])).rows;
  const slots = new Map();
  for (const row of rows) {
    const key = `${row.slotIndex}:${row.phase}`;
    if (!slots.has(key)) slots.set(key, []);
    slots.get(key).push(row);
  }
  return { profiles, slots };
}

async function loadTacticalContext(db, clubId) {
  const [club] = (await db.query(
    `SELECT u.level FROM clubs c LEFT JOIN users u ON u.id=c.user_id WHERE c.id=$1`, [clubId])).rows;
  const staff = (await db.query('SELECT role, tier FROM staff WHERE club_id=$1', [clubId])).rows;
  return tacticalStaffContext(club?.level ?? 1, staff);
}

module.exports = { saveTactics, validateBody, validatePhase, loadClubTactics, loadTacticalContext };
