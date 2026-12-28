import { useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useApp, useLoad } from '../context';
import { errorText } from '../format';
import { skillBranches, skillState } from '../talentTree';
import { C } from '../theme';
import { Button, Card, Muted, Row, Screen, T, Title, Waiting } from '../ui';

function ResetDialog({ visible, onCancel, onConfirm, busy }) {
  return (
    <Modal transparent visible={visible} animationType="fade" onRequestClose={onCancel}>
      <View style={{ flex: 1, justifyContent: 'center', padding: 24, backgroundColor: 'rgba(0,0,0,0.75)' }}>
        <Card style={{ borderColor: C.violet }}>
          <T style={{ fontSize: 18, fontWeight: '700' }}>Reset talent tree?</T>
          <Muted>All upgrades will be cleared and their points refunded. This uses one daily reset.</Muted>
          <Button label={busy ? 'RESETTING…' : 'RESET TALENTS'} onPress={onConfirm} disabled={busy} />
          <Button label="CANCEL" kind="quiet" onPress={onCancel} disabled={busy} />
        </Card>
      </View>
    </Modal>
  );
}

// One card per level; only the next level can be bought
function SkillSheet({ skill, state, points, busy, onUpgrade, onClose }) {
  return (
    <Modal transparent visible animationType="slide" onRequestClose={onClose}>
      <View style={s.scrim}>
        <View style={s.sheet}>
          <Row style={{ justifyContent: 'space-between' }}>
            <T style={{ fontSize: 18, fontWeight: '700', flex: 1 }}>{skill.name}</T>
            <T style={{ color: C.lime, fontWeight: '700' }}>{points} {points === 1 ? 'POINT' : 'POINTS'}</T>
          </Row>
          <Muted>Level {state.reached} of {skill.levels.length} · each level costs 1 point</Muted>
          {skill.active ? null : <Muted style={{ color: '#FACC15' }}>This talent is saved, but its effect is not in the game yet.</Muted>}
          <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ gap: 8 }}>
            {skill.levels.map((l) => {
              const done = l.level <= state.reached;
              const isNext = l === state.next;
              return (
                <Card key={l.node} style={[{ gap: 6 }, done && { borderColor: C.lime }, isNext && { borderColor: C.violet }]}>
                  <Row style={{ justifyContent: 'space-between' }}>
                    <T style={{ fontWeight: '700' }}>Level {l.level}</T>
                    <T style={{ fontSize: 11, fontWeight: '700', color: done ? C.lime : isNext ? C.violetSoft : C.muted }}>{done ? '✓ OWNED' : isNext ? 'NEXT' : 'LOCKED'}</T>
                  </Row>
                  <Muted>{l.text}</Muted>
                  {isNext ? <Button label={busy ? 'UPGRADING…' : 'UPGRADE'} disabled={busy || !state.canUpgrade} reason={state.blocked} onPress={() => onUpgrade(l)} /> : null}
                </Card>
              );
            })}
          </ScrollView>
          <Button label="CLOSE" kind="quiet" onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}

export default function Talent() {
  const { api, notify } = useApp();
  const talent = useLoad('/talents');
  const [open, setOpen] = useState(null); // [branch root, skill id]
  const [busy, setBusy] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const branches = useMemo(() => (talent.data ? skillBranches(talent.data.tree) : []), [talent.data]);

  const perform = async (path, body, successMessage) => {
    setBusy(true);
    try {
      await api(path, { body });
      notify(successMessage);
      setConfirmReset(false);
    } catch (e) {
      notify(errorText(e.code));
    }
    await talent.reload();
    setBusy(false);
  };

  if (!talent.data) return <Screen><Title>Talents</Title><Waiting {...talent} /></Screen>;
  const { tree, unlockedNodeIds, talentPoints, resetInfo } = talent.data;
  const unlocked = new Set(unlockedNodeIds);
  const canReset = unlocked.size > 0 && resetInfo.remaining > 0 && !busy;
  const openBranch = open && branches.find((b) => b.root === open[0]);
  const openSkill = openBranch?.skills.find((x) => x.id === open[1]);

  return (
    <Screen>
      <Card style={{ borderColor: C.violet }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <View style={{ gap: 2 }}>
            <Muted>POINTS AVAILABLE</Muted>
            <T style={{ color: C.lime, fontSize: 22, fontWeight: '700' }}>{talentPoints}</T>
            <Muted>{unlocked.size} / {tree.count} used</Muted>
          </View>
          <View style={{ alignItems: 'center', gap: 4 }}>
            <Button label="RESET" kind="quiet" disabled={!canReset} onPress={() => setConfirmReset(true)} />
            <Muted>{resetInfo.remaining}/{resetInfo.perDay} left today</Muted>
          </View>
        </Row>
      </Card>
      {branches.map((branch) => (
        <View key={branch.root} style={{ gap: 6 }}>
          <Muted style={{ fontWeight: '700' }}>{branch.name}</Muted>
          <View style={s.branch}>
            {branch.skills.map((skill, i) => {
              const state = skillState(branch, skill, unlocked, talentPoints);
              const full = !state.next;
              return [
                i ? <T key={`${skill.id}-arrow`} style={[s.arrow, state.reached > 0 && { color: C.lime }]}>→</T> : null,
                <Pressable key={skill.id} accessibilityRole="button" accessibilityLabel={`${skill.name}, level ${state.reached} of ${skill.levels.length}`}
                  onPress={() => setOpen([branch.root, skill.id])}
                  style={[s.node, state.canUpgrade && { borderColor: C.violet }, state.reached > 0 && { borderColor: C.lime }, full && { backgroundColor: '#1E2A0B' }]}>
                  <T style={s.nodeName}>{skill.name}</T>
                  <T style={[s.nodeLevel, state.reached > 0 && { color: C.lime }]}>{full ? 'MAX' : `${state.reached}/${skill.levels.length}`}</T>
                  <View style={s.track}><View style={[s.fill, { width: `${(state.reached / skill.levels.length) * 100}%` }]} /></View>
                </Pressable>,
              ];
            })}
          </View>
        </View>
      ))}
      <Muted>Tap a talent to see its levels. Purple can be upgraded now; green has been started.</Muted>
      {openSkill ? (
        <SkillSheet skill={openSkill} state={skillState(openBranch, openSkill, unlocked, talentPoints)} points={talentPoints} busy={busy}
          onClose={() => setOpen(null)}
          onUpgrade={(l) => perform('/talents/unlock', { nodeId: l.node }, `${openSkill.name} is now level ${l.level}.`)} />
      ) : null}
      <ResetDialog visible={confirmReset} onCancel={() => setConfirmReset(false)}
        onConfirm={() => perform('/talents/reset', {}, 'Talent tree reset. Points refunded.')} busy={busy} />
    </Screen>
  );
}

const s = StyleSheet.create({
  branch: { flexDirection: 'row', alignItems: 'center' },
  node: { flex: 1, minHeight: 84, borderRadius: 12, borderWidth: 1, borderColor: C.border, backgroundColor: C.charcoal, padding: 6, justifyContent: 'space-between', alignItems: 'center' },
  nodeName: { fontSize: 11, fontWeight: '700', textAlign: 'center' },
  nodeLevel: { fontSize: 11, fontWeight: '700', color: C.muted },
  track: { alignSelf: 'stretch', height: 4, borderRadius: 2, backgroundColor: C.border, overflow: 'hidden' },
  fill: { height: '100%', backgroundColor: C.lime },
  arrow: { width: 16, textAlign: 'center', color: C.muted, fontSize: 13 },
  scrim: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.72)' },
  sheet: { maxHeight: '85%', gap: 10, padding: 16, backgroundColor: C.charcoal, borderTopLeftRadius: 18, borderTopRightRadius: 18, borderWidth: 1, borderColor: C.violet },
});
