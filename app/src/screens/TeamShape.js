import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { placeOf, shapeMoves } from '../lineupHelp';
import { C } from '../theme';
import { Card, Muted, Row, T } from '../ui';

const YELLOW = '#FACC15';
const COLOR = { BAD: C.redSoft, CARE: YELLOW };

export function ShapeWarnings({ warnings }) {
  return (
    <Card style={{ borderColor: warnings.length ? COLOR[warnings[0].level] : C.lime }}>
      {warnings.length ? warnings.map((w) => (
        <Row key={`${w.when}${w.text}`} style={{ alignItems: 'flex-start' }}>
          <T style={{ color: COLOR[w.level], fontWeight: '800', width: 14 }}>!</T><T style={{ flex: 1, fontSize: 13 }}>{w.text}</T>
        </Row>
      )) : <T style={{ color: C.lime, fontWeight: '600' }}>✓ Good balance with and without the ball</T>}
    </Card>
  );
}

function Shape({ title, phase, when, warnings, nameOf, moved }) {
  const mine = warnings.filter((w) => w.when === when);
  const level = new Map(mine.flatMap((w) => w.cells.map((id) => [id, w.level])));
  return (
    <View style={{ flex: 1, gap: 6 }}>
      <T style={{ fontWeight: '700', textAlign: 'center', fontSize: 13 }}>{title}</T>
      <View style={s.pitch} accessibilityLabel={title}>
        <View style={s.half} />
        {mine.filter((w) => w.side).map((w) => (
          <View key={w.side} style={[s.flank, w.side === 'left' ? { left: 0 } : { right: 0 }, { backgroundColor: COLOR[w.level] }]} />
        ))}
        {phase.slots.map((slot) => {
          const place = placeOf(slot.slotId);
          const color = COLOR[level.get(slot.slotId)] ?? (moved.has(slot.playerId) ? C.violetSoft : C.lime);
          return (
            <View key={slot.playerId} style={[s.spot, { left: `${place.left}%`, top: `${place.top}%` }]}>
              <View style={[s.dot, { backgroundColor: color }]} />
              <T numberOfLines={1} style={s.name}>{nameOf(slot.playerId)}</T>
            </View>
          );
        })}
      </View>
    </View>
  );
}

export default function TeamShape({ inPossession, outOfPossession, warnings, nameOf, onClose }) {
  const moves = shapeMoves(inPossession, outOfPossession);
  const moved = new Set(moves.map((m) => m.playerId));
  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={{ flex: 1, backgroundColor: C.black }}>
        <ScrollView contentContainerStyle={{ padding: 12, gap: 12 }}>
          <Pressable accessibilityRole="button" onPress={onClose} style={{ minHeight: 44, justifyContent: 'center' }}><T style={{ color: C.lime, fontWeight: '700' }}>‹ Tactics</T></Pressable>
          <Row style={{ gap: 8 }}>
            <Shape title="With the ball" when="WITH" phase={inPossession} warnings={warnings} nameOf={nameOf} moved={moved} />
            <Shape title="Without the ball" when="WITHOUT" phase={outOfPossession} warnings={warnings} nameOf={nameOf} moved={moved} />
          </Row>
          <Muted>Violet players change place between the two shapes.</Muted>
          <ShapeWarnings warnings={warnings} />
          <Card>
            <T style={{ fontWeight: '700' }}>Who moves when we win the ball</T>
            {moves.length ? moves.map((m) => (
              <Row key={m.playerId}><T style={{ flex: 1 }} numberOfLines={1}>{nameOf(m.playerId)}</T><T style={{ fontWeight: '700' }}>{m.from} → {m.to}</T></Row>
            )) : <Muted>Nobody. Both shapes are the same. To change one, switch between In possession and Out of possession and move a player.</Muted>}
          </Card>
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

const s = StyleSheet.create({
  pitch: { width: '100%', aspectRatio: 0.66, backgroundColor: '#10251B', borderWidth: 1, borderColor: '#2C5140', overflow: 'hidden' },
  half: { position: 'absolute', left: 0, right: 0, top: '47%', height: 1, backgroundColor: '#2C5140' },
  flank: { position: 'absolute', top: 0, bottom: 0, width: '19%', opacity: 0.25 },
  spot: { position: 'absolute', width: 34, height: 26, marginLeft: -17, marginTop: -8, alignItems: 'center' },
  dot: { width: 14, height: 14, borderRadius: 7, borderWidth: 1, borderColor: C.black },
  name: { fontSize: 8, fontWeight: '600', textAlign: 'center', width: 34 },
});
