import { useState } from 'react';
import { Alert, Modal, Pressable, ScrollView, View } from 'react-native';
import { useLoad, useNow, useApp } from '../context';
import { countdown, errorText, num } from '../format';
import { C } from '../theme';
import { Button, Card, Muted, Row, Screen, T, Tabs, Title, Waiting } from '../ui';

const LINES = { GK: ['GK'], DEF: ['CB', 'FB'], MID: ['DM', 'CM', 'AM'], ATT: ['W', 'ST'] };
const title = (s) => s.toLowerCase().replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
const status = (p) => (p.injuredUntilUtc ? 'Injured' : p.suspendedMatches > 0 ? 'Suspended' : null);
const cell = { width: 46, textAlign: 'right' };

// Attributes as integer and grade, never bars
function PlayerSheet({ player, onClose, onTask }) {
  const { api, notify } = useApp();
  const [saving, setSaving] = useState(false);
  const now = useNow();
  const start = async (task) => {
    setSaving(true);
    try {
      await api(`/players/${player.id}/tasks`, {
        method: 'POST',
        body: { task, ...(task === 'TRAIN' && { attribute: Object.keys(player.attributes)[0] }) },
      });
      notify(`${task === 'TRAIN' ? 'Training' : 'Rest'} started.`);
      await onTask();
      onClose();
    } catch (error) {
      notify(errorText(error.code));
    } finally {
      setSaving(false);
    }
  };
  const release = async () => {
    try {
      await api(`/players/${player.id}`, { method: 'DELETE' });
      notify(`${player.name} released.`);
      await onTask();
      onClose();
    } catch (error) {
      notify(errorText(error.code));
    }
  };
  const confirmRelease = () => Alert.alert('Release player?', `${player.name} will leave the club.`,
    [{ text: 'Cancel', style: 'cancel' }, { text: 'Release player', style: 'destructive', onPress: () => { void release(); } }]);
  return (
    <Modal transparent visible={!!player} animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.7)' }}>
        {player ? (
          <View style={{ maxHeight: '80%', backgroundColor: C.charcoal, borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 16, gap: 8 }}>
            <Title>{player.name}</Title>
            <Muted>{player.position} · OVR {player.ovr} ({player.grade}) · Morale {Math.round(player.morale)}{status(player) ? ` · ${status(player)}` : ''}</Muted>
            <Muted>{player.activeTask
              ? `${player.activeTask === 'TRAIN' ? 'Training' : 'Resting'} · ${countdown(Date.parse(player.taskFinishesAt) - now.getTime())} remaining`
              : `Energy ${player.energy}/100`}</Muted>
            <ScrollView>
              {Object.entries(player.attributes).map(([k, v]) => (
                <Row key={k} style={{ paddingVertical: 6 }}>
                  <T style={{ flex: 1 }}>{title(k)}</T><T style={cell}>{v}</T><T style={[cell, { color: C.lime }]}>{player.attributeGrades[k]}</T>
                </Row>
              ))}
            </ScrollView>
            <Row>
              <Button label="TRAIN" disabled={saving || !!player.activeTask} onPress={() => start('TRAIN')} />
              <Button label="REST" kind="quiet" disabled={saving || !!player.activeTask} onPress={() => start('REST')} />
            </Row>
            <Button label="RELEASE PLAYER" kind="quiet" disabled={saving} onPress={confirmRelease} />
            <Button label="CLOSE" kind="quiet" onPress={onClose} />
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

function List({ players, reload }) {
  const [line, setLine] = useState('ALL');
  const [open, setOpen] = useState(null);
  const now = useNow();
  const shown = line === 'ALL' ? players : players.filter((p) => LINES[line].includes(p.position));
  return (
    <>
      <Tabs small value={line} onChange={setLine} items={['ALL', 'GK', 'DEF', 'MID', 'ATT'].map((x) => [x, x])} />
      <Row style={{ paddingHorizontal: 10 }}>
        <View style={{ flex: 1 }} /><Muted style={{ width: 56, textAlign: 'right' }}>MORALE</Muted><Muted style={cell}>GRADE</Muted><Muted style={cell}>OVR</Muted>
      </Row>
      {shown.map((p) => (
        <Pressable key={p.id} accessibilityRole="button" onPress={() => setOpen(p)}>
          <Card style={{ flexDirection: 'row', alignItems: 'center', padding: 10, opacity: p.available ? 1 : 0.6 }}>
            <Muted style={{ width: 26, fontWeight: '600' }}>{p.position}</Muted>
            <View style={{ flex: 1 }}>
              <T numberOfLines={1}>{p.name}</T>
              {status(p) ? <Muted style={{ color: C.redSoft }}>{status(p)}</Muted> : null}
              {p.activeTask ? <Muted>{p.activeTask === 'TRAIN' ? 'Training' : 'Resting'} · {countdown(Date.parse(p.taskFinishesAt) - now.getTime())}</Muted> : null}
            </View>
            <T style={{ width: 56, textAlign: 'right' }}>{Math.round(p.morale)}</T>
            <T style={[cell, { fontWeight: '600' }]}>{p.grade}</T>
            <T style={[cell, { color: C.lime, fontWeight: '700' }]}>{p.ovr}</T>
          </Card>
        </Pressable>
      ))}
      <PlayerSheet player={open} onClose={() => setOpen(null)} onTask={reload} />
    </>
  );
}

// Read-only: the server picks the team
function Tactics() {
  const lineup = useLoad('/lineup');
  if (!lineup.data) return <Waiting {...lineup} />;
  const { formation, starters, bench, problem, pitch } = lineup.data;
  if (problem) return <Card><T>Not enough fit players to name a team.</T></Card>;
  return (
    <>
      <Row style={{ justifyContent: 'space-between' }}><T style={{ fontWeight: '600' }}>{formation} · Best XI</T><Muted>Picked automatically</Muted></Row>
      <View style={{ aspectRatio: 0.82, borderWidth: 1, borderColor: C.violet, borderRadius: 12, backgroundColor: C.charcoal }}>
        <View style={{ position: 'absolute', left: 0, right: 0, top: '50%', height: 1, backgroundColor: C.border }} />
        {starters.map((p) => (
          // own goal at the bottom: x is distance up the pitch, y is across it
          <View key={p.id} style={{ position: 'absolute', width: 72, marginLeft: -36, marginTop: -22, alignItems: 'center',
            left: `${10 + (p.y / pitch.width) * 80}%`, top: `${90 - (p.x / pitch.length) * 100}%` }}>
            <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: C.violet, alignItems: 'center', justifyContent: 'center' }}>
              <T style={{ fontSize: 12, fontWeight: '700' }}>{p.ovr}</T>
            </View>
            <T style={{ fontSize: 10 }} numberOfLines={1}>{p.name.split(' ').pop()}</T>
          </View>
        ))}
      </View>
      <Muted>BENCH ({bench.length})</Muted>
      <T style={{ fontSize: 12, lineHeight: 20 }}>{bench.map((p) => `${p.position} ${p.name} ${p.ovr}`).join(' · ')}</T>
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
  const [tab, setTab] = useState('list');
  const squad = useLoad('/squad');
  return (
    <Screen>
      <Row style={{ justifyContent: 'space-between' }}>
        <Title>{tab === 'tactics' ? 'Tactics' : 'Squad'}</Title>
        {squad.data && tab === 'list' ? <Muted>{squad.data.squadLimit.used}/{squad.data.squadLimit.max} players</Muted> : null}
      </Row>
      <Tabs value={tab} onChange={setTab} items={[['list', 'LIST'], ['tactics', 'TACTICS'], ['staff', 'STAFF']]} />
      {!squad.data ? <Waiting {...squad} />
        : tab === 'list' ? <List players={squad.data.players} reload={squad.reload} />
          : tab === 'tactics' ? <Tactics /> : <Staff staff={squad.data.staff} />}
    </Screen>
  );
}
