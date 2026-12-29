import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useApp } from '../context';
import { MAX_PINS, PLACES, placeById, togglePin } from '../shortcuts';
import { C } from '../theme';
import { Button, Muted, Row, T } from '../ui';

function Choice({ place, on, role, dim, onPress }) {
  return (
    <Pressable accessibilityRole={role} accessibilityState={{ checked: on }} onPress={onPress} style={[s.choice, on && s.choiceOn, dim && { opacity: 0.45 }]}>
      <T style={{ color: on ? C.lime : C.violetSoft }}>{place.icon}</T><T style={{ fontSize: 13, fontWeight: '600' }}>{place.title}</T>
    </Pressable>
  );
}

function Editor({ value, onSave, onClose }) {
  const [draft, setDraft] = useState(value);
  const full = draft.pins.length >= MAX_PINS;
  return (
    <Modal transparent visible animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.7)' }}>
        <View style={s.sheet}>
          <ScrollView contentContainerStyle={{ gap: 12 }}>
            <Row style={{ justifyContent: 'space-between' }}><T style={{ fontSize: 17, fontWeight: '700' }}>Your shortcuts</T><Muted>{draft.pins.length} of {MAX_PINS}</Muted></Row>
            <View style={s.wrap}>
              {PLACES.map((p) => {
                const on = draft.pins.includes(p.id);
                return <Choice key={p.id} role="checkbox" place={p} on={on} dim={full && !on} onPress={() => setDraft({ ...draft, pins: togglePin(draft.pins, p.id) })} />;
              })}
            </View>
            {full ? <Muted>Remove one to choose another.</Muted> : null}
            <T style={{ fontSize: 17, fontWeight: '700' }}>Open the game on</T>
            <View style={s.wrap}>
              {[{ id: 'home', title: 'Club Hub', icon: '⌂' }, ...PLACES].map((p) => (
                <Choice key={p.id} role="radio" place={p} on={draft.start === p.id} onPress={() => setDraft({ ...draft, start: p.id })} />
              ))}
            </View>
          </ScrollView>
          <Row>
            <View style={{ flex: 1 }}><Button label="CANCEL" kind="quiet" onPress={onClose} /></View>
            <View style={{ flex: 1 }}><Button label="SAVE" onPress={() => { onSave(draft); onClose(); }} /></View>
          </Row>
        </View>
      </View>
    </Modal>
  );
}

export default function Shortcuts() {
  const { go, shortcuts, setShortcuts } = useApp();
  const [editing, setEditing] = useState(false);
  return (
    <Row style={{ gap: 8 }}>
      {shortcuts.pins.map(placeById).map((p) => (
        <Pressable key={p.id} accessibilityRole="button" accessibilityLabel={`Shortcut: ${p.title}`} onPress={() => go(...p.go)} style={[s.pin, { flex: 1 }]}>
          <T style={{ color: C.lime, fontSize: 18 }}>{p.icon}</T><T style={{ fontSize: 12, fontWeight: '700' }}>{p.title}</T>
        </Pressable>
      ))}
      <Pressable accessibilityRole="button" accessibilityLabel="Change shortcuts" onPress={() => setEditing(true)} style={[s.pin, shortcuts.pins.length ? { width: 46 } : { flex: 1 }]}>
        <T style={{ color: C.violetSoft, fontSize: 18 }}>{shortcuts.pins.length ? '✎' : '＋ Add shortcuts'}</T>
      </Pressable>
      {editing ? <Editor value={shortcuts} onSave={setShortcuts} onClose={() => setEditing(false)} /> : null}
    </Row>
  );
}

const s = StyleSheet.create({
  pin: { minHeight: 58, borderRadius: 12, borderWidth: 1, borderColor: C.border, backgroundColor: C.charcoal, alignItems: 'center', justifyContent: 'center', gap: 3 },
  sheet: { maxHeight: '88%', backgroundColor: C.charcoal, borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 16, gap: 12 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choice: { flexDirection: 'row', gap: 6, minHeight: 44, paddingHorizontal: 12, alignItems: 'center', borderRadius: 10, borderWidth: 1, borderColor: C.border, backgroundColor: C.black },
  choiceOn: { borderColor: C.lime, backgroundColor: '#1E2A0B' },
});
