import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { definitions } from '../../../shared/tactics';
import { MAX_SUBS, teamSheet, waitingPlan } from '../liveState';
import { ratingColor } from '../matchReport';
import { splitName } from '../story';
import { C } from '../theme';
import { Button, Muted, Row, T } from '../ui';
import Draggable from './Draggable';

const HEIGHT = 360;

// Choose a shape, swap two players, or bring one on from the bench. Before kick-off a change of player is free.
export function BoardBody({ state, send, onPlayer }) {
  const [size, setSize] = useState({ width: 1, height: 1 });
  const [drag, setDrag] = useState(null);
  const [picked, setPicked] = useState(null);
  const { bench, subs } = teamSheet(state, state.side), early = !!state.lobby && !state.frame;
  const people = new Map(state.lineups[state.side].map((p) => [p.id, p]));
  const numbers = new Map((state.dataHub?.players ?? []).map((p) => [p.playerId, p]));
  const waiting = waitingPlan(state, 'FORMATION'), shape = state.shape;
  // In the lobby the match has not sent any events yet, so who is on comes from the shape
  const playing = new Set(shape.places.map((p) => p.id));
  const reserves = early ? [...people.values()].filter((p) => !playing.has(p.id)) : bench;
  const spot = (p) => ({ left: 10 + p.y / 68 * 80, bottom: 1 + p.x / 90 * 88 });
  // The team-mate under the finger, if there is one
  const under = (p, dx, dy) => {
    const from = spot(p), x = from.left / 100 * size.width + dx, y = from.bottom / 100 * size.height - dy;
    const near = shape.places.filter((q) => q.id !== p.id).map((q) => ({ q, d: Math.hypot(spot(q).left / 100 * size.width - x, spot(q).bottom / 100 * size.height - y) })).sort((a, b) => a.d - b.d)[0];
    return near.d < 34 ? near.q.id : null;
  };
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
      <View style={[s.pitch, !early && { height: 290 }]} onLayout={(e) => setSize(e.nativeEvent.layout)}>
        <View style={{ position: 'absolute', left: 0, right: 0, top: '42%', height: 1, backgroundColor: '#2C5140' }} />
        {shape.places.map((p) => {
          const who = people.get(p.id), d = numbers.get(p.id), away = who.position !== p.position, at = spot(p), held = drag?.id === p.id, rated = typeof d?.rating === 'number' && !early;
          return (
            <Draggable key={p.id} label={`${who.name}, ${p.position}`} fixed={p.position === 'GK'} onTap={() => tap(p.id)}
              onMove={(dx, dy) => setDrag({ id: p.id, dx, dy, over: under(p, dx, dy) })} onCancel={() => setDrag(null)}
              onDrop={(dx, dy) => { const to = under(p, dx, dy); setDrag(null); if (to && people.get(to).position !== 'GK') send({ type: 'SWAP', out: p.id, in: to }); }}
              style={[s.player, { left: `${at.left}%`, bottom: `${at.bottom}%` }, held && { zIndex: 5, transform: [{ translateX: drag.dx }, { translateY: drag.dy }] }]}>
              <View style={[s.shirt, away && { borderColor: '#FACC15' }, (picked === p.id || drag?.over === p.id) && { borderColor: C.white, transform: [{ scale: 1.2 }] }]}>
                <T style={{ color: rated ? ratingColor(d.rating) : C.lime, fontWeight: '900', fontSize: 13 }}>{rated ? d.rating.toFixed(1) : who.number ?? ''}</T>
              </View>
              <T style={{ fontSize: 9, fontWeight: '700' }} numberOfLines={1}>{splitName(who.name)[1]}</T>
              <T style={{ fontSize: 8, color: typeof d?.energy === 'number' && d.energy < 40 ? C.redSoft : C.muted }}>{p.position}{typeof d?.energy === 'number' ? ` ⚡${d.energy}` : ''}</T>
            </Draggable>
          );
        })}
      </View>
      <Muted>{chosen ? `${chosen.name}: tap a substitute to bring him on, or a team-mate to swap.` : `Drag a player onto a team-mate to swap them, or tap him first. ${early ? '' : 'The number is his rating today. '}Yellow ring: not his own position.`}</Muted>
      {chosen && onPlayer ? <Button label={`ROLE AND JOBS · ${splitName(chosen.name)[1].toUpperCase()}`} kind="quiet" onPress={() => onPlayer(chosen.id)} /> : null}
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

const s = StyleSheet.create({
  chip: { minHeight: 40, paddingHorizontal: 12, borderRadius: 10, borderWidth: 2, borderColor: C.border, justifyContent: 'center' },
  on: { backgroundColor: C.violet, borderColor: C.lime },
  next: { borderColor: '#FACC15', borderStyle: 'dashed' },
  pitch: { height: HEIGHT, borderRadius: 10, borderWidth: 1, borderColor: '#2C5140', backgroundColor: '#10251B', overflow: 'hidden' },
  player: { position: 'absolute', width: 58, marginLeft: -29, alignItems: 'center' },
  shirt: { minWidth: 34, height: 26, borderRadius: 13, borderWidth: 2, borderColor: C.lime, backgroundColor: C.black, alignItems: 'center', justifyContent: 'center' },
  bench: { minHeight: 44, flexBasis: '30%', flexGrow: 1, borderRadius: 8, borderWidth: 1, borderColor: C.border, paddingHorizontal: 8, paddingVertical: 5, justifyContent: 'center' },
});
