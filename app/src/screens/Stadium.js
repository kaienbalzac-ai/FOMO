import { useRef, useState } from 'react';
import { View } from 'react-native';
import { useApp, useLoad, useNow } from '../context';
import { countdown, errorText, num } from '../format';
import { C } from '../theme';
import { Button, Card, Muted, Row, Screen, T, Title, Waiting } from '../ui';

const SIDE_NAME = { NORTH: 'North', SOUTH: 'South', EAST: 'East', WEST: 'West' };
const EFFECT_NAME = { MORALE: 'Morale', FAN_GAIN: 'Fan gain', TV_REVENUE: 'TV revenue', SPONSOR: 'Sponsor' };

function StandCard({ stand, now, busy, cr, onUpgrade }) {
  const perkText = stand.perk.map(({ effect, percent }) => `${EFFECT_NAME[effect] ?? effect} +${percent}%`).join(' · ');
  const construction = stand.construction;
  const left = construction ? new Date(construction.finishUtc) - now : 0;
  const buildMs = construction ? construction.buildHours * 3600000 : 0;
  const progress = construction && buildMs > 0 ? Math.min(100, Math.max(0, (buildMs - left) / buildMs * 100)) : 0;
  const upgrade = stand.nextUpgrade;

  return (
    <Card style={{ borderColor: construction ? C.violet : C.border }}>
      <Row style={{ justifyContent: 'space-between' }}>
        <T style={{ fontWeight: '700' }}>{SIDE_NAME[stand.side]?.toUpperCase()} STAND</T>
        <T style={{ color: C.lime, fontWeight: '700' }}>LEVEL {stand.level}</T>
      </Row>
      <T style={{ fontSize: 16, fontWeight: '600' }}>{stand.name}</T>
      <Muted>{num(stand.capacity)} seats · {perkText}</Muted>
      {construction ? (
        <>
          <Row style={{ justifyContent: 'space-between' }}>
            <Muted>Building {construction.targetName} · {construction.targetLevel}</Muted>
            <T style={{ color: C.violetSoft, fontWeight: '600' }}>{countdown(left)}</T>
          </Row>
          <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: progress }}
            style={{ height: 7, overflow: 'hidden', borderRadius: 4, backgroundColor: C.black }}>
            <View style={{ width: `${progress}%`, height: '100%', backgroundColor: C.lime }} />
          </View>
          <Muted>{num(Math.max(0, Math.round(progress)))}% complete · {num(stand.capacity)} → {num(construction.targetCapacity)} seats</Muted>
        </>
      ) : upgrade ? (
        <>
          <Muted>Next: {upgrade.name} · {num(upgrade.capacity)} seats · {upgrade.buildHours}h build</Muted>
          {upgrade.discountPercent > 0 ? (
            <Muted>{num(upgrade.baseCostCr)} CR · {upgrade.discountPercent}% talent discount</Muted>
          ) : null}
          <Button label={busy ? 'UPGRADING…' : `UPGRADE · ${num(upgrade.costCr)} CR`}
            onPress={() => onUpgrade(stand.side)} disabled={busy || cr < upgrade.costCr}
            reason={cr < upgrade.costCr ? 'Not enough CR.' : null} />
        </>
      ) : <Muted>Maximum level reached.</Muted>}
    </Card>
  );
}

export default function Stadium() {
  const { api, notify } = useApp();
  const stadium = useLoad('/stadium', 15000);
  const now = useNow();
  const [busy, setBusy] = useState(false);
  const key = useRef(null);

  const upgrade = async (side) => {
    setBusy(true);
    if (key.current?.side !== side) {
      key.current = { side, value: `stadium-${Date.now()}-${Math.random().toString(36).slice(2)}` };
    }
    try {
      await api('/stadium/upgrade', {
        body: { side },
        headers: { 'x-idempotency-key': key.current.value },
      });
      key.current = null;
      notify(`${SIDE_NAME[side]} stand upgrade started.`);
      await stadium.reload();
    } catch (e) {
      if (e.code !== 'NETWORK') key.current = null;
      notify(errorText(e.code));
      await stadium.reload();
    }
    setBusy(false);
  };

  if (!stadium.data) return <Screen><Title>Stadium</Title><Waiting {...stadium} /></Screen>;
  const { fans, cr, capacity, division, ticketing, stands } = stadium.data;

  return (
    <Screen>
      <Row style={{ justifyContent: 'space-between' }}>
        <Title>Stadium</Title>
        <T style={{ color: C.lime, fontWeight: '700' }}>{num(cr)} CR</T>
      </Row>
      <Card style={{ borderColor: C.violet }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <View>
            <Muted>SUPPORTERS</Muted>
            <T style={{ color: C.lime, fontSize: 22, fontWeight: '700' }}>{num(fans)}</T>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Muted>TOTAL CAPACITY</Muted>
            <T style={{ color: C.lime, fontSize: 22, fontWeight: '700' }}>{num(capacity)}</T>
          </View>
        </Row>
        <Muted>{division.name} · {num(division.ticketPriceCr)} CR per ticket</Muted>
        <Muted>At current fill: {num(ticketing.expectedAttendance)} attendance · about {num(ticketing.estimatedRevenueCr)} CR per home match</Muted>
      </Card>
      <Title>Stands</Title>
      {stands.map((stand) => (
        <StandCard key={stand.side} stand={stand} now={now} busy={busy} cr={cr} onUpgrade={upgrade} />
      ))}
    </Screen>
  );
}
