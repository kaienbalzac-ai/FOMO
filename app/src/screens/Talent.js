import { useMemo, useState } from 'react';
import { Modal, Pressable, View } from 'react-native';
import { useApp, useLoad } from '../context';
import { errorText } from '../format';
import { C } from '../theme';
import { Button, Card, Muted, Row, Screen, T, Tabs, Title, Waiting } from '../ui';

const words = (value) => value.toLowerCase().split('_').map((word) => word[0].toUpperCase() + word.slice(1)).join(' ');
const nodeEffects = (tree, id) => tree.effects.filter((effect) => effect.nodes.includes(id));

function effectAmount(effect) {
  const amount = `${effect.perNode > 0 ? '+' : ''}${effect.perNode}`;
  return effect.unit === 'percent' ? `${amount}%` : `${amount} ${effect.unit}`;
}

function ResetDialog({ visible, onCancel, onConfirm, busy }) {
  return (
    <Modal transparent visible={visible} animationType="fade" onRequestClose={onCancel}>
      <View style={{ flex: 1, justifyContent: 'center', padding: 24, backgroundColor: 'rgba(0,0,0,0.75)' }}>
        <Card style={{ borderColor: C.violet }}>
          <T style={{ fontSize: 18, fontWeight: '700' }}>Reset talent tree?</T>
          <Muted>All unlocked nodes will be cleared and their points refunded. This uses one daily reset.</Muted>
          <Button label={busy ? 'RESETTING…' : 'RESET TALENTS'} onPress={onConfirm} disabled={busy} />
          <Button label="CANCEL" kind="quiet" onPress={onCancel} disabled={busy} />
        </Card>
      </View>
    </Modal>
  );
}

function NodeCard({ id, tree, unlocked, points, level, busy, onUnlock }) {
  const root = [...tree.roots].reverse().find((node) => id >= node);
  const prerequisite = id === root ? null : id - 1;
  const isUnlocked = unlocked.has(id);
  const hasPrerequisite = prerequisite === null || unlocked.has(prerequisite);
  const canUnlock = !isUnlocked && hasPrerequisite && points > 0 && level >= tree.minPlayerLevel;
  const reason = isUnlocked ? 'Already unlocked'
    : level < tree.minPlayerLevel ? `Requires level ${tree.minPlayerLevel}`
      : points < 1 ? 'No talent points available'
        : !hasPrerequisite ? `Unlock node ${prerequisite} first` : null;
  const effects = nodeEffects(tree, id);

  return (
    <Card style={{ borderColor: isUnlocked ? C.lime : C.border }}>
      <Row style={{ justifyContent: 'space-between' }}>
        <T style={{ fontWeight: '700' }}>NODE {id}</T>
        <T style={{ color: isUnlocked ? C.lime : C.muted, fontSize: 12, fontWeight: '600' }}>
          {isUnlocked ? 'UNLOCKED' : canUnlock ? 'AVAILABLE' : 'LOCKED'}
        </T>
      </Row>
      <Muted>{prerequisite === null ? 'Branch root · no prerequisite' : `Requires node ${prerequisite} · ${hasPrerequisite ? 'unlocked' : 'locked'}`}</Muted>
      {effects.length ? effects.map((effect) => (
        <Muted key={effect.effect}>{words(effect.effect)} · {effectAmount(effect)}</Muted>
      )) : <Muted>No configured effect.</Muted>}
      {!isUnlocked ? (
        <Button label={busy ? 'UNLOCKING…' : 'UNLOCK NODE'} onPress={() => onUnlock(id)} disabled={!canUnlock || busy} reason={reason} />
      ) : null}
    </Card>
  );
}

export default function Talent() {
  const { api, notify } = useApp();
  const talent = useLoad('/talents');
  const [branchRoot, setBranchRoot] = useState(null);
  const [busy, setBusy] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  const branches = useMemo(() => {
    if (!talent.data) return [];
    return talent.data.tree.roots.map((root, index) => {
      const last = talent.data.tree.roots[index + 1] ? talent.data.tree.roots[index + 1] - 1 : talent.data.tree.count;
      const effects = [...new Set(talent.data.tree.effects
        .filter((effect) => effect.nodes.some((node) => node >= root && node <= last))
        .map((effect) => words(effect.effect)))];
      return { root, last, effects };
    });
  }, [talent.data]);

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

  if (!talent.data) return <Screen><Title>Talent</Title><Waiting {...talent} /></Screen>;

  const { tree, unlockedNodeIds, talentPoints, resetInfo, level } = talent.data;
  const unlocked = new Set(unlockedNodeIds);
  const selectedRoot = branches.some((branch) => branch.root === branchRoot) ? branchRoot : branches[0]?.root;
  const branch = branches.find((item) => item.root === selectedRoot);
  const canReset = unlocked.size > 0 && resetInfo.remaining > 0 && !busy;
  const resetReason = unlocked.size === 0 ? 'Unlock a node before resetting.'
    : resetInfo.remaining === 0 ? 'No resets left today.' : null;

  return (
    <Screen>
      <Row style={{ justifyContent: 'space-between' }}>
        <Title>Talent</Title>
        <T style={{ color: C.lime, fontWeight: '700' }}>LEVEL {level}</T>
      </Row>
      <Card style={{ borderColor: C.violet }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <T style={{ fontWeight: '600' }}>POINTS AVAILABLE</T>
          <T style={{ color: C.lime, fontSize: 22, fontWeight: '700' }}>{talentPoints}</T>
        </Row>
        <Muted>{unlocked.size} of {tree.count} nodes unlocked</Muted>
      </Card>
      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <View style={{ flex: 1 }}>
            <T style={{ fontWeight: '600' }}>RESET TALENTS</T>
            <Muted>{resetInfo.remaining}/{resetInfo.perDay} resets left today · {Math.round(resetInfo.refundRatio * 100)}% refund</Muted>
          </View>
          <Pressable accessibilityRole="button" accessibilityState={{ disabled: !canReset }}
            disabled={!canReset} onPress={() => setConfirmReset(true)}
            style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 10,
              backgroundColor: canReset ? C.violet : C.black, borderWidth: 1, borderColor: C.border }}>
            <T style={{ fontWeight: '600' }}>RESET</T>
          </Pressable>
        </Row>
        <Muted>{resetReason || `Resets at ${resetInfo.nextResetUtc.slice(11, 16)} UTC · refund ${Math.round(resetInfo.refundRatio * 100)}%`}</Muted>
      </Card>
      <Title>Talent tree</Title>
      <Tabs small value={String(selectedRoot)} onChange={(value) => setBranchRoot(Number(value))}
        items={branches.map((item, index) => [String(item.root), `TREE ${index + 1}`])} />
      {branch ? (
        <>
          <Card style={{ borderColor: C.violet }}>
            <T style={{ fontWeight: '600' }}>NODES {branch.root}-{branch.last}</T>
            <Muted>{branch.effects.join(' · ')}</Muted>
          </Card>
          {Array.from({ length: branch.last - branch.root + 1 }, (_, index) => branch.root + index).map((id) => (
            <NodeCard key={id} id={id} tree={tree} unlocked={unlocked} points={talentPoints} level={level}
              busy={busy} onUnlock={(nodeId) => perform('/talents/unlock', { nodeId }, `Node ${nodeId} unlocked.`)} />
          ))}
        </>
      ) : null}
      <ResetDialog visible={confirmReset} onCancel={() => setConfirmReset(false)}
        onConfirm={() => perform('/talents/reset', {}, 'Talent tree reset. Points refunded.')} busy={busy} />
    </Screen>
  );
}
