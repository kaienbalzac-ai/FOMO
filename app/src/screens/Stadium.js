import { useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useApp, useLoad, useNow } from '../context';
import { countdown, errorText, num } from '../format';
import { PALETTES } from '../ground';
import { C } from '../theme';
import { Button, Card, Muted, Row, Screen, T, Title, Waiting } from '../ui';
import MatchPitch from './MatchPitch';

const SIDE_NAME = { NORTH: 'North', SOUTH: 'South', EAST: 'East', WEST: 'West' };
const EFFECT_NAME = { MORALE: 'Morale', FAN_GAIN: 'Fan gain', TV_REVENUE: 'TV revenue', SPONSOR: 'Sponsor' };

function StandCard({ stand, now, busy, cr, wageCr, onUpgrade }) {
  const [asking, setAsking] = useState(false);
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
          {asking ? (
            <>
              <T style={{ fontWeight: '600' }}>Spend {num(upgrade.costCr)} CR? You will have {num(cr - upgrade.costCr)} CR left.</T>
              {wageCr && cr - upgrade.costCr < wageCr ? <T style={{ color: '#FACC15', fontSize: 13 }}>Careful: a week of player wages costs {num(wageCr)} CR.</T> : null}
              <Button label="CANCEL" kind="quiet" disabled={busy} onPress={() => setAsking(false)} />
            </>
          ) : null}
          <Button label={busy ? 'UPGRADING…' : asking ? 'YES, UPGRADE' : `UPGRADE · ${num(upgrade.costCr)} CR`}
            onPress={() => { setAsking(!asking); if (asking) onUpgrade(stand.side); }} disabled={busy || cr < upgrade.costCr}
            reason={cr < upgrade.costCr ? 'Not enough CR.' : null} />
        </>
      ) : <Muted>Maximum level reached.</Muted>}
    </Card>
  );
}

export default function Stadium() {
  const { api, go, notify, route } = useApp();
  const stadium = useLoad('/stadium', 15000);
  const finance = useLoad('/finance');
  const now = useNow();
  const [busy, setBusy] = useState(false);
  const key = useRef(null);

  const [skin, setSkin] = useState(route.look ?? null); // the look being tried on
  const [asking, setAsking] = useState(false);
  const [future, setFuture] = useState(false); // show it at the highest level
  const wear = async () => {
    setBusy(true);
    try { await api('/stadium/skin', { method: 'PUT', body: { skin } }); await stadium.reload(); notify('Your stadium has a new look.'); setSkin(null); } catch (e) { notify(errorText(e.code)); }
    setBusy(false);
  };

  const buy = async () => {
    setBusy(true);
    try { await api('/shop/looks', { body: { skin } }); await stadium.reload(); notify('It is yours, and your stadium wears it now.'); setSkin(null); } catch (e) { notify(errorText(e.code)); }
    setBusy(false); setAsking(false);
  };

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
  const shown = skin ?? stadium.data.skin, look = stadium.data.skins.find((x) => x.id === shown), poor = !look.owned && stadium.data.diamonds < look.diamonds;

  return (
    <Screen>
      <Row style={{ justifyContent: 'space-between' }}>
        <Title>Stadium</Title>
        <T style={{ color: C.lime, fontWeight: '700' }}>{num(cr)} CR</T>
      </Row>
      <MatchPitch frame={null} ground={{ levels: Object.fromEntries(stands.map((x) => [x.side, future ? 5 : x.level])), capacity, attendance: ticketing.expectedAttendance, skin: shown }} />
      <Row style={{ flexWrap: 'wrap', gap: 6 }}>
        {stadium.data.skins.map((x) => (
          <Pressable key={x.id} accessibilityRole="button" accessibilityState={{ selected: x.id === shown }} onPress={() => { setSkin(x.id); setAsking(false); }} style={{ minHeight: 44, flexGrow: 1, flexBasis: '30%', borderRadius: 10, borderWidth: 2, borderColor: x.id === shown ? C.lime : C.border, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <View style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: PALETTES[x.id].glow, borderWidth: 2, borderColor: PALETTES[x.id].best }} /><View><T style={{ fontSize: 12, fontWeight: '600' }}>{x.name}</T>{x.owned ? null : <T style={{ fontSize: 11, color: '#67E8F9', fontWeight: '700' }}>💎 {x.diamonds}</T>}</View>
          </Pressable>
        ))}
      </Row>
      <Row>
        <View style={{ flex: 1 }}><Button label={future ? 'SHOW MY LEVEL' : 'SEE IT AT LEVEL 5'} kind="quiet" onPress={() => setFuture(!future)} /></View>
        <View style={{ flex: 1 }}>{look.owned ? <Button label={shown === stadium.data.skin ? 'IN USE' : 'USE THIS LOOK'} disabled={busy || shown === stadium.data.skin} onPress={wear} />
          : <Button label={asking ? `YES, SPEND ${look.diamonds} 💎` : `BUY · ${look.diamonds} 💎`} disabled={busy || poor} reason={poor ? `You have ${stadium.data.diamonds} diamonds.` : null} onPress={() => (asking ? buy() : setAsking(true))} />}</View>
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
        <Muted>Reputation {stadium.data.reputation} · {stadium.data.rank}. Expect about {num(ticketing.expectedAttendance)} people ({Math.round(ticketing.fillRate * 100)}% full) and {num(ticketing.estimatedRevenueCr)} CR from tickets at home.</Muted>
        <Button label="HOW TO FILL IT" kind="quiet" onPress={() => go('reputation')} />
      </Card>
      <Title>Stands</Title>
      {stands.map((stand) => (
        <StandCard key={stand.side} stand={stand} now={now} busy={busy} cr={cr} wageCr={finance.data ? finance.data.dailyWageCr * 7 : 0} onUpgrade={upgrade} />
      ))}
    </Screen>
  );
}
