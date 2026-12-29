import { useState } from 'react';
import { Modal, Pressable, ScrollView, View } from 'react-native';
import { useApp, useLoad } from '../context';
import { errorText, num } from '../format';
import { C } from '../theme';
import { Button, Card, Muted, Row, Screen, T, Title, Waiting } from '../ui';

function SponsorPicker({ visible, sponsors, reputation, onClose, onChoose, busy }) {
  return (
    <Modal transparent visible={visible} animationType="fade" onRequestClose={onClose}>
      <Pressable onPress={onClose} style={{ flex: 1, justifyContent: 'center', padding: 18, backgroundColor: 'rgba(0,0,0,0.78)' }}>
        <Pressable onPress={(event) => event.stopPropagation()}>
          <Card style={{ borderColor: C.violet }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <T style={{ fontSize: 18, fontWeight: '700' }}>Choose a sponsor</T>
              <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose}><T style={{ color: C.lime, fontSize: 24 }}>×</T></Pressable>
            </Row>
            <ScrollView style={{ maxHeight: 460 }} contentContainerStyle={{ gap: 8 }}>{sponsors.map((sponsor) => (
              <Card key={sponsor.id} style={{ borderLeftWidth: 4, borderLeftColor: sponsor.color }}>
                <T style={{ fontWeight: '700' }}>{sponsor.name}</T>
                <Muted>{sponsor.description} · {num(sponsor.matchCr)} CR every match</Muted>
                <Button label={`${busy ? 'ACTIVATING…' : `ACTIVATE · +${num(sponsor.bonusCr)} CR`}`}
                  disabled={busy || !sponsor.open} reason={sponsor.open ? null : `Needs reputation ${sponsor.reputation}. You have ${reputation}.`} onPress={() => onChoose(sponsor)} />
              </Card>
            ))}</ScrollView>
          </Card>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

export default function Sponsorship() {
  const { api, notify } = useApp();
  const sponsorship = useLoad('/sponsorship');
  const [slot, setSlot] = useState(null);
  const [busy, setBusy] = useState(false);

  const activate = async (sponsor) => {
    setBusy(true);
    try {
      const result = await api('/sponsorship/contracts/activate', { body: { slot, sponsorId: sponsor.id } });
      setSlot(null);
      notify(`${result.sponsor.name} activated. +${num(result.bonusCr)} CR.`);
      await sponsorship.reload();
    } catch (error) {
      notify(errorText(error.code));
    } finally {
      setBusy(false);
    }
  };

  const claim = async (mission) => {
    setBusy(true);
    try {
      await api(`/sponsorship/missions/${mission.id}/claim`, { body: {} });
      notify(`Mission rewards claimed: +${num(mission.reward.cashCr)} CR and +${mission.reward.xp} XP.`);
      await sponsorship.reload();
    } catch (error) {
      notify(errorText(error.code));
    } finally {
      setBusy(false);
    }
  };

  if (!sponsorship.data) return <Screen><Waiting {...sponsorship} /></Screen>;
  const { contracts, sponsors, missions, reputation } = sponsorship.data;
  const taken = new Set(contracts.map((x) => x.sponsor?.id));
  return (
    <Screen>
      <Title>Contracts</Title>
      <Muted>Reputation {reputation}. A better known club gets more places and richer sponsors. Their names go on the boards around your pitch from stadium level 2.</Muted>
      <Row style={{ alignItems: 'stretch', flexWrap: 'wrap' }}>
        {contracts.map((contract) => (
          <Card key={contract.slot} style={[{ flexGrow: 1, flexBasis: '45%', minHeight: 116, justifyContent: 'space-between' }, contract.sponsor && { borderColor: contract.sponsor.color }]}>
            <Muted>SPONSOR SLOT {contract.slot}</Muted>
            {contract.active ? (
              <>
                <T style={{ fontWeight: '700' }} numberOfLines={2}>{contract.sponsor.name}</T>
                <Muted>{num(contract.sponsor.matchCr)} CR every match</Muted>
              </>
            ) : !contract.open ? <Muted>🔒 Opens at reputation {contract.opensAt}</Muted> : (
              <>
                <Muted>Empty slot</Muted>
                <Button label="CHOOSE" onPress={() => setSlot(contract.slot)} />
              </>
            )}
          </Card>
        ))}
      </Row>
      <Row style={{ justifyContent: 'space-between', marginTop: 4 }}>
        <Title>Missions</Title>
        <Muted>Earn CR + XP</Muted>
      </Row>
      {missions.map((mission) => {
        const ready = mission.progress >= mission.target && !mission.claimed;
        return (
          <Card key={mission.id}>
            <Row style={{ justifyContent: 'space-between' }}>
              <T style={{ color: C.violetSoft, fontSize: 11, fontWeight: '700' }}>{mission.frequency}</T>
              <Muted>{mission.progress}/{mission.target}</Muted>
            </Row>
            <T style={{ fontWeight: '700' }}>{mission.title}</T>
            <Row style={{ justifyContent: 'space-between' }}>
              <Muted>+{num(mission.reward.cashCr)} CR · +{mission.reward.xp} XP</Muted>
              {mission.claimed ? <Muted>CLAIMED</Muted> : null}
            </Row>
            <Button label={mission.claimed ? 'CLAIMED' : ready ? 'CLAIM REWARD' : 'IN PROGRESS'}
              disabled={!ready || busy} onPress={() => claim(mission)} />
          </Card>
        );
      })}
      <SponsorPicker visible={slot !== null} reputation={reputation} sponsors={sponsors.filter((x) => !taken.has(x.id))} busy={busy}
        onClose={() => setSlot(null)} onChoose={activate} />
    </Screen>
  );
}
