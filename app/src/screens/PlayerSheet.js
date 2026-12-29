import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { availableRoles, playerInstructions, role, roleSuitability } from '../../../shared/tactics';
import { FIT_COLOR, fitTag } from '../lineupHelp';
import { ratingColor } from '../matchReport';
import { C } from '../theme';
import { Button, Muted, Row, T, Tabs } from '../ui';
import Face from './Face';
import InstructionCards from './InstructionCards';

const GOLD = '#FACC15';
export const Stars = ({ value, size = 13 }) => <T accessibilityLabel={`${value} of 5 stars`} numberOfLines={1} style={{ color: GOLD, fontSize: size }}>{'★'.repeat(Math.floor(value))}{value % 1 ? '½' : ''}{'☆'.repeat(5 - Math.ceil(value))}</T>;

// Every role for one place, best for this player first
function Roles({ player, phase, position, value, onPick }) {
  const list = availableRoles(phase, position).map((item) => ({ item, fit: roleSuitability(player, position, item.id) })).sort((a, b) => b.fit.rating - a.fit.rating);
  return list.map(({ item, fit }, i) => {
    const on = item.id === value;
    return (
      <Pressable key={item.id} accessibilityRole="radio" accessibilityState={{ checked: on }} disabled={!onPick} onPress={() => onPick(phase, item.id)} style={[s.role, on && s.on]}>
        <Row><T style={{ flex: 1, fontWeight: '800', fontSize: 15 }}>{on ? '✓ ' : ''}{item.name}</T>{i === 0 ? <T style={s.best}>BEST FIT</T> : null}<Stars value={fit.stars} /></Row>
        <T style={{ fontSize: 12, color: C.lime }}>▲ {item.good}</T><T style={{ fontSize: 12, color: GOLD }}>▼ {item.bad}</T>
      </Pressable>
    );
  });
}

// Tap a player: his role, his own jobs, and who could replace him. The same sheet serves the tactics page and the live match.
// `player` needs id, name, position, ovr and attributes. `places` and `roles` are { IP, OOP }.
export default function PlayerSheet({ player, places, roles, jobs, locked = () => null, rating = null, line, extra = [], onRole, onJob, onReplace, replaceReason, onClose, height = '86%', first }) {
  const [tab, setTab] = useState(first ?? extra[0]?.[0] ?? 'ROLE');
  const [phase, setPhase] = useState('IP');
  const fit = fitTag(player.position, places.IP);
  const keeper = player.position === 'GK';
  const tabs = [...extra.map(([id]) => [id, id]), ['ROLE', 'ROLE'], ...(keeper ? [] : [['JOBS', 'OWN JOBS']])];
  return (
    <Modal transparent visible animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable accessibilityLabel="Close" onPress={onClose} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.35)' }} />
        <View style={[s.sheet, { maxHeight: height }]}>
          <Row>
            <Face id={player.id} size={46} />
            <View style={{ flex: 1, gap: 2 }}>
              <T style={{ fontWeight: '800', fontSize: 16 }} numberOfLines={1}>{player.name}</T>
              <Row style={{ gap: 5 }}><T style={{ fontSize: 12, fontWeight: '800', color: FIT_COLOR[fit.tag] }}>{places.IP}</T><Muted style={{ flex: 1 }}>{role(roles.IP).name}{line ? ` · ${line}` : ''}</Muted></Row>
            </View>
            {rating !== null ? <View style={{ alignItems: 'center' }}><T style={{ fontWeight: '900', fontSize: 22, color: ratingColor(rating) }}>{rating.toFixed(1)}</T><Muted style={{ fontSize: 9 }}>MATCH</Muted></View> : null}
            <View style={{ alignItems: 'center' }}><T style={{ fontWeight: '900', fontSize: 22 }}>{player.ovr}</T><Muted style={{ fontSize: 9 }}>OVR</Muted></View>
          </Row>
          <Tabs small value={tab} onChange={setTab} items={tabs} />
          <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ gap: 8, paddingBottom: 4 }}>
            {tab === 'ROLE' ? (
              <>
                <Tabs small value={phase} onChange={setPhase} items={[['IP', 'WITH THE BALL'], ['OOP', 'WITHOUT THE BALL']]} />
                <Roles player={player} phase={phase} position={places[phase]} value={roles[phase]} onPick={onRole} />
              </>
            ) : tab === 'JOBS' ? (
              <InstructionCards items={playerInstructions.map((item) => ({ ...item, active: jobs.includes(item.id), locked: locked(item, roles[item.phase]) }))} onToggle={onJob} />
            ) : extra.find(([id]) => id === tab)[1]}
          </ScrollView>
          <Row>
            <View style={{ flex: 1 }}><Button label="CLOSE" kind="quiet" onPress={onClose} /></View>
            {onReplace ? <View style={{ flex: 1 }}><Button label="REPLACE HIM" disabled={!!replaceReason} reason={replaceReason} onPress={onReplace} /></View> : null}
          </Row>
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  sheet: { backgroundColor: C.charcoal, borderTopLeftRadius: 18, borderTopRightRadius: 18, borderWidth: 1, borderColor: C.violet, padding: 14, gap: 10 },
  role: { borderRadius: 12, borderWidth: 2, borderColor: C.border, backgroundColor: C.black, padding: 10, gap: 3 },
  on: { borderColor: C.lime, backgroundColor: '#1E2A0B' },
  best: { fontSize: 9, fontWeight: '800', color: C.black, backgroundColor: C.lime, borderRadius: 4, paddingHorizontal: 5, paddingVertical: 1, overflow: 'hidden' },
});
