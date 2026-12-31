import { useEffect, useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useApp, useLoad } from '../context';
import { errorText, num, when } from '../format';
import { MidfieldRows, PlaceName } from './PitchPlaces';
import { CELLS, FIT_COLOR, fitTag, movePlayer, nearestCell, placeOf, rankReplacements, shapeWarnings, toGrid } from '../lineupHelp';
import { C } from '../theme';
import { Button, Card, Muted, Row, Screen, T, Tabs, Waiting } from '../ui';
import Face from './Face';
import { autoPickDualLineup, formation, normalizeInstructions, playerInstructions, readyShapes, role as roleById, teamInstructionCount } from '../../../shared/tactics';
import { taskImpact } from '../../../shared/playerTasks';
import PlayerProfile, { flag, positionName } from './PlayerProfile';
import Draggable from './Draggable';
import PlayerSheet from './PlayerSheet';
import CreateTactic from './CreateTactic';
import Understanding from './Understanding';
import TeamShape, { ShapeWarnings } from './TeamShape';
import { AttackPanel, BoardPage, CaptainPanel, DefencePanel, Segments, SetPiecePanel } from './TacticVisuals';
import { backLine } from '../tacticAdvice';

const LINES = { GK: ['GK'], DEF: ['CB', 'FB'], MID: ['DM', 'CM', 'AM'], ATT: ['W', 'ST'] };
const title = (s) => s.replace(/([a-z0-9])([A-Z])/g, '$1 $2')
  .replace(/_/g, ' ')
  .toLowerCase()
  .replace(/\b[a-z]/g, (c) => c.toUpperCase())
  .replace(/\bGk\b/g, 'GK')
  .replace(/\bBuy In\b/g, 'Buy-in');
const status = (p) => (p.injuredUntilUtc ? `Injured until ${when(p.injuredUntilUtc)}` : p.suspendedMatches > 0 ? 'Suspended' : null);
const countdown = (finish, now) => {
  const seconds = Math.max(0, Math.ceil((Date.parse(finish) - now) / 1000));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return hours ? `${hours}h ${minutes}m` : `${minutes}m ${seconds % 60}s`;
};
const cell = { width: 46, textAlign: 'right' };

function List({ players, onSaved }) {
  const [line, setLine] = useState('ALL');
  const [openPlayerId, setOpenPlayerId] = useState(null);
  const [taskOpen, setTaskOpen] = useState(false);
  const [confirmReleasePlayer, setConfirmReleasePlayer] = useState(null);
  const [releasing, setReleasing] = useState(false);
  const [now, setNow] = useState(Date.now());
  const { api, notify } = useApp();
  const shown = line === 'ALL' ? players : players.filter((p) => LINES[line].includes(p.position));

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const assign = async (taskType, durationHours, playerIds) => {
    try {
      const result = await api('/squad/tasks', { body: { taskType, durationHours, playerIds } });
      notify(`${taskType === 'TRAINING' ? 'Training' : 'Rest'} started for ${result.players.length} player${result.players.length === 1 ? '' : 's'}.`);
      await onSaved();
      setTaskOpen(false);
      return true;
    } catch (error) {
      notify(errorText(error.code));
      return false;
    }
  };

  const release = (player) => setConfirmReleasePlayer(player);

  const confirmRelease = async () => {
    if (!confirmReleasePlayer || releasing) return;
    setReleasing(true);
    try {
      await api(`/squad/players/${confirmReleasePlayer.id}/release`, { method: 'POST' });
      notify(`${confirmReleasePlayer.name} released.`);
      setConfirmReleasePlayer(null);
      setOpenPlayerId(null);
      await onSaved();
    } catch (error) {
      notify(errorText(error.code));
    } finally {
      setReleasing(false);
    }
  };

  return (
    <>
      <Button label="ASSIGN A TASK" onPress={() => setTaskOpen(true)} />
      <Tabs small value={line} onChange={setLine} items={['ALL', 'GK', 'DEF', 'MID', 'ATT'].map((x) => [x, x])} />
      {shown.map((p) => (
        <Pressable key={p.id} accessibilityRole="button" onPress={() => setOpenPlayerId(p.id)}>
          <Card style={s.squadPlayerCard}>
            <Face id={p.id} size={46} />
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <T numberOfLines={1} style={s.playerName}>{p.name}</T>
              {p.title ? <T numberOfLines={1} style={{ fontSize: 11, fontWeight: '700', color: '#FACC15' }}>★ {p.title}</T> : null}
              <Muted>{p.age} · {flag(p.countryCode)} · {positionName(p.position)}</Muted>
              {status(p) ? <T style={{ fontSize: 11, fontWeight: '700', color: C.redSoft }}>{status(p)}</T> : null}
            </View>
            <View style={[s.statusBadge, p.squadStatus === 'FIRST_ELEVEN' && s.statusFirst]}>
              <T style={s.statusText}>{p.squadStatus === 'FIRST_ELEVEN' ? 'First Eleven' : p.squadStatus === 'RESERVE' ? 'Reserve' : 'Idle'}</T>
            </View>
            <View style={s.playerVitals}>
              <Muted>♥ {Math.round(p.morale)}%</Muted>
              <Muted>⚡ {Math.round(p.energy)}%</Muted>
              {p.taskFinishesAt ? <Muted>{title(p.taskType)} · {countdown(p.taskFinishesAt, now)}</Muted> : null}
            </View>
          </Card>
        </Pressable>
      ))}
      {openPlayerId ? <PlayerProfile playerId={openPlayerId} onClose={() => setOpenPlayerId(null)} onRelease={release} onChanged={onSaved} /> : null}
      <TaskModal visible={taskOpen} players={players} onClose={() => setTaskOpen(false)} onStart={assign} />
      <Modal transparent visible={Boolean(confirmReleasePlayer)} animationType="fade"
        onRequestClose={() => { if (!releasing) setConfirmReleasePlayer(null); }}>
        <View style={s.profileScrim}>
          <View style={s.profileModal}>
            <T style={{ fontSize: 18, fontWeight: '700' }}>Release player?</T>
            <Muted>{confirmReleasePlayer ? `Release ${confirmReleasePlayer.name} from your squad? They will become a free agent.` : ''}</Muted>
            <Button label={releasing ? 'RELEASING…' : 'RELEASE PLAYER'} onPress={confirmRelease} disabled={releasing} />
            <Button label="CANCEL" kind="quiet" onPress={() => setConfirmReleasePlayer(null)} disabled={releasing} />
          </View>
        </View>
      </Modal>
    </>
  );
}

function TaskModal({ visible, players, onClose, onStart }) {
  const [taskType, setTaskType] = useState('TRAINING');
  const [durationHours, setDurationHours] = useState(1);
  const [selectedIds, setSelectedIds] = useState([]);
  const [busy, setBusy] = useState(false);
  const { experience, ability, morale, condition } = taskImpact(taskType, durationHours);
  const selected = players.filter((player) => selectedIds.includes(player.id));
  const energyCost = taskType === 'TRAINING' ? durationHours * 5 : 0;
  const hasUnavailableSelection = selected.some((player) => player.taskFinishesAt
    || Number(player.energy) < energyCost);

  const start = async () => {
    setBusy(true);
    try {
      const started = await onStart(taskType, durationHours, selectedIds);
      if (started) setSelectedIds([]);
    } finally {
      setBusy(false);
    }
  };

  const toggle = (id) => setSelectedIds((current) => current.includes(id)
    ? current.filter((playerId) => playerId !== id)
    : [...current, id]);

  return (
    <Modal transparent visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={s.profileScrim}>
        <View style={s.taskModal}>
          <Row style={{ justifyContent: 'space-between' }}>
            <T style={s.profileTitle}>Assign a task</T>
            <Pressable accessibilityRole="button" accessibilityLabel="Close task assignment" onPress={onClose} style={s.profileClose}><T style={s.profileCloseText}>×</T></Pressable>
          </Row>
          <Tabs value={taskType} onChange={setTaskType} items={[['TRAINING', 'Training'], ['REST', 'Rest']]} />
          <Row style={s.taskDurations}>
            {[1, 3, 7].map((hours) => (
              <Pressable key={hours} accessibilityRole="radio" accessibilityState={{ checked: durationHours === hours }}
                onPress={() => setDurationHours(hours)} style={[s.taskDuration, durationHours === hours && s.taskDurationOn]}>
                <T style={durationHours === hours && { color: C.lime }}>{hours} {hours === 1 ? 'hour' : 'hours'}</T>
              </Pressable>
            ))}
          </Row>
          <T style={s.taskLabel}>SELECT PLAYERS · {selectedIds.length} SELECTED</T>
          {selected.length ? (
            <ScrollView horizontal style={s.selectedPlayers} contentContainerStyle={s.selectedPlayerList}>
              {selected.map((player) => (
                <Pressable key={player.id} accessibilityRole="button" accessibilityLabel={`Remove ${player.name}`}
                  onPress={() => toggle(player.id)} style={s.selectedPlayer}>
                  <T numberOfLines={1}>{player.name}</T><T style={s.removeSelected}>×</T>
                </Pressable>
              ))}
            </ScrollView>
          ) : <Muted>Select one or more players below.</Muted>}
          <ScrollView style={s.taskRoster} nestedScrollEnabled>
            {players.map((player) => {
              const active = selectedIds.includes(player.id);
              const unavailable = !!player.taskFinishesAt || Number(player.energy) < energyCost;
              return (
                <Pressable key={player.id} accessibilityRole="checkbox" accessibilityState={{ checked: active, disabled: unavailable }}
                  disabled={unavailable} onPress={() => toggle(player.id)} style={[s.taskPlayerRow, active && s.taskPlayerSelected]}>
                  <Face id={player.id} size={34} style={{ marginRight: 8 }} />
                  <View style={{ flex: 1 }}>
                    <T>{player.name}</T>
                    <Muted>{positionName(player.position)} · ⚡ {Math.round(player.energy)}%</Muted>
                    {player.taskFinishesAt ? <Muted>Busy · {countdown(player.taskFinishesAt, Date.now())}</Muted>
                      : Number(player.energy) < energyCost ? <Muted>Not enough energy</Muted> : null}
                  </View>
                  <T style={{ color: active ? C.lime : C.muted }}>{active ? '✓' : unavailable ? '—' : '+'}</T>
                </Pressable>
              );
            })}
          </ScrollView>
          <Card style={s.impactCard}>
            <T style={s.taskLabel}>IMPACTS PREVIEW · PER PLAYER</T>
            <View style={s.impactGrid}>
              <Impact label="Experience" value={experience} unit="XP" />
              <Impact label="Ability" value={ability} unit="OVR" />
              <Impact label="Morale" value={morale} unit="%" />
              <Impact label="Condition" value={condition} unit="%" />
            </View>
          </Card>
          <Button label={busy ? 'STARTING…' : 'START THE TASK'} onPress={start}
            disabled={busy || !selectedIds.length || hasUnavailableSelection} />
        </View>
      </View>
    </Modal>
  );
}

function Impact({ label, value, unit }) {
  const positive = value > 0;
  const negative = value < 0;
  return (
    <View style={s.impactItem}>
      <Muted>{label}</Muted>
      <T style={{ color: positive ? C.lime : negative ? C.redSoft : C.muted, fontWeight: '700' }}>
        {positive ? '+' : ''}{value}{value ? ` ${unit}` : ` ${unit}`}
      </T>
    </View>
  );
}

const editorFrom = (data) => ({
  slotIndex: data.slotIndex,
  primary: data.primary,
  styleId: data.styleId,
  inPossession: toGrid({
    formationId: data.inPossession.formationId,
    instructions: data.instructions.inPossession,
    slots: data.inPossession.starters.map((p) => ({ slotId: p.slot, playerId: p.id, x: Number(p.x), y: Number(p.y) })),
  }),
  outOfPossession: toGrid({
    formationId: data.outOfPossession.formationId,
    instructions: data.instructions.outOfPossession,
    slots: data.outOfPossession.starters.map((p) => ({ slotId: p.slot, playerId: p.id, x: Number(p.x), y: Number(p.y) })),
  }),
  playerTactics: Object.fromEntries((data.rosterPlayerTactics ?? data.playerTactics ?? []).map((player) => [player.playerId, {
    ipRoleId: player.ipRoleId,
    oopRoleId: player.oopRoleId,
    instructions: [...player.instructions],
  }])),
  oppositionInstructions: [...(data.oppositionInstructions ?? [])],
  setPiecePlan: { ...(data.setPiecePlan ?? data.defaultSetPiecePlan) },
  captainPriority: [...(data.captainPriority ?? [])],
});

function tacticsRequestBody(editor, players) {
  return {
    slotIndex: editor.slotIndex,
    primary: editor.primary,
    styleId: editor.styleId,
    instructions: {
      inPossession: editor.inPossession.instructions,
      outOfPossession: editor.outOfPossession.instructions,
    },
    oppositionInstructions: editor.oppositionInstructions,
    setPiecePlan: editor.setPiecePlan,
    captainPriority: editor.captainPriority,
    inPossession: {
      formationId: editor.inPossession.formationId,
      slots: editor.inPossession.slots,
    },
    outOfPossession: {
      formationId: editor.outOfPossession.formationId,
      slots: editor.outOfPossession.slots,
    },
    playerTactics: players.map((player) => ({
      playerId: player.id,
      ...editor.playerTactics[player.id],
    })),
  };
}

function piLockReason(instruction, role, instructions) {
  if (role?.enforcesInstructions?.includes(instruction.id)) return 'ENFORCED_BY_ROLE';
  for (const conflict of instruction.conflicts) {
    const [phase, key] = conflict.path.split('.');
    const active = instructions[phase]?.[key];
    if (Array.isArray(active) ? conflict.values.some((value) => active.includes(value)) : conflict.values.includes(active)) {
      return 'CONFLICTS_WITH_TEAM_INSTRUCTION';
    }
  }
  return null;
}

function updateRoleRecord(editor, data, playerId, phaseName, roleId) {
  if (!editor?.playerTactics[playerId]) return editor;
  const record = editor.playerTactics[playerId];
  const nextRecord = {
    ...record,
    [phaseName === 'inPossession' ? 'ipRoleId' : 'oopRoleId']: roleId,
  };
  const nextRole = data.roles.find((item) => item.id === roleId);
  const instructions = nextRecord.instructions.filter((id) => {
    const instruction = data.playerInstructions.find((item) => item.id === id);
    return !piLockReason(instruction, nextRole, {
      inPossession: editor.inPossession.instructions,
      outOfPossession: editor.outOfPossession.instructions,
    });
  });
  return {
    ...editor,
    playerTactics: {
      ...editor.playerTactics,
      [playerId]: { ...nextRecord, instructions },
    },
  };
}

function toggleInstructionRecord(editor, playerId, instructionId) {
  const record = editor?.playerTactics[playerId];
  if (!record) return editor;
  const active = record.instructions.includes(instructionId);
  const clashing = playerInstructions.find((item) => item.id === instructionId)?.excludes ?? []; // the new order replaces its opposite
  return {
    ...editor,
    playerTactics: {
      ...editor.playerTactics,
      [playerId]: {
        ...record,
        instructions: active
          ? record.instructions.filter((id) => id !== instructionId)
          : [...record.instructions.filter((id) => !clashing.includes(id)), instructionId],
      },
    },
  };
}

// Who could play in this place, best first
function ReplaceSheet({ name, player, slotId, heading, squad, onPick, onMarket, onClose }) {
  const { position } = placeOf(slotId);
  const ranked = rankReplacements(squad, position);
  const now = player ? fitTag(player.position, position) : null;
  return (
    <Modal transparent visible animationType="slide" onRequestClose={onClose}>
      <View style={s.drawerScrim}>
        <View style={[s.playerDrawer, { maxHeight: '80%' }]}>
          <T style={{ fontSize: 17, fontWeight: '700' }}>{name}</T>
          {now ? <Row><Muted>Playing {slotId} · OVR {player.ovr}</Muted><T style={{ fontSize: 12, fontWeight: '700', color: FIT_COLOR[now.tag] }}>{now.tag}</T></Row> : null}
          <Muted style={{ fontWeight: '700' }}>{heading}</Muted>
          <ScrollView style={{ flexShrink: 1 }}>
            {ranked.map(({ player: p, tag, rating }) => (
              <Pressable key={p.id} accessibilityRole="button" onPress={() => onPick(p)} style={[s.rosterRow, { minHeight: 52 }]}>
                <T style={{ width: 28, fontSize: 12, fontWeight: '700' }}>{p.position}</T>
                <View style={{ flex: 1, gap: 2 }}>
                  <T numberOfLines={1}>{p.name}</T>
                  <Muted>⚡ {Math.round(p.energy)}%  ♥ {Math.round(p.morale)}%</Muted>
                </View>
                <T style={{ color: FIT_COLOR[tag], fontSize: 10, fontWeight: '700' }}>{tag}</T>
                <T style={{ width: 28, textAlign: 'right', fontWeight: '700', color: FIT_COLOR[tag] }}>{rating}</T>
              </Pressable>
            ))}
            {!ranked.length ? <Muted>No available player can play here.</Muted> : null}
          </ScrollView>
          {onMarket ? <Button label={`SEARCH THE MARKET FOR ${position}`} onPress={() => onMarket(position)} /> : null}
          <Button label="CLOSE" kind="quiet" onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}

function Tactics({ squadPlayers }) {
  const [slotIndex, setSlotIndex] = useState(null);
  const tactics = useLoad(slotIndex === null ? '/tactics' : `/tactics?slot=${slotIndex}`);
  const { api, go, notify } = useApp();
  const [section, setSection] = useState('FORMATION');
  const [board, setBoard] = useState(null); // DEFENCE, ATTACK or SET PIECES, each on its own page
  const [phase, setPhase] = useState('inPossession');
  const [shapeOpen, setShapeOpen] = useState(false);
  const [editor, setEditor] = useState(null);
  const [selectedSlot, setSelectedSlot] = useState(null);
  const [drawerPlayerId, setDrawerPlayerId] = useState(null);
  const [sheet, setSheet] = useState(null); // 'replace' for a player, 'fill' for an empty place
  const [dragging, setDragging] = useState(null);
  const [creating, setCreating] = useState(false);
  const [baseline, setBaseline] = useState(null); // the tactic as last loaded or saved
  const [pitchSize, setPitchSize] = useState({ width: 0, height: 0 });
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null);
  useEffect(() => {
    if (tactics.data) {
      if (slotIndex === null) setSlotIndex(tactics.data.slotIndex);
      const loaded = editorFrom(tactics.data);
      setEditor(loaded);
      setBaseline(JSON.stringify(loaded));
      setSelectedSlot(tactics.data.inPossession.starters[0]?.slot ?? null);
    }
  }, [tactics.data, slotIndex]);

  const data = tactics.data;
  const activeSlotIndex = slotIndex ?? data?.slotIndex ?? 1;
  const roster = useMemo(() => {
    const full = new Map(squadPlayers.map((p) => [p.id, p]));
    return (data?.players ?? []).map((p) => ({ ...(full.get(p.id) ?? {}), ...p }));
  }, [data, squadPlayers]);
  const playerById = useMemo(() => new Map(roster.map((p) => [p.id, p])), [roster]);
  const phaseEditor = editor?.[phase];
  const shapeName = phaseEditor?.slots.length ? formation(phaseEditor.formationId).name : '';
  const style = data?.styles.find((s) => s.id === editor?.styleId);
  const phases = ['inPossession', 'outOfPossession'];
  const phaseValid = (phaseName) => {
    const current = editor?.[phaseName];
    if (!current || current.slots.length !== 11
      || new Set(current.slots.map((item) => item.slotId)).size !== 11
      || new Set(current.slots.map((item) => item.playerId)).size !== 11
      || current.slots.some((item) => !playerById.get(item.playerId)?.available)) return false;
    return playerById.get(current.slots.find((item) => item.slotId === 'GK')?.playerId)?.position === 'GK';
  };
  const samePlayers = !!editor && editor.inPossession.slots.length === 11 && editor.outOfPossession.slots.length === 11
    && editor.inPossession.slots.every((slot) => editor.outOfPossession.slots.some((other) => other.playerId === slot.playerId));
  const validLineups = phases.every(phaseValid) && samePlayers;

  function alignPlayerTactics(playerTactics, inPossessionSlots, outOfPossessionSlots, team = {
    inPossession: editor.inPossession.instructions, outOfPossession: editor.outOfPossession.instructions,
  }) {
    const positionFor = (phaseName, playerId) => {
      const slots = phaseName === 'inPossession' ? inPossessionSlots : outOfPossessionSlots;
      return placeOf(slots.find((slot) => slot.playerId === playerId)?.slotId)?.position;
    };
    return Object.fromEntries(roster.map(({ id: playerId, position }) => {
      const ipPosition = positionFor('inPossession', playerId) ?? position;
      const oopPosition = positionFor('outOfPossession', playerId) ?? position;
      const record = playerTactics[playerId] ?? {
        ipRoleId: data.defaultRoles.IP[ipPosition],
        oopRoleId: data.defaultRoles.OOP[oopPosition],
        instructions: [],
      };
      const ipRole = data.roles.find((item) => item.id === record.ipRoleId);
      const oopRole = data.roles.find((item) => item.id === record.oopRoleId);
      const ipRoleId = ipRole?.phase === 'IP' && ipRole.positions.includes(ipPosition)
        ? record.ipRoleId : data.defaultRoles.IP[ipPosition];
      const oopRoleId = oopRole?.phase === 'OOP' && oopRole.positions.includes(oopPosition)
        ? record.oopRoleId : data.defaultRoles.OOP[oopPosition];
      const validInstructions = (record.instructions ?? []).filter((id) => {
        const instruction = data.playerInstructions.find((item) => item.id === id);
        const selectedRole = instruction?.phase === 'IP'
          ? data.roles.find((item) => item.id === ipRoleId)
          : data.roles.find((item) => item.id === oopRoleId);
        return instruction && !piLockReason(instruction, selectedRole, team);
      });
      return [playerId, { ipRoleId, oopRoleId, instructions: validInstructions }];
    }));
  }

  function chooseFormation(id) {
    const nextShape = formation(id);
    const otherPhase = phase === 'inPossession' ? 'outOfPossession' : 'inPossession';
    const otherSlots = editor[otherPhase].slots;
    const selectedIds = new Set(otherSlots.map((slot) => slot.playerId));
    const pool = roster.filter((player) => selectedIds.has(player.id));
    const oldAssignments = editor[phase].slots.map((slot) => ({
      position: placeOf(slot.slotId)?.position,
      playerId: slot.playerId,
    }));
    const take = (predicate) => {
      const index = pool.findIndex(predicate);
      return index < 0 ? null : pool.splice(index, 1)[0];
    };
    pool.sort((a, b) => b.ovr - a.ovr || a.name.localeCompare(b.name));
    const slots = nextShape.slots.map(([slotId, position, x, y]) => {
      const isEligible = (player) => position === 'GK' ? player.position === 'GK' : player.position !== 'GK';
      let player = take((p) => oldAssignments.some((old) => old.position === position && old.playerId === p.id) && isEligible(p));
      if (!player && position !== 'GK') {
        player = take((p) => isEligible(p) && data.familiarity.secondary[position]?.includes(p.position));
      }
      if (!player) player = take((p) => p.position === position);
      if (!player && position !== 'GK') player = take((p) => p.position !== 'GK');
      return { slotId, playerId: player?.id ?? '', x, y };
    });
    const ipSlots = phase === 'inPossession' ? slots : editor.inPossession.slots;
    const oopSlots = phase === 'outOfPossession' ? slots : editor.outOfPossession.slots;
    setEditor((old) => ({
      ...old,
      [phase]: { ...old[phase], formationId: id, slots },
      playerTactics: alignPlayerTactics(old.playerTactics, ipSlots, oopSlots),
    }));
    setSelectedSlot(slots[0]?.slotId ?? null);
    setMessage(null);
  }

  function autoPick(mode) {
    const picked = autoPickDualLineup(
      roster,
      editor.inPossession,
      editor.outOfPossession,
      editor.playerTactics,
      mode,
    );
    if (!picked) {
      setMessage('NOT_ENOUGH_ELIGIBLE');
      return;
    }
    setEditor((old) => ({
      ...old,
      inPossession: { ...old.inPossession, slots: picked.inPossession.slots },
      outOfPossession: { ...old.outOfPossession, slots: picked.outOfPossession.slots },
      playerTactics: alignPlayerTactics(
        Object.fromEntries(Object.entries(old.playerTactics).map(([playerId, record]) => [
          playerId,
          { ...record, ...(picked.playerRoles[playerId] ?? {}) },
        ])),
        picked.inPossession.slots,
        picked.outOfPossession.slots,
      ),
    }));
    setMessage(null);
  }

  // From the Create Tactic screens: the style brings its instructions, the shape gets our best eleven
  function createTactic(styleId, shapeId) {
    const team = normalizeInstructions(data.styles.find((item) => item.id === styleId).instructions);
    const empty = { formationId: shapeId, slots: [] };
    const picked = autoPickDualLineup(roster, empty, empty);
    setCreating(false);
    if (!picked) { setMessage('NOT_ENOUGH_ELIGIBLE'); return; }
    setEditor((old) => ({
      ...old,
      styleId,
      inPossession: { formationId: shapeId, slots: picked.inPossession.slots, instructions: team.inPossession },
      outOfPossession: { formationId: shapeId, slots: picked.outOfPossession.slots, instructions: team.outOfPossession },
      playerTactics: alignPlayerTactics({}, picked.inPossession.slots, picked.outOfPossession.slots, team),
    }));
    setSelectedSlot('GK');
    setMessage(null);
  }

  function assignPlayer(player) {
    if (!selectedSlot || !player.available) return;
    if ((player.position === 'GK') !== (selectedSlot === 'GK')) return;
    setEditor((old) => {
      const slots = old[phase].slots.map((item) => ({ ...item }));
      const target = slots.findIndex((item) => item.slotId === selectedSlot);
      const from = slots.findIndex((item) => item.playerId === player.id);
      const replacedId = slots[target].playerId;
      if (from >= 0) [slots[target].playerId, slots[from].playerId] = [slots[from].playerId, slots[target].playerId];
      else {
        slots[target].playerId = player.id;
        const otherPhase = phase === 'inPossession' ? 'outOfPossession' : 'inPossession';
        const otherSlots = old[otherPhase].slots.map((item) => item.playerId === replacedId
          ? { ...item, playerId: player.id } : item);
        const ipSlots = phase === 'inPossession' ? slots : otherSlots;
        const oopSlots = phase === 'outOfPossession' ? slots : otherSlots;
        const playerTactics = {
          ...old.playerTactics,
          [player.id]: old.playerTactics[player.id] ?? {},
        };
        return {
          ...old,
          [phase]: { ...old[phase], slots },
          [otherPhase]: { ...old[otherPhase], slots: otherSlots },
          playerTactics: alignPlayerTactics(playerTactics, ipSlots, oopSlots),
        };
      }
      const ipSlots = phase === 'inPossession' ? slots : old.inPossession.slots;
      const oopSlots = phase === 'outOfPossession' ? slots : old.outOfPossession.slots;
      return {
        ...old,
        [phase]: { ...old[phase], slots },
        playerTactics: alignPlayerTactics(old.playerTactics, ipSlots, oopSlots),
      };
    });
    setMessage(null);
  }

  function moveTo(from, to) {
    const next = movePlayer(phaseEditor, from, to);
    if (!next) { if (from !== to && from !== 'GK') setMessage('KEEP_DEFENDERS'); return; }
    setEditor((old) => {
      const ipSlots = phase === 'inPossession' ? next.slots : old.inPossession.slots;
      const oopSlots = phase === 'outOfPossession' ? next.slots : old.outOfPossession.slots;
      return { ...old, [phase]: next, playerTactics: alignPlayerTactics(old.playerTactics, ipSlots, oopSlots) };
    });
    setSelectedSlot(to);
    setMessage(null);
  }

  // Where the player is while a finger moves him, in the same percentages as the cells
  const dragAt = (slotId, dx, dy) => {
    const start = placeOf(slotId), inside = (v) => Math.max(0, Math.min(100, v));
    return { left: inside(start.left + dx / pitchSize.width * 100), top: inside(start.top + dy / pitchSize.height * 100) };
  };
  const dragPlayer = (slotId, dx, dy) => {
    if (!pitchSize.width) return;
    const at = dragAt(slotId, dx, dy);
    setDragging({ slotId, ...at, target: nearestCell(at.left, at.top).id });
  };
  const dropPlayer = (slotId, dx, dy) => {
    const at = dragAt(slotId, dx, dy);
    setDragging(null);
    moveTo(slotId, nearestCell(at.left, at.top).id);
  };

  function updateInstruction(phaseName, key, value) {
    setEditor((old) => {
      const instructions = old[phaseName].instructions;
      const nextValue = key === 'finalThird'
        ? (instructions.finalThird.includes(value)
          ? instructions.finalThird.filter((item) => item !== value)
          : [...instructions.finalThird, value])
        : value;
      const nextInstructions = { ...instructions, [key]: nextValue };
      const nextTeamInstructions = {
        ...old,
        [phaseName]: { ...old[phaseName], instructions: nextInstructions },
      };
      const playerTactics = Object.fromEntries(Object.entries(old.playerTactics).map(([playerId, record]) => {
        const ipRole = data.roles.find((item) => item.id === record.ipRoleId);
        const oopRole = data.roles.find((item) => item.id === record.oopRoleId);
        return [playerId, {
          ...record,
          instructions: record.instructions.filter((id) => {
            const instruction = data.playerInstructions.find((item) => item.id === id);
            const selectedRole = instruction?.phase === 'IP' ? ipRole : oopRole;
            return !instruction || !piLockReason(instruction, selectedRole, {
              inPossession: nextTeamInstructions.inPossession.instructions,
              outOfPossession: nextTeamInstructions.outOfPossession.instructions,
            });
          }),
        }];
      }));
      return {
        ...nextTeamInstructions,
        playerTactics,
      };
    });
  }

  function updatePlayerRole(playerId, phaseName, roleId) {
    setEditor((old) => updateRoleRecord(old, data, playerId, phaseName, roleId));
    setMessage(null);
  }

  function togglePlayerInstruction(playerId, instructionId) {
    setEditor((old) => toggleInstructionRecord(old, playerId, instructionId));
    setMessage(null);
  }

  function toggleOppositionInstruction(targetPosition, instructionId) {
    const exists = editor.oppositionInstructions.some((item) => (
      item.targetPosition === targetPosition && item.instructionId === instructionId
    ));
    if (!exists && editor.oppositionInstructions.length >= data.oppositionOptions.maximum) {
      setMessage('MAX_OPPOSITION_INSTRUCTIONS');
      return;
    }
    setEditor((old) => {
      return {
        ...old,
        oppositionInstructions: exists
          ? old.oppositionInstructions.filter((item) => (
            item.targetPosition !== targetPosition || item.instructionId !== instructionId
          ))
          : [...old.oppositionInstructions, { targetPosition, instructionId }],
      };
    });
    setMessage(null);
  }

  async function save() {
    if (!validLineups || saving) return;
    setSaving(true);
    setMessage(null);
    try {
      const saved = await api('/tactics', { method: 'PUT', body: tacticsRequestBody(editor, roster) });
      const loaded = editorFrom(saved);
      setEditor(loaded);
      setBaseline(JSON.stringify(loaded));
      setSelectedSlot(saved.inPossession.starters[0]?.slot ?? null);
      setMessage('TACTICS_SAVED');
    } catch (error) {
      setMessage(error.code ?? 'NETWORK');
    } finally {
      setSaving(false);
    }
  }

  if (!data || !editor || editor.slotIndex !== activeSlotIndex || !phaseEditor.slots.length) return <Waiting {...tactics} />;
  const shortName = (id) => playerById.get(id)?.name.split(' ').at(-1) ?? 'Empty';
  const warnings = shapeWarnings(editor.inPossession, editor.outOfPossession, (id) => editor.playerTactics[id]?.ipRoleId, shortName);
  const selected = phaseEditor.slots.find((slot) => slot.slotId === selectedSlot);
  const targetPosition = placeOf(selectedSlot)?.position;
  const changed = JSON.stringify(editor) !== baseline;
  const activePlayerIds = new Set(editor.inPossession.slots.map((item) => item.playerId));
  // Counted from what is on screen, so it moves with every change
  const tacticalComplexityScore = teamInstructionCount({ inPossession: editor.inPossession.instructions, outOfPossession: editor.outOfPossession.instructions })
    + [...activePlayerIds].reduce((sum, playerId) => sum + (editor.playerTactics[playerId]?.instructions.length ?? 0), 0)
    + editor.oppositionInstructions.length;
  const overloaded = tacticalComplexityScore > data.complexity.capacity;
  return (
    <>
      <Row style={{ justifyContent: 'space-between' }}>
        <View style={{ flex: 1 }}><Tabs small value={String(slotIndex)} onChange={(value) => {
          setSlotIndex(Number(value));
          setMessage(null);
        }} items={[1, 2, 3].map((value) => [String(value), `SLOT ${value}`])} /></View>
        <Button label={editor.primary ? 'PRIMARY' : 'MAKE PRIMARY'} kind="quiet"
          onPress={() => setEditor((old) => ({ ...old, primary: true }))} />
      </Row>
      {changed ? (
        <Card style={{ borderColor: C.lime, flexDirection: 'row', alignItems: 'center' }}>
          <T style={{ flex: 1, fontWeight: '600' }}>You have unsaved changes</T>
          <Button label={saving ? 'SAVING…' : 'SAVE'} onPress={save} disabled={!validLineups || saving} />
        </Card>
      ) : null}
      <Segments perRow={3} dense value={section} onChange={(id) => (['DEFENCE', 'ATTACK', 'SET PIECES'].includes(id) ? setBoard(id) : setSection(id))}
        options={[['FORMATION', 'Formation'], ['DEFENCE', 'Defence'], ['ATTACK', 'Attack'], ['SET PIECES', 'Set pieces'], ['CAPTAIN', 'Captain'], ['OPPOSITION', 'Opponent']]} />
      {section === 'FORMATION' ? (
        <>
          <Tabs small value={phase} onChange={(value) => {
            setPhase(value);
            setSelectedSlot(editor[value].slots[0]?.slotId ?? null);
          }} items={phases.map((value) => [value, value === 'inPossession' ? 'IN POSSESSION' : 'OUT OF POSSESSION'])} />
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <Row>
              {readyShapes().map((item) => (
                <Pressable key={item.id} accessibilityRole="button" accessibilityState={{ selected: item.id === phaseEditor.formationId }}
                  onPress={() => chooseFormation(item.id)} style={[s.formationChip, item.id === phaseEditor.formationId && s.selectedChip]}>
                  <T style={s.chipText}>{item.name}</T>
                </Pressable>
              ))}
            </Row>
          </ScrollView>
          <View onLayout={(event) => setPitchSize(event.nativeEvent.layout)} style={s.editorPitch}>
            <View pointerEvents="none" style={[s.pitchLine, { top: '47%' }]} />
            <View pointerEvents="none" style={s.pitchCircle} />
            <MidfieldRows />
            <View pointerEvents="none" style={s.penaltyArea} />
            {CELLS.filter((cell) => !phaseEditor.slots.some((slot) => slot.slotId === cell.id)).map((cell) => (
              <Pressable key={cell.id} accessibilityRole="button" accessibilityLabel={`${cell.id}, empty place`}
                onPress={() => { setSelectedSlot(cell.id); setSheet('fill'); }}
                style={[s.place, { left: `${cell.left}%`, top: `${cell.top}%` }]}>
                <View style={[s.emptyCell, dragging?.target === cell.id && s.targetCell]}><PlaceName>{cell.name}</PlaceName></View>
              </Pressable>
            ))}
            <View pointerEvents="none" style={StyleSheet.absoluteFill}>
              {data.partnerships.map((partnership) => {
                const [a, b] = [partnership.playerAId, partnership.playerBId]
                  .map((id) => placeOf(phaseEditor.slots.find((slot) => slot.playerId === id)?.slotId));
                if (!a || !b || !pitchSize.width || Math.hypot(a.left - b.left, a.top - b.top) > 30) return null;
                const [ax, bx] = [a, b].map((cell) => cell.left / 100 * pitchSize.width);
                const [ay, by] = [a, b].map((cell) => cell.top / 100 * pitchSize.height);
                const length = Math.hypot(bx - ax, by - ay);
                return (
                  <View key={`${partnership.playerAId}-${partnership.playerBId}`}
                    accessibilityLabel={`Partnership strength ${partnership.strength}`}
                    style={[s.partnershipLine, {
                      left: (ax + bx - length) / 2, top: (ay + by) / 2,
                      width: length, opacity: 0.35 + partnership.strength / 160,
                      backgroundColor: partnership.strength >= 50 ? C.lime : '#FACC15',
                      transform: [{ rotateZ: `${Math.atan2(by - ay, bx - ax) * 180 / Math.PI}deg` }],
                    }]} />
                );
              })}
            </View>
            {phaseEditor.slots.map((slot) => {
              const player = playerById.get(slot.playerId);
              const place = placeOf(slot.slotId);
              const held = dragging?.slotId === slot.slotId;
              const at = held ? dragging : place;
              const color = player ? FIT_COLOR[fitTag(player.position, place.position).tag] : C.border;
              const roleId = editor.playerTactics[slot.playerId]?.[phase === 'inPossession' ? 'ipRoleId' : 'oopRoleId'];
              return (
                <Draggable key={slot.playerId} label={`${slot.slotId}, ${player?.name ?? 'empty'}`} fixed={slot.slotId === 'GK'}
                  onTap={() => { setSelectedSlot(slot.slotId); if (player) setDrawerPlayerId(player.id); else setSheet('replace'); }}
                  onMove={(dx, dy) => dragPlayer(slot.slotId, dx, dy)} onDrop={(dx, dy) => dropPlayer(slot.slotId, dx, dy)} onCancel={() => setDragging(null)}
                  style={[s.place, { left: `${at.left}%`, top: `${at.top}%` }, held && { zIndex: 5, opacity: 0.9, transform: [{ scale: 1.15 }] }]}>
                  <View style={[s.playerCell, { borderColor: color }, dragging?.target === slot.slotId && !held && s.targetCell]}>
                    <T style={s.playerCellSlot}>{place.name}</T>
                    <T style={[s.playerCellOvr, { color }]}>{player?.ovr ?? '-'}</T>
                  </View>
                  <T numberOfLines={1} style={s.playerCellName}>{player?.name.split(' ').at(-1) ?? 'Empty'}</T>
                  {roleId ? <T numberOfLines={2} style={s.playerCellRole}>{roleById(roleId).name}</T> : null}
                </Draggable>
              );
            })}
          </View>
          <Muted>Hold a player and drag him to any place, or onto a team-mate to swap. Tap him to choose his role, his jobs or a replacement.</Muted>
          <Muted>Green: natural · yellow: accomplished · red: unfamiliar. Lines show partnerships.</Muted>
          <Row>
            <View style={{ flex: 1 }}><Button label="BEST PLAYERS" kind="quiet" onPress={() => autoPick('BEST_AVAILABLE')} /></View>
            <View style={{ flex: 1 }}><Button label="BEST ROLE FIT" kind="quiet" onPress={() => autoPick('BEST_ROLE_FIT')} /></View>
          </Row>
          <Card style={{ borderColor: C.violet, padding: 10 }}>
            <Row>
              <View style={{ flex: 1 }}><T style={{ fontWeight: '800' }}>{style?.name} · {shapeName}</T><Muted>{style?.description}</Muted></View>
              <Button label="NEW STYLE" onPress={() => setCreating(true)} />
            </Row>
          </Card>
          <ShapeWarnings warnings={warnings} />
          <Button label="SEE BOTH SHAPES" kind="quiet" onPress={() => setShapeOpen(true)} />
          {shapeOpen ? <TeamShape inPossession={editor.inPossession} outOfPossession={editor.outOfPossession} warnings={warnings} nameOf={shortName} onClose={() => setShapeOpen(false)} /> : null}
        </>
      ) : section === 'CAPTAIN' ? (
        <CaptainPanel players={roster} starters={activePlayerIds} value={editor.captainPriority} onChange={(captainPriority) => setEditor((old) => ({ ...old, captainPriority }))} />
      ) : (
        <>
          <Muted>Target opponent player positions with specific instructions. Each active assignment adds to tactical complexity.</Muted>
          {data.oppositionOptions.targetPositions.map((position) => (
            <Card key={position}>
              <T style={{ fontWeight: '700' }}>{position} THREATS</T>
              <Row style={{ flexWrap: 'wrap' }}>
                {data.oppositionOptions.instructions.map((instructionId) => {
                  const active = editor.oppositionInstructions.some((item) => (
                    item.targetPosition === position && item.instructionId === instructionId
                  ));
                  return (
                    <Pressable key={instructionId} accessibilityRole="checkbox"
                      accessibilityState={{ checked: active }}
                      onPress={() => toggleOppositionInstruction(position, instructionId)}
                      style={[s.formationChip, active && s.selectedChip]}>
                      <T style={s.chipText}>{title(instructionId)}</T>
                    </Pressable>
                  );
                })}
              </Row>
            </Card>
          ))}
          <Muted>{editor.oppositionInstructions.length}/{data.oppositionOptions.maximum} opposition instructions active</Muted>
        </>
      )}
      <Card>
        <T style={{ fontWeight: '700' }}>TACTICAL COMPLEXITY</T>
        <T style={{ color: overloaded ? C.redSoft : C.lime }}>
          {tacticalComplexityScore}/{data.complexity.capacity} instructions
        </T>
        {overloaded ? <Muted style={{ color: C.redSoft }}>The squad may struggle with this instruction load.</Muted> : null}
        <Muted>The four pillars update after saving.</Muted>
        <T style={{ fontWeight: '700', marginTop: 4 }}>FOUR PILLARS</T>
        {Object.entries(data.pillars).map(([key, value]) => (
          <View key={key} style={{ gap: 4 }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Muted>{title(key)}</Muted><T>{value}/100</T>
            </Row>
            <View style={s.meterTrack}><View style={[s.meterFill, { width: `${Math.max(0, Math.min(100, value))}%` }]} /></View>
          </View>
        ))}
        <Muted>Player buy-in · manager reputation {data.managerReputation.rating}/100 · dressing-room support {data.dressingRoomSupport}/100 · philosophy alignment {data.philosophyAlignment}/100</Muted>
        <Muted>First-Team Coach · Tier {data.staffContributions.firstTeamCoach.tier} · {data.staffContributions.firstTeamCoach.rating}/100 understanding contribution</Muted>
        <Muted>Performance Analyst / Scout · Tier {data.staffContributions.performanceAnalystScout.tier} · {data.nextMatchInfo.rating}/100 · preparation ×{data.nextMatchInfo.preparationModifier.toFixed(3)}</Muted>
      </Card>
      <Understanding value={data.understanding} saved={!changed && editor.primary} onDrilled={tactics.reload} />
      <Card>
        <T style={{ fontWeight: '600' }}>Squad depth</T>
        {data.depthWarnings.length
          ? data.depthWarnings.map((warning) => (
            <Muted key={warning.position} style={{ color: C.redSoft }}>
              {warning.position}: {warning.available} available · recommended {warning.target}
            </Muted>
          ))
          : <Muted style={{ color: C.lime }}>No depth gaps against the recommended squad targets.</Muted>}
      </Card>
      {board ? (
        <BoardPage section={board} onSection={setBoard} orders={tacticalComplexityScore} capacity={data.complexity.capacity}
          changed={changed} saving={saving} canSave={validLineups} onSave={save} onClose={() => setBoard(null)}>
          {board === 'DEFENCE' ? (
            <DefencePanel value={editor.outOfPossession.instructions} backs={backLine(formation(editor.outOfPossession.formationId))}
              onChange={(key, value) => updateInstruction('outOfPossession', key, value)} />
          ) : board === 'ATTACK' ? (
            <AttackPanel value={editor.inPossession.instructions} onChange={(key, value) => updateInstruction('inPossession', key, value)} />
          ) : <SetPiecePanel plan={editor.setPiecePlan} players={roster} onChange={(setPiecePlan) => setEditor((old) => ({ ...old, setPiecePlan }))} />}
          {message && message !== 'TACTICS_SAVED' ? <T style={{ color: C.redSoft, textAlign: 'center' }}>{errorText(message)}</T> : null}
        </BoardPage>
      ) : null}
      {creating ? (
        <CreateTactic styles={data.styles} squad={roster} styleId={editor.styleId} shapeId={editor.inPossession.formationId}
          onConfirm={createTactic} onClose={() => setCreating(false)} />
      ) : null}
      {sheet === 'replace' && selected ? (
        <ReplaceSheet name={playerById.get(selected.playerId)?.name ?? 'Empty place'} player={playerById.get(selected.playerId)} slotId={selectedSlot}
          heading="REPLACE WITH · BEST FIRST" squad={roster.filter((p) => p.available && !activePlayerIds.has(p.id))}
          onPick={(p) => { assignPlayer(p); setSheet(null); }}
          onMarket={(position) => { setSheet(null); if (changed) notify('Save your tactic first, then look for a new player.'); else go('recruitment', { position }); }}
          onClose={() => setSheet(null)} />
      ) : null}
      {sheet === 'fill' && targetPosition ? (
        <ReplaceSheet name={`Fill ${selectedSlot}`} slotId={selectedSlot}
          heading="MOVE A STARTER HERE · BEST FIRST" squad={roster.filter((p) => activePlayerIds.has(p.id))}
          onPick={(p) => { moveTo(phaseEditor.slots.find((slot) => slot.playerId === p.id).slotId, selectedSlot); setSheet(null); }}
          onClose={() => setSheet(null)} />
      ) : null}
      {drawerPlayerId && playerById.has(drawerPlayerId) ? (
        <PlayerSheet player={playerById.get(drawerPlayerId)} height="80%"
          places={Object.fromEntries([['IP', 'inPossession'], ['OOP', 'outOfPossession']].map(([id, name]) => [id, placeOf(editor[name].slots.find((x) => x.playerId === drawerPlayerId)?.slotId)?.position ?? playerById.get(drawerPlayerId).position]))}
          roles={{ IP: editor.playerTactics[drawerPlayerId].ipRoleId, OOP: editor.playerTactics[drawerPlayerId].oopRoleId }} jobs={editor.playerTactics[drawerPlayerId].instructions}
          line={`${String(playerById.get(drawerPlayerId).preferredFoot ?? 'RIGHT').toLowerCase()} foot`}
          locked={(item, roleId) => piLockReason(item, data.roles.find((x) => x.id === roleId), { inPossession: editor.inPossession.instructions, outOfPossession: editor.outOfPossession.instructions })}
          onRole={(code, roleId) => updatePlayerRole(drawerPlayerId, code === 'IP' ? 'inPossession' : 'outOfPossession', roleId)}
          onJob={(id) => togglePlayerInstruction(drawerPlayerId, id)}
          onReplace={() => { setDrawerPlayerId(null); setSheet('replace'); }} onClose={() => setDrawerPlayerId(null)} />
      ) : null}
      {message ? <T style={{ color: message === 'TACTICS_SAVED' ? C.lime : C.redSoft }}>
        {message === 'TACTICS_SAVED' ? 'Tactics saved.' : errorText(message)}
      </T> : null}
      <Button label={saving ? 'SAVING…' : `SAVE SLOT ${activeSlotIndex}`} onPress={save}
        disabled={!validLineups || saving} reason={!samePlayers ? 'Use the same eleven players in both phases.' : !validLineups ? 'Assign eleven available players and a goalkeeper in each phase.' : null} />
    </>
  );
}

function Staff({ staff }) {
  return staff.map((s) => (
    <Card key={s.role}>
      <Row style={{ justifyContent: 'space-between' }}><T style={{ fontWeight: '600' }}>{title(s.role)}</T><T>Tier {s.tier}</T></Row>
      <Muted>{s.name} · salary {num(s.salary_cr)} CR</Muted>
    </Card>
  ));
}

export default function Squad() {
  const { route } = useApp();
  const [tab, setTab] = useState(route.tab === 'tactics' ? 'tactics' : 'list');
  const squad = useLoad('/squad');
  return (
    <Screen>
      <Tabs value={tab} onChange={setTab} items={[['list', `LIST${squad.data ? ` · ${squad.data.players.length}/${squad.data.capacity}` : ''}`], ['tactics', 'TACTICS'], ['staff', 'STAFF']]} />
      {!squad.data ? <Waiting {...squad} />
        : tab === 'list' ? <List players={squad.data.players} onSaved={squad.reload} />
          : tab === 'tactics' ? <Tactics squadPlayers={squad.data.players} /> : <Staff staff={squad.data.staff} />}
    </Screen>
  );
}

const s = StyleSheet.create({
  drawerScrim: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.72)' },
  playerDrawer: {
    maxHeight: '94%', gap: 8, padding: 16, backgroundColor: C.charcoal,
    borderTopLeftRadius: 18, borderTopRightRadius: 18, borderWidth: 1, borderColor: C.violet,
  },
  formationChip: { minHeight: 40, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, borderColor: C.border, justifyContent: 'center' },
  selectedChip: { borderColor: C.lime, backgroundColor: C.violet },
  chipText: { fontSize: 12, fontWeight: '600' },
  editorPitch: { aspectRatio: 0.6, borderWidth: 1, borderColor: C.violet, borderRadius: 12, backgroundColor: '#10251B', overflow: 'hidden' },
  pitchLine: { position: 'absolute', left: 0, right: 0, height: 1, backgroundColor: '#2C5140' },
  pitchCircle: { position: 'absolute', left: '50%', top: '47%', width: 84, height: 84, marginLeft: -42, marginTop: -42, borderRadius: 42, borderWidth: 1, borderColor: '#2C5140' },
  penaltyArea: { position: 'absolute', left: '26%', right: '26%', bottom: -1, height: '15%', borderWidth: 1, borderColor: '#2C5140' },
  place: { position: 'absolute', width: 66, height: 72, marginLeft: -33, marginTop: -25, alignItems: 'center' },
  emptyCell: { width: 40, height: 30, marginTop: 4, alignItems: 'center', justifyContent: 'center', borderRadius: 7, borderWidth: 1, borderColor: '#2C5140', backgroundColor: 'rgba(0,0,0,0.22)' },
  targetCell: { borderColor: C.white, borderWidth: 2, backgroundColor: C.violet },
  playerCell: { width: 48, height: 38, borderRadius: 9, borderWidth: 2, backgroundColor: C.charcoal, alignItems: 'center', justifyContent: 'center' },
  playerCellSlot: { fontSize: 9, fontWeight: '700', color: C.muted },
  playerCellOvr: { fontSize: 14, fontWeight: '800' },
  playerCellName: { maxWidth: 62, fontSize: 10, fontWeight: '600', textAlign: 'center' },
  playerCellRole: { width: 66, fontSize: 8, lineHeight: 9, textAlign: 'center', color: C.violetSoft, fontWeight: '700' },
  partnershipLine: { position: 'absolute', height: 2, marginTop: -1 },
  rosterRow: { minHeight: 42, flexDirection: 'row', alignItems: 'center', gap: 6, borderBottomWidth: 1, borderBottomColor: C.border },
  meterTrack: { height: 7, borderRadius: 4, overflow: 'hidden', backgroundColor: C.border },
  meterFill: { height: '100%', borderRadius: 4, backgroundColor: C.lime },
  squadPlayerCard: { minHeight: 68, flexDirection: 'row', alignItems: 'center', padding: 9, gap: 8 },
  playerName: { color: C.white, fontSize: 14, fontWeight: '700' },
  statusBadge: { borderRadius: 999, borderWidth: 1, borderColor: C.border, backgroundColor: C.black, paddingHorizontal: 7, paddingVertical: 4 },
  statusFirst: { borderColor: C.lime },
  statusText: { fontSize: 9, fontWeight: '700' },
  playerVitals: { minWidth: 55, gap: 2 },
  profileScrim: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.76)' },
  profileModal: { maxHeight: '92%', backgroundColor: C.charcoal, borderTopLeftRadius: 18, borderTopRightRadius: 18, borderWidth: 1, borderColor: C.violet, padding: 12, gap: 8 },
  profileClose: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: C.black, borderWidth: 1, borderColor: C.border },
  profileCloseText: { color: C.lime, fontSize: 24, lineHeight: 26 },
  profileTitle: { flex: 1, textAlign: 'center', color: C.white, fontSize: 17, fontWeight: '700' },
  taskModal: { maxHeight: '96%', padding: 12, gap: 8, backgroundColor: C.charcoal, borderTopLeftRadius: 18, borderTopRightRadius: 18, borderWidth: 1, borderColor: C.violet },
  taskDurations: { gap: 6 },
  taskDuration: { flex: 1, minHeight: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 9, borderWidth: 1, borderColor: C.border, backgroundColor: C.black },
  taskDurationOn: { borderColor: C.lime, backgroundColor: C.charcoal },
  taskLabel: { color: C.muted, fontSize: 10, fontWeight: '700' },
  selectedPlayers: { maxHeight: 38 },
  selectedPlayerList: { gap: 6, alignItems: 'center' },
  selectedPlayer: { minHeight: 32, maxWidth: 160, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8, borderRadius: 999, backgroundColor: C.black, borderWidth: 1, borderColor: C.violet },
  removeSelected: { color: C.redSoft, fontSize: 18, fontWeight: '700' },
  taskRoster: { maxHeight: 170, borderRadius: 10, borderWidth: 1, borderColor: C.border, paddingHorizontal: 8 },
  taskPlayerRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: C.border, paddingHorizontal: 5 },
  taskPlayerSelected: { backgroundColor: 'rgba(127,58,237,0.18)' },
  impactCard: { padding: 9, gap: 6, borderColor: C.violet },
  impactGrid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 6 },
  impactItem: { width: '50%', gap: 2 },
});
