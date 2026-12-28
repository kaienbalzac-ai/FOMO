import { useEffect, useMemo, useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useApp, useLoad } from '../context';
import { errorText, num } from '../format';
import { FIT_COLOR, dropPlayer, fitTag, rankReplacements } from '../lineupHelp';
import { C } from '../theme';
import { Button, Card, Muted, Row, Screen, T, Tabs, Title, Waiting } from '../ui';
import { autoPickDualLineup } from '../../../shared/tactics';
import { taskImpact } from '../../../shared/playerTasks';
import PlayerProfile, { flag, positionName } from './PlayerProfile';

const LINES = { GK: ['GK'], DEF: ['CB', 'FB'], MID: ['DM', 'CM', 'AM'], ATT: ['W', 'ST'] };
const title = (s) => s.replace(/([a-z0-9])([A-Z])/g, '$1 $2')
  .replace(/_/g, ' ')
  .toLowerCase()
  .replace(/\b[a-z]/g, (c) => c.toUpperCase())
  .replace(/\bGk\b/g, 'GK')
  .replace(/\bBuy In\b/g, 'Buy-in');
const status = (p) => (p.injuredUntilUtc ? 'Injured' : p.suspendedMatches > 0 ? 'Suspended' : null);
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
            <View style={s.squadPlayerAvatar}><T style={s.avatarText}>{p.name.split(' ').map((part) => part[0]).slice(0, 2).join('')}</T></View>
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <T numberOfLines={1} style={s.playerName}>{p.name}</T>
              <Muted>{p.age} · {flag(p.countryCode)} · {positionName(p.position)}</Muted>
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
      {openPlayerId ? <PlayerProfile playerId={openPlayerId} onClose={() => setOpenPlayerId(null)} onRelease={release} /> : null}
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
  inPossession: {
    formationId: data.inPossession.formationId,
    instructions: data.instructions.inPossession,
    slots: data.inPossession.starters.map((p) => ({ slotId: p.slot, playerId: p.id, x: Number(p.x), y: Number(p.y) })),
  },
  outOfPossession: {
    formationId: data.outOfPossession.formationId,
    instructions: data.instructions.outOfPossession,
    slots: data.outOfPossession.starters.map((p) => ({ slotId: p.slot, playerId: p.id, x: Number(p.x), y: Number(p.y) })),
  },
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

function fitFor(playerPosition, slotPosition, familiarity) {
  if (playerPosition === slotPosition) return { level: 'NATURAL', penalty: familiarity.penaltyPercent.NATURAL };
  if (familiarity.secondary[slotPosition]?.includes(playerPosition)) {
    return { level: 'SECONDARY', penalty: familiarity.penaltyPercent.SECONDARY };
  }
  return { level: 'OUT_OF_POSITION', penalty: familiarity.penaltyPercent.OUT_OF_POSITION };
}

function roleFitFor(player, position, role, familiarity) {
  if (!player || !role) return { stars: 0, rating: 0 };
  const familiarityPenalty = fitFor(player.position, position, familiarity).penalty;
  const average = role.attributes.reduce((sum, attribute) => (
    sum + Number(player.attributes?.[attribute] ?? player.ovr)
  ), 0) / role.attributes.length;
  const rating = Math.round(average * (1 - familiarityPenalty / 100));
  return { stars: Math.round(rating / 10) / 2, rating };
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
  return {
    ...editor,
    playerTactics: {
      ...editor.playerTactics,
      [playerId]: {
        ...record,
        instructions: active
          ? record.instructions.filter((id) => id !== instructionId)
          : [...record.instructions, instructionId],
      },
    },
  };
}

function PlayerTacticalDrawer({
  player, data, editor, error, onClose, onRoleChange, onInstructionToggle, onAssign, onSave, saving, message,
}) {
  const phasePosition = (phaseName) => {
    const phaseEditor = editor?.[phaseName];
    const assignment = phaseEditor?.slots.find((slot) => slot.playerId === player?.id);
    const formationId = phaseEditor?.formationId;
    const shape = data?.formations.find((item) => item.id === formationId);
    return shape?.slots.find(([slotId]) => slotId === assignment?.slotId)?.[1] ?? player?.position;
  };
  const ipPosition = phasePosition('inPossession');
  const oopPosition = phasePosition('outOfPossession');
  const record = editor?.playerTactics[player?.id] ?? {};
  const teamInstructions = {
    inPossession: editor?.inPossession.instructions,
    outOfPossession: editor?.outOfPossession.instructions,
  };
  const roleControls = (phaseName, phaseLabel, position, roleId) => {
    const phaseCode = phaseName === 'inPossession' ? 'IP' : 'OOP';
    const selectedRole = data?.roles.find((item) => item.id === roleId);
    const options = data?.roles.filter((item) => item.phase === phaseCode && item.positions.includes(position)) ?? [];
    const fit = roleFitFor(player, position, selectedRole, data?.familiarity);
    return (
      <Card>
        <T style={{ fontWeight: '700' }}>{phaseLabel} ROLE</T>
        <Muted>Selected suitability: {fit.stars}/5 stars · {fit.rating}/100 · {position}</Muted>
        <Row style={{ flexWrap: 'wrap' }}>
          {options.map((option) => {
            const optionFit = roleFitFor(player, position, option, data.familiarity);
            return (
              <Pressable key={option.id} accessibilityRole="button"
                accessibilityState={{ selected: option.id === roleId }}
                disabled={!editor || !onRoleChange}
                onPress={() => onRoleChange(player.id, phaseName, option.id)}
                style={[s.formationChip, option.id === roleId && s.selectedChip, !editor && { opacity: 0.5 }]}>
                <T style={s.chipText}>{option.name} · {optionFit.stars}/5</T>
              </Pressable>
            );
          })}
        </Row>
      </Card>
    );
  };
  if (!player) return null;
  return (
    <Modal transparent visible animationType="slide" onRequestClose={onClose}>
      <View style={s.drawerScrim}>
        <View style={s.playerDrawer}>
          <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ gap: 8 }}>
            <Title>{player.name}</Title>
            <Muted>
              NATURAL {player.position} · {player.preferredFoot ?? 'RIGHT'} FOOT · OVR {player.ovr} ({player.grade})
              {player.morale !== undefined ? ` · Morale ${Math.round(player.morale)}` : ''}
              {status(player) ? ` · ${status(player)}` : ''}
            </Muted>
            <T style={{ color: player.tacticalFit?.rating >= 65 ? C.lime : C.violetSoft, fontWeight: '700' }}>
              TACTICAL FIT · {player.tacticalFit?.stars?.toFixed(1) ?? '0.0'} / 5 stars
            </T>
            {player.tacticalFit?.reasons?.length ? (
              <Muted>{player.tacticalFit.reasons.map((reason) => reason.label ?? title(reason.attribute)).join(' · ')}</Muted>
            ) : null}
            {player.traitDetails?.length ? (
              <Card>
                <T style={{ fontWeight: '700' }}>PLAYER TRAITS</T>
                {player.traitDetails.map((trait) => (
                  <View key={trait.id} style={{ gap: 2 }}>
                    <T>{trait.name}</T><Muted>{trait.description}</Muted>
                  </View>
                ))}
              </Card>
            ) : <Muted>No preferred-move traits.</Muted>}
            {data ? (
              <>
                {roleControls('inPossession', 'IN POSSESSION', ipPosition, record.ipRoleId)}
                {roleControls('outOfPossession', 'OUT OF POSSESSION', oopPosition, record.oopRoleId)}
                <Card>
                  <T style={{ fontWeight: '700' }}>INDIVIDUAL INSTRUCTIONS</T>
                  {data.playerInstructions.map((item) => {
                    const roleId = item.phase === 'IP' ? record.ipRoleId : record.oopRoleId;
                    const selectedRole = data.roles.find((option) => option.id === roleId);
                    const locked = piLockReason(item, selectedRole, teamInstructions);
                    const active = record.instructions?.includes(item.id) ?? false;
                    return (
                      <Pressable key={item.id} accessibilityRole="checkbox"
                        accessibilityState={{ checked: active, disabled: !!locked || !editor }}
                        disabled={!editor || !!locked}
                        onPress={() => onInstructionToggle(player.id, item.id)}
                        style={[s.piRow, (!!locked || !editor) && s.piLocked]}>
                        <View style={{ flex: 1 }}>
                          <T>{item.name}</T>
                          <Muted>{item.phase === 'IP' ? 'IN POSSESSION' : 'OUT OF POSSESSION'}</Muted>
                        </View>
                        <Muted style={{ color: locked ? C.muted : active ? C.lime : C.muted }}>
                          {locked === 'ENFORCED_BY_ROLE' ? 'ROLE ENFORCED'
                            : locked === 'CONFLICTS_WITH_TEAM_INSTRUCTION' ? 'TEAM INSTRUCTION CONFLICT'
                              : active ? 'ON' : 'OFF'}
                        </Muted>
                      </Pressable>
                    );
                  })}
                </Card>
              </>
            ) : <Muted>{error ? `Tactical controls unavailable: ${error}` : 'Loading tactic roles and instructions…'}</Muted>}
            <Card>
              <T style={{ fontWeight: '700' }}>CORE ATTRIBUTES</T>
              {Object.entries(player.attributes ?? {}).map(([key, value]) => (
                <Row key={key} style={{ paddingVertical: 4 }}>
                  <T style={{ flex: 1 }}>{title(key)}</T>
                  <T style={cell}>{value}</T>
                  <T style={[cell, { color: C.lime }]}>{player.attributeGrades?.[key] ?? ''}</T>
                </Row>
              ))}
            </Card>
          </ScrollView>
          {message ? <T style={{ color: message === 'TACTICS_SAVED' ? C.lime : C.redSoft }}>
            {message === 'TACTICS_SAVED' ? 'Player tactics saved.' : errorText(message)}
          </T> : null}
          <Row style={{ flexWrap: 'wrap' }}>
            {onAssign ? <Button label="ASSIGN TO SELECTED SLOT" onPress={onAssign} /> : null}
            {onSave ? <Button label={saving ? 'SAVING…' : 'SAVE PLAYER TACTICS'} onPress={onSave} disabled={saving || !editor} /> : null}
            <Button label="CLOSE" kind="quiet" onPress={onClose} />
          </Row>
        </View>
      </View>
    </Modal>
  );
}

// Tap a player on the pitch: who could play here instead, best first
function ReplaceSheet({ player, position, squad, onPick, onRoles, onClose }) {
  const ranked = rankReplacements(squad, position);
  const now = player ? fitTag(player.position, position) : null;
  return (
    <Modal transparent visible animationType="slide" onRequestClose={onClose}>
      <View style={s.drawerScrim}>
        <View style={[s.playerDrawer, { maxHeight: '80%' }]}>
          <T style={{ fontSize: 17, fontWeight: '700' }}>{player?.name ?? 'Empty place'}</T>
          {now ? <Row><Muted>Playing {position} · OVR {player.ovr}</Muted><T style={{ fontSize: 12, fontWeight: '700', color: FIT_COLOR[now.tag] }}>{now.tag}</T></Row> : null}
          {player ? <Button label="ROLES & INSTRUCTIONS" kind="quiet" onPress={onRoles} /> : null}
          <Muted style={{ fontWeight: '700' }}>REPLACE WITH · BEST FIRST</Muted>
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
          <Button label="CLOSE" kind="quiet" onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}

function localStyleFit(style, slots, players) {
  const outfield = slots.map((slot) => players.get(slot.playerId)).filter((p) => p && p.position !== 'GK');
  if (!style || !outfield.length) return { rating: 0, reasons: [] };
  const values = style.attributes.map((attribute) => ({
    attribute,
    average: outfield.reduce((sum, player) => sum + Number(player.attributes?.[attribute] ?? player.ovr), 0) / outfield.length,
    weight: style.weights[attribute] ?? 1,
  }));
  const weight = values.reduce((sum, item) => sum + item.weight, 0);
  const rating = Math.round(values.reduce((sum, item) => sum + item.average * item.weight, 0) / weight);
  const reasons = [...values].sort((a, b) => b.average - a.average).slice(0, 2)
    .map((item) => ({ ...item, kind: item.average >= 65 ? 'STRENGTH' : 'SOLID' }));
  values.filter((item) => item.average < 55).sort((a, b) => a.average - b.average).slice(0, 2)
    .forEach((item) => reasons.push({ ...item, kind: 'GAP' }));
  return { rating, reasons };
}

function Tactics({ squadPlayers }) {
  const [slotIndex, setSlotIndex] = useState(null);
  const tactics = useLoad(slotIndex === null ? '/tactics' : `/tactics?slot=${slotIndex}`);
  const { api } = useApp();
  const [section, setSection] = useState('FORMATION');
  const [phase, setPhase] = useState('inPossession');
  const [editor, setEditor] = useState(null);
  const [selectedSlot, setSelectedSlot] = useState(null);
  const [drawerPlayerId, setDrawerPlayerId] = useState(null);
  const [replacing, setReplacing] = useState(false);
  const [pitchSize, setPitchSize] = useState({ width: 0, height: 0 });
  const pitchRef = useRef(null);
  const pitchWindow = useRef({ x: 0, y: 0 });
  const drag = useRef(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null);
  useEffect(() => {
    if (tactics.data) {
      if (slotIndex === null) setSlotIndex(tactics.data.slotIndex);
      setEditor(editorFrom(tactics.data));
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
  const preset = data?.formations.find((f) => f.id === phaseEditor?.formationId);
  const style = data?.styles.find((s) => s.id === editor?.styleId);
  const phases = ['inPossession', 'outOfPossession'];
  const phaseValid = (phaseName) => {
    const current = editor?.[phaseName];
    const shape = data?.formations.find((item) => item.id === current?.formationId);
    if (!current || !shape || current.slots.length !== 11
      || new Set(current.slots.map((item) => item.slotId)).size !== 11
      || new Set(current.slots.map((item) => item.playerId)).size !== 11
      || current.slots.some((item) => !playerById.get(item.playerId)?.available)) return false;
    const goalkeeperSlot = shape.slots.find((item) => item[1] === 'GK')?.[0];
    return playerById.get(current.slots.find((item) => item.slotId === goalkeeperSlot)?.playerId)?.position === 'GK';
  };
  const samePlayers = !!editor && editor.inPossession.slots.length === 11 && editor.outOfPossession.slots.length === 11
    && editor.inPossession.slots.every((slot) => editor.outOfPossession.slots.some((other) => other.playerId === slot.playerId));
  const validLineups = phases.every(phaseValid) && samePlayers;
  const actualStyleFit = localStyleFit(style, editor?.inPossession.slots ?? [], playerById);

  function alignPlayerTactics(playerTactics, inPossessionSlots, outOfPossessionSlots, formationIpId, formationOopId) {
    const positionFor = (phaseName, playerId) => {
      const slots = phaseName === 'inPossession' ? inPossessionSlots : outOfPossessionSlots;
      const formationId = phaseName === 'inPossession' ? formationIpId : formationOopId;
      const assignment = slots.find((slot) => slot.playerId === playerId);
      const shape = data.formations.find((item) => item.id === formationId);
      return shape?.slots.find(([slotId]) => slotId === assignment?.slotId)?.[1];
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
        return instruction && !piLockReason(instruction, selectedRole, {
          inPossession: editor.inPossession.instructions,
          outOfPossession: editor.outOfPossession.instructions,
        });
      });
      return [playerId, { ipRoleId, oopRoleId, instructions: validInstructions }];
    }));
  }

  function chooseFormation(id) {
    const nextPreset = data.formations.find((item) => item.id === id);
    const otherPhase = phase === 'inPossession' ? 'outOfPossession' : 'inPossession';
    const otherSlots = editor[otherPhase].slots;
    const selectedIds = new Set(otherSlots.map((slot) => slot.playerId));
    const pool = roster.filter((player) => selectedIds.has(player.id));
    const currentPreset = data.formations.find((item) => item.id === editor[phase].formationId);
    const oldAssignments = editor[phase].slots.map((slot) => ({
      position: currentPreset.slots.find(([slotId]) => slotId === slot.slotId)?.[1],
      playerId: slot.playerId,
    }));
    const take = (predicate) => {
      const index = pool.findIndex(predicate);
      return index < 0 ? null : pool.splice(index, 1)[0];
    };
    pool.sort((a, b) => b.ovr - a.ovr || a.name.localeCompare(b.name));
    const slots = nextPreset.slots.map(([slotId, position, x, y]) => {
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
      playerTactics: alignPlayerTactics(
        old.playerTactics, ipSlots, oopSlots,
        phase === 'inPossession' ? id : old.inPossession.formationId,
        phase === 'outOfPossession' ? id : old.outOfPossession.formationId,
      ),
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
        old.inPossession.formationId,
        old.outOfPossession.formationId,
      ),
    }));
    setMessage(null);
  }

  function assignPlayer(player) {
    if (!selectedSlot || !player.available) return;
    const slot = preset.slots.find(([id]) => id === selectedSlot);
    if (!slot || (player.position === 'GK') !== (slot[1] === 'GK')) return;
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
          playerTactics: alignPlayerTactics(playerTactics, ipSlots, oopSlots,
            old.inPossession.formationId, old.outOfPossession.formationId),
        };
      }
      const ipSlots = phase === 'inPossession' ? slots : old.inPossession.slots;
      const oopSlots = phase === 'outOfPossession' ? slots : old.outOfPossession.slots;
      return {
        ...old,
        [phase]: { ...old[phase], slots },
        playerTactics: alignPlayerTactics(old.playerTactics, ipSlots, oopSlots,
          old.inPossession.formationId, old.outOfPossession.formationId),
      };
    });
    setMessage(null);
  }

  function updateSlotPosition(slotId, x, y) {
    setEditor((old) => ({
      ...old,
      [phase]: {
        ...old[phase],
        slots: old[phase].slots.map((slot) => slot.slotId === slotId ? { ...slot, x, y } : slot),
      },
    }));
  }

  const slotPositionOf = (slot) => preset.slots.find(([id]) => id === slot.slotId)?.[1];

  // Snaps to the grid, or swaps the two players if someone is already in that cell
  function dropOnGrid(slotId, origin, at = null) {
    setEditor((old) => {
      const before = at ? old[phase].slots.map((slot) => (slot.slotId === slotId ? { ...slot, ...at } : slot)) : old[phase].slots;
      const slots = dropPlayer(before, slotId, origin, (slot) => slotPositionOf(slot) === 'GK');
      const ipSlots = phase === 'inPossession' ? slots : old.inPossession.slots;
      const oopSlots = phase === 'outOfPossession' ? slots : old.outOfPossession.slots;
      return {
        ...old,
        [phase]: { ...old[phase], slots },
        playerTactics: alignPlayerTactics(old.playerTactics, ipSlots, oopSlots, old.inPossession.formationId, old.outOfPossession.formationId),
      };
    });
    setMessage(null);
  }

  function moveSelected(event) {
    if (!selectedSlot || !pitchSize.width || !pitchSize.height) return;
    const { locationX, locationY } = event.nativeEvent;
    const { x, y } = phaseEditor.slots.find((slot) => slot.slotId === selectedSlot);
    dropOnGrid(selectedSlot, { x, y }, {
      x: Math.max(0, Math.min(data.pitch.length, (1 - locationY / pitchSize.height) * data.pitch.length)),
      y: Math.max(0, Math.min(data.pitch.width, (locationX / pitchSize.width) * data.pitch.width)),
    });
  }

  function moveDraggedPlayer(slotId, event) {
    if (!pitchSize.width || !pitchSize.height) return;
    const { pageX, pageY } = event.nativeEvent;
    const { x: pitchX, y: pitchY } = pitchWindow.current;
    updateSlotPosition(
      slotId,
      Math.max(0, Math.min(data.pitch.length, (1 - (pageY - pitchY) / pitchSize.height) * data.pitch.length)),
      Math.max(0, Math.min(data.pitch.width, ((pageX - pitchX) / pitchSize.width) * data.pitch.width)),
    );
  }

  function startPlayerDrag(slotId, event) {
    setSelectedSlot(slotId);
    // Scrolling moves the pitch without a new layout event, so measure it at the start of every drag
    pitchRef.current?.measureInWindow((x, y) => { pitchWindow.current = { x, y }; });
    const { x, y } = phaseEditor.slots.find((slot) => slot.slotId === slotId);
    drag.current = {
      slotId,
      origin: { x, y },
      pageX: event.nativeEvent.pageX,
      pageY: event.nativeEvent.pageY,
      moved: false,
    };
  }

  function continuePlayerDrag(event) {
    if (!drag.current) return;
    if (!Number.isFinite(event.nativeEvent.pageX) || !Number.isFinite(event.nativeEvent.pageY)) return;
    if (!drag.current.moved
      && Math.hypot(event.nativeEvent.pageX - drag.current.pageX, event.nativeEvent.pageY - drag.current.pageY) > 5) {
      drag.current.moved = true;
    }
    if (drag.current.moved) moveDraggedPlayer(drag.current.slotId, event);
  }

  function finishPlayerDrag() {
    const ended = drag.current;
    drag.current = null;
    if (ended?.moved) dropOnGrid(ended.slotId, ended.origin);
    else if (ended) setReplacing(true);
  }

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

  function updateSetPieceOrder(key, index, offset) {
    setEditor((old) => {
      const roles = [...old.setPiecePlan[key]];
      const target = index + offset;
      if (target < 0 || target >= roles.length) return old;
      [roles[index], roles[target]] = [roles[target], roles[index]];
      return { ...old, setPiecePlan: { ...old.setPiecePlan, [key]: roles } };
    });
  }

  function chooseSetPieceTaker(key, archetype) {
    setEditor((old) => ({
      ...old,
      setPiecePlan: { ...old.setPiecePlan, [key]: archetype },
    }));
  }

  function toggleCaptain(playerId) {
    setEditor((old) => {
      const active = old.captainPriority.includes(playerId);
      if (!active && old.captainPriority.length >= 4) return old;
      return {
        ...old,
        captainPriority: active
          ? old.captainPriority.filter((id) => id !== playerId)
          : [...old.captainPriority, playerId],
      };
    });
  }

  function moveCaptain(index, offset) {
    setEditor((old) => {
      const priority = [...old.captainPriority];
      const target = index + offset;
      if (target < 0 || target >= priority.length) return old;
      [priority[index], priority[target]] = [priority[target], priority[index]];
      return { ...old, captainPriority: priority };
    });
  }

  async function save() {
    if (!validLineups || saving) return;
    setSaving(true);
    setMessage(null);
    try {
      const saved = await api('/tactics', { method: 'PUT', body: tacticsRequestBody(editor, roster) });
      setEditor(editorFrom(saved));
      setSelectedSlot(saved.inPossession.starters[0]?.slot ?? null);
      setMessage('TACTICS_SAVED');
    } catch (error) {
      setMessage(error.code ?? 'NETWORK');
    } finally {
      setSaving(false);
    }
  }

  if (!data || !editor || editor.slotIndex !== activeSlotIndex || !preset) return <Waiting {...tactics} />;
  const selected = phaseEditor.slots.find((slot) => slot.slotId === selectedSlot);
  const targetPosition = preset.slots.find(([id]) => id === selectedSlot)?.[1];
  const fitColor = actualStyleFit.rating >= 65 ? C.lime : actualStyleFit.rating < 55 ? C.redSoft : C.violetSoft;
  const instructions = phaseEditor.instructions;
  const activePlayerIds = new Set(editor.inPossession.slots.map((item) => item.playerId));
  const savedPICount = (data.playerTactics ?? []).reduce((sum, player) => sum + player.instructions.length, 0);
  const editedPICount = [...activePlayerIds].reduce((sum, playerId) => (
    sum + (editor.playerTactics[playerId]?.instructions.length ?? 0)
  ), 0);
  const savedOICount = (data.oppositionInstructions ?? []).length;
  const tacticalComplexityScore = data.complexity.score - savedPICount + editedPICount
    - savedOICount + editor.oppositionInstructions.length;
  const overloaded = tacticalComplexityScore > data.complexity.capacity;
  const phaseOptions = phase === 'inPossession'
    ? ['passingStyle', 'passingFocus', 'finalThird', 'gkDistribution']
    : ['defensiveLine', 'lineEngagement', 'tackling', 'offsideTrap', 'timeWasting'];
  const optionLabel = (value) => title(value);
  const renderChoice = (key) => {
    const isMulti = key === 'finalThird';
    const isBoolean = key === 'offsideTrap' || key === 'timeWasting';
    const choices = isBoolean ? [true, false] : isMulti ? data.instructionOptions[key] : data.instructionOptions[key];
    return (
      <View key={key} style={{ gap: 6 }}>
        <T style={{ fontWeight: '600' }}>{title(key)}</T>
        <Row style={{ flexWrap: 'wrap' }}>
          {choices.map((choice) => {
            const active = isMulti ? instructions[key].includes(choice) : instructions[key] === choice;
            return (
              <Pressable key={String(choice)} accessibilityRole="button" accessibilityState={{ selected: active }}
                onPress={() => updateInstruction(phase, key, choice)}
                style={[s.formationChip, active && s.selectedChip]}>
                <T style={s.chipText}>{isBoolean ? (choice ? 'ON' : 'OFF') : optionLabel(choice)}</T>
              </Pressable>
            );
          })}
        </Row>
      </View>
    );
  };
  return (
    <>
      <Row style={{ justifyContent: 'space-between' }}>
        <Tabs small value={String(slotIndex)} onChange={(value) => {
          setSlotIndex(Number(value));
          setMessage(null);
        }} items={[1, 2, 3].map((value) => [String(value), `SLOT ${value}`])} />
        <Button label={editor.primary ? 'PRIMARY' : 'MAKE PRIMARY'} kind="quiet"
          onPress={() => setEditor((old) => ({ ...old, primary: true }))} />
      </Row>
      <Muted>{data.saved ? 'Saved tactic slot' : 'Unsaved slot · starts from your automatic XI'}</Muted>
      <Tabs small value={section} onChange={setSection}
        items={[
          ['FORMATION', 'FORM'],
          ['STYLE', 'STYLE'],
          ['INSTRUCTIONS', 'INSTR.'],
          ['OPPOSITION', 'OPP.'],
          ['SET PIECES', 'SET PIECES'],
        ]} />
      {section === 'FORMATION' ? (
        <>
          <Tabs small value={phase} onChange={(value) => {
            setPhase(value);
            setSelectedSlot(editor[value].slots[0]?.slotId ?? null);
          }} items={phases.map((value) => [value, value === 'inPossession' ? 'IN POSSESSION' : 'OUT OF POSSESSION'])} />
          <T style={{ fontWeight: '600' }}>{preset.name}</T>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <Row>
              {data.formations.map((item) => (
                <Pressable key={item.id} accessibilityRole="button" accessibilityState={{ selected: item.id === phaseEditor.formationId }}
                  onPress={() => chooseFormation(item.id)} style={[s.formationChip, item.id === phaseEditor.formationId && s.selectedChip]}>
                  <T style={s.chipText}>{item.name}</T>
                </Pressable>
              ))}
            </Row>
          </ScrollView>
          <Row style={{ flexWrap: 'wrap' }}>
            <Button label="QUICK PICK" kind="quiet" onPress={() => autoPick('BEST_AVAILABLE')} />
            <Button label="QUICK PICK · ROLE FIT" kind="quiet" onPress={() => autoPick('BEST_ROLE_FIT')} />
          </Row>
          <Muted>Drag a player to any free cell, or onto a team-mate to swap them. Tap a player to replace them.</Muted>
          <View ref={pitchRef} onLayout={(event) => {
            setPitchSize(event.nativeEvent.layout);
            pitchRef.current?.measureInWindow((x, y) => { pitchWindow.current = { x, y }; });
          }} style={s.editorPitch}>
            <Pressable accessibilityRole="button" accessibilityLabel="Move selected player to this pitch position"
              style={s.pitchTouch} onPress={moveSelected} />
            <View pointerEvents="none" style={StyleSheet.absoluteFill}>
              {[1, 2, 3, 4].map((col) => <View key={`c${col}`} style={[s.gridLine, { left: `${col * 20}%`, top: 0, bottom: 0, width: 1 }]} />)}
              {[12, 25, 37, 49, 61, 73].map((x) => <View key={`r${x}`} style={[s.gridLine, { top: `${100 - (x / data.pitch.length) * 100}%`, left: 0, right: 0, height: 1 }]} />)}
            </View>
            <View pointerEvents="none" style={[s.pitchLine, { top: '50%' }]} />
            <View pointerEvents="none" style={[s.pitchCircle]} />
            <View pointerEvents="none" style={StyleSheet.absoluteFill}>
              {data.partnerships.map((partnership) => {
                const a = phaseEditor.slots.find((slot) => slot.playerId === partnership.playerAId);
                const b = phaseEditor.slots.find((slot) => slot.playerId === partnership.playerBId);
                if (!a || !b || !pitchSize.width || !pitchSize.height) return null;
                if (Math.hypot(a.x - b.x, a.y - b.y) > 24) return null;
                const ax = a.y / data.pitch.width * pitchSize.width;
                const ay = (1 - a.x / data.pitch.length) * pitchSize.height;
                const bx = b.y / data.pitch.width * pitchSize.width;
                const by = (1 - b.x / data.pitch.length) * pitchSize.height;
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
              const slotPosition = preset.slots.find(([id]) => id === slot.slotId)?.[1];
              const isSelected = slot.slotId === selectedSlot;
              return (
                <Pressable key={slot.slotId} accessibilityRole="button"
                  accessibilityLabel={`${slot.slotId}, ${player?.name ?? 'empty slot'}`}
                  accessibilityState={{ selected: isSelected }}
                  onStartShouldSetResponder={() => true}
                  onMoveShouldSetResponder={() => true}
                  onResponderGrant={(event) => startPlayerDrag(slot.slotId, event)}
                  onResponderMove={continuePlayerDrag}
                  onResponderRelease={finishPlayerDrag}
                  onResponderTerminate={() => {
                    if (drag.current?.moved) updateSlotPosition(drag.current.slotId, drag.current.origin.x, drag.current.origin.y);
                    drag.current = null;
                  }}
                  onResponderTerminationRequest={() => false}
                  onAccessibilityTap={() => {
                    setSelectedSlot(slot.slotId);
                    setReplacing(true);
                  }}
                  style={[s.playerToken, isSelected && s.playerTokenSelected,
                    { left: `${(slot.y / data.pitch.width) * 100}%`, top: `${Math.min(93, 100 - (slot.x / data.pitch.length) * 100)}%` }]}>
                  <T style={[s.playerTokenOvr, player && { borderWidth: 2, borderColor: FIT_COLOR[fitTag(player.position, slotPosition).tag] }]}>{player?.ovr ?? '-'}</T>
                  <T numberOfLines={1} style={s.playerTokenName}>{player?.name.split(' ').at(-1) ?? slot.slotId}</T>
                  <Muted style={s.playerTokenPosition}>{slotPosition}</Muted>
                </Pressable>
              );
            })}
          </View>
          <Muted>Ring: green natural · yellow accomplished · red unfamiliar. Lines show partnerships.</Muted>
        </>
      ) : section === 'STYLE' ? (
        <>
          <Muted>Choose the identity that best fits your available players. Style effects apply in the match simulation.</Muted>
          {data.styles.map((item) => (
            <Pressable key={item.id} accessibilityRole="button" accessibilityState={{ selected: item.id === editor.styleId }}
              onPress={() => { setEditor((old) => ({ ...old, styleId: item.id })); setMessage(null); }}>
              <Card style={[item.id === editor.styleId && s.styleCardSelected]}>
                <Row style={{ justifyContent: 'space-between' }}>
                  <T style={{ fontWeight: '700' }}>{item.name}</T>
                  <Muted style={{ color: item.approach === 'PROACTIVE' ? C.lime : C.violetSoft }}>{item.approach}</Muted>
                </Row>
                {item.id === editor.styleId ? (
                  <>
                    <T style={{ color: fitColor, fontWeight: '700' }}>SQUAD FIT · {actualStyleFit.rating}/100</T>
                    <Row style={{ flexWrap: 'wrap' }}>
                      {actualStyleFit.reasons.map((reason, index) => (
                        <Muted key={`${reason.attribute}-${index}`} style={{
                          color: reason.kind === 'GAP' ? C.redSoft : reason.kind === 'STRENGTH' ? C.lime : C.muted,
                        }}>
                          {reason.kind === 'GAP' ? 'Needs' : reason.kind === 'STRENGTH' ? 'Strong' : 'Fit'} {title(reason.attribute)} {reason.average}
                        </Muted>
                      ))}
                    </Row>
                  </>
                ) : <Muted>Fit attributes: {item.attributes.map(title).join(' · ')}</Muted>}
              </Card>
            </Pressable>
          ))}
        </>
      ) : section === 'INSTRUCTIONS' ? (
        <>
          <Tabs small value={phase} onChange={setPhase}
            items={phases.map((value) => [value, value === 'inPossession' ? 'IN POSSESSION' : 'OUT OF POSSESSION'])} />
          <Card>{phaseOptions.map(renderChoice)}</Card>
        </>
      ) : section === 'OPPOSITION' ? (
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
      ) : (
        <>
          <Muted>Set-piece assignments select the best available player for each archetype at restart, so substitutions never leave a role empty.</Muted>
          {[
            ['attackingCorner', 'ATTACKING CORNER ROLE PRIORITY'],
            ['defendingCorner', 'DEFENDING CORNER ROLE PRIORITY'],
          ].map(([key, label]) => (
            <Card key={key}>
              <T style={{ fontWeight: '700' }}>{label}</T>
              {editor.setPiecePlan[key].map((archetype, index) => (
                <Row key={archetype} style={s.rolePriorityRow}>
                  <T style={{ flex: 1 }}>{index + 1}. {title(archetype)}</T>
                  <Pressable accessibilityRole="button" accessibilityLabel={`Move ${archetype} up`}
                    disabled={index === 0} onPress={() => updateSetPieceOrder(key, index, -1)}>
                    <T style={s.priorityButton}>↑</T>
                  </Pressable>
                  <Pressable accessibilityRole="button" accessibilityLabel={`Move ${archetype} down`}
                    disabled={index === editor.setPiecePlan[key].length - 1}
                    onPress={() => updateSetPieceOrder(key, index, 1)}>
                    <T style={s.priorityButton}>↓</T>
                  </Pressable>
                </Row>
              ))}
            </Card>
          ))}
          {[
            ['cornerTaker', 'CORNER TAKER'],
            ['freeKickTaker', 'FREE-KICK TAKER'],
            ['penaltyTaker', 'PENALTY TAKER'],
          ].map(([key, label]) => (
            <Card key={key}>
              <T style={{ fontWeight: '700' }}>{label} ARCHETYPE</T>
              <Row style={{ flexWrap: 'wrap' }}>
                {data.setPieceArchetypes.map((archetype) => (
                  <Pressable key={archetype} accessibilityRole="button"
                    accessibilityState={{ selected: editor.setPiecePlan[key] === archetype }}
                    onPress={() => chooseSetPieceTaker(key, archetype)}
                    style={[s.formationChip, editor.setPiecePlan[key] === archetype && s.selectedChip]}>
                    <T style={s.chipText}>{title(archetype)}</T>
                  </Pressable>
                ))}
              </Row>
            </Card>
          ))}
          <Card>
            <Row style={{ justifyContent: 'space-between' }}>
              <T style={{ fontWeight: '700' }}>CAPTAIN PRIORITY</T>
              <Button label="AUTO PICK" kind="quiet" onPress={() => setEditor((old) => ({ ...old, captainPriority: [] }))} />
            </Row>
            <Muted>Select up to four players in order. Auto Pick fills any unavailable or unassigned priority.</Muted>
            {roster.map((player) => {
              const priority = editor.captainPriority.indexOf(player.id);
              return (
                <Row key={player.id} style={s.rolePriorityRow}>
                  <Pressable accessibilityRole="checkbox"
                    accessibilityState={{ checked: priority >= 0, disabled: priority < 0 && editor.captainPriority.length >= 4 }}
                    onPress={() => toggleCaptain(player.id)}
                    style={[s.rosterRow, { flex: 1 }, priority >= 0 && s.selectedChip]}>
                    <T style={{ width: 28, color: priority >= 0 ? C.lime : C.muted }}>
                      {priority >= 0 ? priority + 1 : '–'}
                    </T>
                    <T numberOfLines={1} style={{ flex: 1 }}>{player.name}</T>
                    <Muted>{player.position} · {player.ovr}</Muted>
                  </Pressable>
                  {priority >= 0 ? (
                    <>
                      <Pressable accessibilityRole="button" accessibilityLabel={`Move ${player.name} up`}
                        disabled={priority === 0} onPress={() => moveCaptain(priority, -1)}>
                        <T style={s.priorityButton}>↑</T>
                      </Pressable>
                      <Pressable accessibilityRole="button" accessibilityLabel={`Move ${player.name} down`}
                        disabled={priority === editor.captainPriority.length - 1} onPress={() => moveCaptain(priority, 1)}>
                        <T style={s.priorityButton}>↓</T>
                      </Pressable>
                    </>
                  ) : null}
                </Row>
              );
            })}
          </Card>
        </>
      )}
      <Card>
        <T style={{ fontWeight: '700' }}>TACTICAL COMPLEXITY</T>
        <T style={{ color: overloaded ? C.redSoft : C.lime }}>
          {tacticalComplexityScore}/{data.complexity.capacity} instructions
        </T>
        {overloaded ? <Muted style={{ color: C.redSoft }}>The squad may struggle with this instruction load.</Muted> : null}
        <Muted>Assessment updates after saving.</Muted>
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
      {replacing && selected ? (
        <ReplaceSheet player={playerById.get(selected.playerId)} position={targetPosition}
          squad={roster.filter((p) => p.available && !activePlayerIds.has(p.id))}
          onPick={(p) => { assignPlayer(p); setReplacing(false); }}
          onRoles={() => { setReplacing(false); setDrawerPlayerId(selected.playerId); }}
          onClose={() => setReplacing(false)} />
      ) : null}
      <PlayerTacticalDrawer
        player={playerById.get(drawerPlayerId)}
        data={data}
        editor={editor}
        onClose={() => setDrawerPlayerId(null)}
        onRoleChange={updatePlayerRole}
        onInstructionToggle={togglePlayerInstruction}
        onAssign={drawerPlayerId && selectedSlot && playerById.get(drawerPlayerId)?.available
          && ((playerById.get(drawerPlayerId)?.position === 'GK') === (targetPosition === 'GK'))
          ? () => {
            assignPlayer(playerById.get(drawerPlayerId));
            setDrawerPlayerId(null);
          } : null}
        onSave={validLineups ? save : null}
        saving={saving}
        message={message}
      />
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
      <Row style={{ justifyContent: 'space-between' }}>
        <Title>{tab === 'tactics' ? 'Tactics' : 'Squad'}</Title>
        {squad.data && tab === 'list' ? <Muted>{squad.data.players.length}/{squad.data.capacity} players</Muted> : null}
      </Row>
      <Tabs value={tab} onChange={setTab} items={[['list', 'LIST'], ['tactics', 'TACTICS'], ['staff', 'STAFF']]} />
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
  editorPitch: { aspectRatio: 0.82, borderWidth: 1, borderColor: C.violet, borderRadius: 12, backgroundColor: C.charcoal, overflow: 'hidden' },
  gridLine: { position: 'absolute', backgroundColor: C.border, opacity: 0.9 },
  pitchTouch: { ...StyleSheet.absoluteFillObject },
  pitchLine: { position: 'absolute', left: 0, right: 0, height: 1, backgroundColor: C.border },
  pitchCircle: { position: 'absolute', left: '50%', top: '50%', width: 54, height: 54, marginLeft: -27, marginTop: -27, borderRadius: 27, borderWidth: 1, borderColor: C.border },
  playerToken: { position: 'absolute', width: 70, marginLeft: -35, marginTop: -23, alignItems: 'center', borderRadius: 10, paddingVertical: 2 },
  playerTokenSelected: { borderWidth: 1, borderColor: C.lime, backgroundColor: 'rgba(127,58,237,0.75)' },
  playerTokenOvr: { width: 28, height: 28, borderRadius: 14, overflow: 'hidden', backgroundColor: C.violet, textAlign: 'center', textAlignVertical: 'center', fontSize: 11, fontWeight: '700' },
  playerTokenName: { maxWidth: 68, fontSize: 9, textAlign: 'center' },
  playerTokenPosition: { fontSize: 8 },
  partnershipLine: { position: 'absolute', height: 2, marginTop: -1 },
  rosterRow: { minHeight: 42, flexDirection: 'row', alignItems: 'center', gap: 6, borderBottomWidth: 1, borderBottomColor: C.border },
  styleCardSelected: { borderColor: C.lime, borderWidth: 2 },
  meterTrack: { height: 7, borderRadius: 4, overflow: 'hidden', backgroundColor: C.border },
  meterFill: { height: '100%', borderRadius: 4, backgroundColor: C.lime },
  piRow: { minHeight: 42, flexDirection: 'row', alignItems: 'center', gap: 8, borderBottomWidth: 1, borderBottomColor: C.border },
  piLocked: { opacity: 0.55 },
  rolePriorityRow: { minHeight: 42, alignItems: 'center', gap: 8, borderBottomWidth: 1, borderBottomColor: C.border },
  priorityButton: { minWidth: 34, minHeight: 34, paddingTop: 4, borderRadius: 8, overflow: 'hidden', backgroundColor: C.violet, color: C.lime, textAlign: 'center', fontSize: 18 },
  squadPlayerCard: { minHeight: 68, flexDirection: 'row', alignItems: 'center', padding: 9, gap: 8 },
  squadPlayerAvatar: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: C.black, borderWidth: 1, borderColor: C.violet },
  avatarText: { color: C.lime, fontSize: 12, fontWeight: '700' },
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
