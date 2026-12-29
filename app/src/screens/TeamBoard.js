import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { definitions } from '../../../shared/tactics';
import { MAX_SUBS, teamSheet, waitingPlan } from '../liveState';
import { splitName } from '../story';
import { C } from '../theme';
import { Button, Muted, Row, T } from '../ui';

const HEIGHT = 330;

// Choose a shape, swap two players, or bring one on from the bench. Before kick-off a change of player is free.
export function BoardBody({ state, send }) {
  const [picked, setPicked] = useState(null);
  const { bench, subs } = teamSheet(state, state.side), early = !!state.lobby;
  const people = new Map(state.lineups[state.side].map((p) => [p.id, p]));
  const numbers = new Map((state.dataHub?.players ?? []).map((p) => [p.playerId, p]));
  const waiting = waitingPlan(state, 'FORMATION'), shape = state.shape;
  // In the lobby the match has not sent any events yet, so who is on comes from the shape
  const playing = new Set(shape.places.map((p) => p.id));
  const reserves = early ? [...people.values()].filter((p) => !playing.has(p.id)) : bench;
  const tap = (id) => {
    if (!picked || picked === id) return setPicked(picked === id ? null : id);
    send({ type: 'SWAP', out: picked, in: id });
    return setPicked(null);
  };
  const bring = (id) => { send({ type: 'SUB', out: picked, in: id }); setPicked(null); };
  const chosen = picked ? people.get(picked) : null;
  const canCome = (p) => !!chosen && (early || subs < MAX_SUBS) && (p.position === 'GK') === (chosen.position === 'GK');
  return (
    <>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }}>
        <Row style={{ gap: 6 }}>
          {definitions.formations.map((f) => {
            const on = f.id === shape.formation, next = f.id === waiting;
            return <Pressable key={f.id} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => send({ type: 'FORMATION', value: f.id })} style={[s.chip, on && s.on, next && s.next]}><T style={{ fontSize: 12, fontWeight: '700' }}>{f.name}</T></Pressable>;
          })}
        </Row>
      </ScrollView>
      {waiting ? <Muted style={{ color: '#FACC15' }}>The new shape starts when the ball is next out of play.</Muted> : null}
      <View style={s.pitch}>
        <View style={{ position: 'absolute', left: 0, right: 0, top: '42%', height: 1, backgroundColor: '#2C5140' }} />
        {shape.places.map((p) => {
          const who = people.get(p.id), d = numbers.get(p.id), away = who.position !== p.position;
          return (
            <Pressable key={p.id} accessibilityRole="button" accessibilityLabel={`${who.name}, ${p.position}`} onPress={() => tap(p.id)}
              style={[s.player, { left: `${10 + p.y / 68 * 80}%`, bottom: `${1 + p.x / 90 * 88}%` }]}>
              <View style={[s.shirt, away && { backgroundColor: '#FACC15' }, picked === p.id && { borderColor: C.white, transform: [{ scale: 1.2 }] }]}><T style={{ color: C.black, fontWeight: '900', fontSize: 12 }}>{who.number ?? ''}</T></View>
              <T style={{ fontSize: 9, fontWeight: '700' }} numberOfLines={1}>{splitName(who.name)[1]}</T>
              <T style={{ fontSize: 8, color: C.muted }}>{p.position}{typeof d?.energy === 'number' ? ` ⚡${d.energy}` : ''}</T>
            </Pressable>
          );
        })}
      </View>
      <Muted>{chosen ? `${chosen.name}: tap a team-mate to swap places, or a substitute to bring him on.` : 'Tap a player first. Yellow means he is not in his own position.'}</Muted>
      <Row style={{ flexWrap: 'wrap', gap: 6 }}>
        {reserves.map((p) => (
          <Pressable key={p.id} accessibilityRole="button" disabled={!canCome(p)} onPress={() => bring(p.id)} style={[s.bench, canCome(p) && { borderColor: C.lime }, chosen && !canCome(p) && { opacity: 0.4 }]}>
            <T style={{ fontSize: 11, fontWeight: '700' }}>{p.position} {p.number ?? ''}</T><T style={{ fontSize: 11 }} numberOfLines={1}>{splitName(p.name)[1]}</T>
          </Pressable>
        ))}
      </Row>
    </>
  );
}

// The same during the match, over the pitch
export default function TeamBoard({ state, send, onClose }) {
  const { subs } = teamSheet(state, state.side);
  return (
    <Modal transparent visible animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.6)' }}>
        <View style={s.sheet}>
          <Row style={{ justifyContent: 'space-between' }}><T style={{ fontWeight: '700', fontSize: 16 }}>Your team</T><Muted>{MAX_SUBS - subs} changes left</Muted></Row>
          <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ gap: 8 }}><BoardBody state={state} send={send} /></ScrollView>
          <Button label="DONE" onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  sheet: { maxHeight: '92%', backgroundColor: C.charcoal, borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 14, gap: 8 },
  chip: { minHeight: 40, paddingHorizontal: 12, borderRadius: 10, borderWidth: 2, borderColor: C.border, justifyContent: 'center' },
  on: { backgroundColor: C.violet, borderColor: C.lime },
  next: { borderColor: '#FACC15', borderStyle: 'dashed' },
  pitch: { height: HEIGHT, borderRadius: 10, borderWidth: 1, borderColor: '#2C5140', backgroundColor: '#10251B', overflow: 'hidden' },
  player: { position: 'absolute', width: 58, marginLeft: -29, alignItems: 'center' },
  shirt: { width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: C.black, backgroundColor: C.lime, alignItems: 'center', justifyContent: 'center' },
  bench: { minHeight: 44, flexBasis: '30%', flexGrow: 1, borderRadius: 8, borderWidth: 1, borderColor: C.border, paddingHorizontal: 8, paddingVertical: 5, justifyContent: 'center' },
});
