import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { cellsOf, gridFormationId, readyShapes } from '../../../shared/tactics';
import { errorText } from '../format';
import { CELLS, FIT_COLOR, fitTag, nearestCell, placeOf } from '../lineupHelp';
import { MAX_SUBS, teamSheet, waitingPlan } from '../liveState';
import { ratingColor } from '../matchReport';
import { splitName } from '../story';
import { C } from '../theme';
import { Button, Muted, Row, T } from '../ui';
import Draggable from './Draggable';
import { MidfieldRows, PlaceName } from './PitchPlaces';

const SHAPES = readyShapes();

// Choose a shape, drag a player to any place, or bring one on from the bench. Before kick-off a change of player is free.
// `fill` lets the pitch take all the room there is, for a page that does not scroll.
export function BoardBody({ state, send, onPlayer, fill }) {
  const [size, setSize] = useState({ width: 1, height: 1 });
  const [drag, setDrag] = useState(null);
  const [picked, setPicked] = useState(null);
  const [asked, setAsked] = useState(null); // a move just sent, shown at once while the server answers
  const { bench, subs } = teamSheet(state, state.side), early = !!state.lobby && !state.frame;
  const people = new Map(state.lineups[state.side].map((p) => [p.id, p]));
  const numbers = new Map((state.dataHub?.players ?? []).map((p) => [p.playerId, p]));
  const waiting = waitingPlan(state, 'FORMATION'), shape = state.shape;
  // In the lobby the match has not sent any events yet, so who is on comes from the shape
  const playing = new Set(shape.places.map((p) => p.id));
  const real = cellsOf(shape.places), formation = gridFormationId([...real.values()]);
  const cells = new Map(asked?.shape === shape && !state.notice ? asked.cells : real);
  for (const p of shape.places) if (!cells.has(p.id)) cells.set(p.id, 'GK');
  const taken = new Map([...cells].map(([id, cell]) => [cell, id]));
  const chosen = picked && playing.has(picked) ? people.get(picked) : null;
  const canCome = (p) => !!chosen && (early || subs < MAX_SUBS) && (p.position === 'GK') === (chosen.position === 'GK');
  const fits = (p) => (chosen && canCome(p) ? fitTag(p.position, placeOf(cells.get(picked)).position).penalty : 0);
  const reserves = (early ? [...people.values()].filter((p) => !playing.has(p.id)) : bench).map((p) => [p, canCome(p), fits(p)]).sort((a, b) => b[1] - a[1] || a[2] - b[2]).map(([p]) => p);

  const move = (id, to) => {
    const from = cells.get(id), other = taken.get(to);
    if (!to || to === from || from === 'GK') return;
    const next = new Map(real);
    next.set(id, to);
    if (other) next.set(other, from);
    setAsked({ shape, cells: next });
    send(other ? { type: 'SWAP', out: id, in: other } : { type: 'MOVE', player: id, value: to });
  };
  const at = (id, dx, dy) => {
    const place = placeOf(cells.get(id));
    return { left: place.left + dx / size.width * 100, top: place.top + dy / size.height * 100 };
  };
  const tap = (id) => {
    if (chosen && picked !== id && chosen.position !== 'GK' && people.get(id).position !== 'GK') { move(picked, cells.get(id)); setPicked(null); } else setPicked(picked === id ? null : id);
  };
  const bring = (id) => { send({ type: 'SUB', out: picked, in: id }); setPicked(null); };
  const hint = state.notice ? <T style={{ color: C.redSoft, fontSize: 12, fontWeight: '700' }}>{errorText(state.notice)}</T>
    : waiting ? <Muted style={{ color: '#FACC15' }}>The new shape starts when the ball is next out of play.</Muted>
      : <Muted>{chosen ? `${chosen.name}: tap a new place, a team-mate or a substitute.` : 'Drag a player to any place, or tap him to change him.'}</Muted>;
  return (
    <>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, flexShrink: 0 }}>
        <Row style={{ gap: 6 }}>
          {SHAPES.map((f) => {
            const on = f.id === formation, next = f.id === waiting;
            return <Pressable key={f.id} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => { setAsked(null); send({ type: 'FORMATION', value: f.id }); }} style={[s.chip, on && s.on, next && s.next]}><T style={{ fontSize: 12, fontWeight: '700' }}>{f.name}</T></Pressable>;
          })}
        </Row>
      </ScrollView>
      <View style={[s.pitch, fill ? { flex: 1, minHeight: 300 } : { height: 360 }]} onLayout={(e) => setSize(e.nativeEvent.layout)}>
        <MidfieldRows />
        {CELLS.filter((cell) => !taken.has(cell.id)).map((cell) => (
          <Pressable key={cell.id} accessibilityRole="button" accessibilityLabel={`${cell.name}, empty place`} disabled={!chosen || chosen.position === 'GK'} onPress={() => { move(picked, cell.id); setPicked(null); }}
            style={[s.player, { left: `${cell.left}%`, top: `${cell.top}%` }]}>
            <View style={[s.empty, chosen && chosen.position !== 'GK' && { borderColor: '#6FA58A' }, drag?.over === cell.id && s.target]}><PlaceName>{cell.name}</PlaceName></View>
          </Pressable>
        ))}
        {shape.places.map((p) => {
          const who = people.get(p.id), d = numbers.get(p.id), cell = placeOf(cells.get(p.id)), held = drag?.id === p.id, rated = typeof d?.rating === 'number' && !early;
          const spot = held ? at(p.id, drag.dx, drag.dy) : cell, energy = typeof d?.energy === 'number' ? d.energy : null;
          return (
            <Draggable key={p.id} label={`${who.name}, ${cell.name}`} fixed={cell.id === 'GK'} onTap={() => tap(p.id)}
              onMove={(dx, dy) => { const to = at(p.id, dx, dy); setDrag({ id: p.id, dx, dy, over: nearestCell(to.left, to.top).id }); }} onCancel={() => setDrag(null)}
              onDrop={(dx, dy) => { const to = at(p.id, dx, dy); setDrag(null); setPicked(null); move(p.id, nearestCell(to.left, to.top).id); }}
              style={[s.player, { left: `${spot.left}%`, top: `${spot.top}%` }, held && { zIndex: 5, transform: [{ scale: 1.15 }] }]}>
              <View style={[s.shirt, { borderColor: FIT_COLOR[fitTag(who.position, cell.position).tag] }, picked === p.id && s.target, !held && drag?.over === cell.id && s.target]}>
                <T style={{ color: rated ? ratingColor(d.rating) : C.white, fontWeight: '900', fontSize: 13 }}>{rated ? d.rating.toFixed(1) : who.number ?? ''}</T>
              </View>
              <T style={{ fontSize: 10, fontWeight: '700' }} numberOfLines={1}>{splitName(who.name)[1]}</T>
              <T style={{ fontSize: 9, color: energy !== null && energy < 40 ? C.redSoft : C.muted }}>{cell.name}{energy !== null && energy < 100 ? ` ⚡${energy}` : ''}</T>
            </Draggable>
          );
        })}
      </View>
      <Row style={{ minHeight: 34 }}>
        <View style={{ flex: 1 }}>{hint}</View>
        {chosen && onPlayer ? <Button label="HIS ROLE" kind="quiet" onPress={() => { onPlayer(chosen.id); setPicked(null); }} /> : null}
      </Row>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, flexShrink: 0 }}>
        <Row style={{ gap: 6 }}>
          {reserves.map((p) => (
            <Pressable key={p.id} accessibilityRole="button" disabled={!canCome(p)} onPress={() => bring(p.id)} style={[s.bench, canCome(p) && { borderColor: FIT_COLOR[fitTag(p.position, placeOf(cells.get(picked)).position).tag] }, chosen && !canCome(p) && { opacity: 0.4 }]}>
              <T style={{ fontSize: 11, fontWeight: '700' }}>{p.position} {p.number ?? ''}</T><T style={{ fontSize: 11 }} numberOfLines={1}>{splitName(p.name)[1]}</T>
            </Pressable>
          ))}
        </Row>
      </ScrollView>
    </>
  );
}

const s = StyleSheet.create({
  chip: { minHeight: 40, paddingHorizontal: 12, borderRadius: 10, borderWidth: 2, borderColor: C.border, justifyContent: 'center' },
  on: { backgroundColor: C.violet, borderColor: C.lime },
  next: { borderColor: '#FACC15', borderStyle: 'dashed' },
  pitch: { borderRadius: 10, borderWidth: 1, borderColor: '#2C5140', backgroundColor: '#10251B', overflow: 'hidden' },
  player: { position: 'absolute', width: 60, marginLeft: -30, marginTop: -20, alignItems: 'center' },
  empty: { width: 38, height: 26, borderRadius: 7, borderWidth: 1, borderColor: '#2C5140', alignItems: 'center', justifyContent: 'center' },
  shirt: { minWidth: 36, height: 26, borderRadius: 13, borderWidth: 2, backgroundColor: C.black, alignItems: 'center', justifyContent: 'center' },
  target: { borderColor: C.white, borderWidth: 2, transform: [{ scale: 1.15 }] },
  bench: { minHeight: 44, minWidth: 78, borderRadius: 8, borderWidth: 1, borderColor: C.border, backgroundColor: C.charcoal, paddingHorizontal: 8, paddingVertical: 5, justifyContent: 'center' },
});
