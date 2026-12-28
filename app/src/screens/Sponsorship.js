import { useState } from 'react';
import { Modal, Pressable, View } from 'react-native';
import { useApp, useLoad } from '../context';
import { errorText, num } from '../format';
import { C } from '../theme';
import { Button, Card, Muted, Row, Screen, T, Title, Waiting } from '../ui';

function SponsorPicker({ visible, sponsors, onClose, onChoose, busy }) {
  return (
    <Modal transparent visible={visible} animationType="fade" onRequestClose={onClose}>
      <Pressable onPress={onClose} style={{ flex: 1, justifyContent: 'center', padding: 18, backgroundColor: 'rgba(0,0,0,0.78)' }}>
        <Pressable onPress={(event) => event.stopPropagation()}>
          <Card style={{ borderColor: C.violet }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <T style={{ fontSize: 18, fontWeight: '700' }}>Choose a sponsor</T>
              <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose}><T style={{ color: C.lime, fontSize: 24 }}>×</T></Pressable>
            </Row>
            {sponsors.map((sponsor) => (
              <Card key={sponsor.id}>
                <T style={{ fontWeight: '700' }}>{sponsor.name}</T>
                <Muted>{sponsor.description}</Muted>
                <Button label={`${busy ? 'ACTIVATING…' : `ACTIVATE · +${num(sponsor.bonusCr)} CR`}`}
                  disabled={busy} onPress={() => onChoose(sponsor)} />
              </Card>
            ))}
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
  const { contracts, sponsors, missions } = sponsorship.data;
  return (
    <Screen>
      <Title>Contracts</Title>
      <Row style={{ alignItems: 'stretch' }}>
        {contracts.map((contract) => (
          <Card key={contract.slot} style={{ flex: 1, minHeight: 116, justifyContent: 'space-between' }}>
            <Muted>SPONSOR SLOT {contract.slot}</Muted>
            {contract.active ? (
              <>
                <T style={{ fontWeight: '700' }} numberOfLines={2}>{contract.sponsor.name}</T>
                <Muted>Signing bonus received</Muted>
              </>
            ) : (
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
      <SponsorPicker visible={slot !== null} sponsors={sponsors} busy={busy}
        onClose={() => setSlot(null)} onChoose={activate} />
    </Screen>
  );
}
