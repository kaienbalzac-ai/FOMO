import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useApp, useLoad } from '../context';
import { errorText } from '../format';
import { C } from '../theme';
import { Button, Card, Muted, Row, T, Waiting } from '../ui';

const ORDER = ['GK', 'CB', 'FB', 'DM', 'CM', 'AM', 'W', 'ST'];

// Shirt numbers: tap a player, then a number. Taking a team-mate's number swaps the two.
export default function Numbers({ onChanged }) {
  const { api, notify } = useApp();
  const state = useLoad('/squad/numbers');
  const [picked, setPicked] = useState(null);
  const [busy, setBusy] = useState(false);
  if (!state.data) return <Waiting {...state} />;
  const players = [...state.data.players].sort((a, b) => ORDER.indexOf(a.position) - ORDER.indexOf(b.position) || b.ovr - a.ovr);
  const wearer = new Map(players.map((p) => [p.number, p]));
  const act = async (path, body, done) => {
    setBusy(true);
    try { await api(path, { method: 'POST', body }); await state.reload(); onChanged?.(); notify(done); } catch (e) { notify(errorText(e.code)); }
    setBusy(false);
    setPicked(null);
  };
  const taken = picked && wearer;
  return (
    <Card style={{ gap: 0 }}>
      <Row style={{ justifyContent: 'space-between', paddingBottom: 8 }}><T style={{ fontWeight: '700' }}>Shirt numbers</T><View style={{ width: 120 }}><Button label={busy ? '…' : 'AUTO'} disabled={busy} onPress={() => act('/squad/numbers/auto', {}, 'Everyone has a number for his position.')} /></View></Row>
      {players.map((p) => (
        <Pressable key={p.id} accessibilityRole="button" accessibilityLabel={`${p.name}, number ${p.number}. Change`} onPress={() => setPicked(p)} style={s.row}>
          <View style={s.shirt}><T style={{ color: C.black, fontWeight: '900' }}>{p.number}</T></View>
          <T style={{ width: 28, fontSize: 12, fontWeight: '700' }}>{p.position}</T><T style={{ flex: 1 }} numberOfLines={1}>{p.name}</T><T style={{ color: C.violetSoft }}>Change</T>
        </Pressable>
      ))}
      {picked ? (
        <Modal transparent visible animationType="slide" onRequestClose={() => setPicked(null)}>
          <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.6)' }}>
            <View style={s.sheet}>
              <T style={{ fontWeight: '700', fontSize: 16 }}>{picked.name} · {picked.position}</T>
              <Muted>Grey numbers are taken. Choose one to swap with that player.</Muted>
              <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                {Array.from({ length: 99 }, (_, i) => i + 1).map((n) => (
                  <Pressable key={n} accessibilityRole="button" accessibilityLabel={taken.has(n) ? `${n}, worn by ${taken.get(n).name}` : String(n)} disabled={busy} onPress={() => act('/squad/numbers', { playerId: picked.id, number: n }, `${picked.name} wears ${n}.`)}
                    style={[s.number, taken.has(n) && { backgroundColor: C.border }, n === picked.number && { borderColor: C.lime }]}><T style={{ fontWeight: '700', color: taken.has(n) ? C.muted : C.white }}>{n}</T></Pressable>
                ))}
              </ScrollView>
              <Button label="CLOSE" kind="quiet" onPress={() => setPicked(null)} />
            </View>
          </View>
        </Modal>
      ) : null}
    </Card>
  );
}

const s = StyleSheet.create({
  row: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10, borderTopWidth: 1, borderTopColor: C.border },
  shirt: { width: 34, height: 34, borderRadius: 9, backgroundColor: C.lime, alignItems: 'center', justifyContent: 'center' },
  sheet: { maxHeight: '75%', backgroundColor: C.charcoal, borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 16, gap: 10 },
  number: { width: 44, height: 44, borderRadius: 9, borderWidth: 2, borderColor: C.border, alignItems: 'center', justifyContent: 'center' },
});
