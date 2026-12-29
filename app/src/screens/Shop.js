import { useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useApp, useLoad } from '../context';
import { PALETTES } from '../ground';
import { errorText, num } from '../format';
import { C } from '../theme';
import { Button, Card, Muted, Row, Screen, T, Title, Waiting } from '../ui';

const PASS = { CLIENT: ['Client Pass', '🎫'], STAFF: ['Staff Pass', '🛠️'], FOUNDER: ['Founder Pass', '👑'] };

function Looks() {
  const { go } = useApp();
  const looks = useLoad('/shop/looks');
  if (!looks.data) return <Waiting {...looks} />;
  const d = looks.data;
  return (
    <>
      <Row style={{ justifyContent: 'space-between' }}><Title>Stadium looks</Title><T style={{ color: '#67E8F9', fontWeight: '800', fontSize: 17 }}>💎 {num(d.diamonds)}</T></Row>
      <Muted>Diamonds buy looks and assistant matches, never better players. Earn them by logging in every day and finishing high in the daily cups.</Muted>
      <Row style={{ flexWrap: 'wrap', gap: 8 }}>
        {d.skins.map((x) => (
          <Pressable key={x.id} accessibilityRole="button" onPress={() => go('stadium', { look: x.id, back: 'shop' })} style={{ flexGrow: 1, flexBasis: '46%', borderRadius: 12, borderWidth: 1, borderColor: x.id === d.skin ? C.lime : C.border, backgroundColor: C.charcoal, padding: 12, gap: 8 }}>
            <Row style={{ height: 26, borderRadius: 8, overflow: 'hidden', gap: 0 }}><View style={{ flex: 2, height: 26, backgroundColor: PALETTES[x.id].glow }} /><View style={{ flex: 1, height: 26, backgroundColor: PALETTES[x.id].best }} /></Row>
            <T style={{ fontWeight: '700' }}>{x.name}</T>
            <T style={{ fontSize: 13, fontWeight: '700', color: x.owned ? C.lime : '#67E8F9' }}>{x.id === d.skin ? 'In use' : x.owned ? 'Yours' : `💎 ${x.diamonds}`}</T>
          </Pressable>
        ))}
      </Row>
      <Card><T style={{ fontWeight: '700' }}>Buying diamonds</T><Muted>Not open yet. For now you can only earn them.</Muted></Card>
      <Title>Passes</Title>
      {d.passes.map((p) => <Card key={p.id} style={p.yours && { borderColor: '#FACC15' }}><Row><T style={{ fontSize: 24 }}>{PASS[p.id][1]}</T><View style={{ flex: 1 }}><T style={{ fontWeight: '700' }}>{PASS[p.id][0]}</T><Muted>{p.yours ? 'You have this pass.' : 'Not open yet. What it gives will be announced.'}</Muted></View></Row></Card>)}
    </>
  );
}

export default function Shop() {
  const { api, notify } = useApp();
  const shop = useLoad('/shop');
  const [busy, setBusy] = useState(false);
  const key = useRef(null);

  const buyFreeze = async () => {
    setBusy(true);
    key.current ??= `shop-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    try {
      await api('/shop/purchase', {
        body: { itemId: 'STREAK_FREEZE' },
        headers: { 'x-idempotency-key': key.current },
      });
      key.current = null;
      notify('Streak freeze purchased.');
    } catch (e) {
      if (e.code !== 'NETWORK') key.current = null;
      notify(errorText(e.code));
    }
    await shop.reload();
    setBusy(false);
  };

  if (!shop.data) return <Screen><Title>Shop</Title><Waiting {...shop} /></Screen>;

  const freeze = shop.data.items.find((item) => item.id === 'STREAK_FREEZE');
  const atCap = shop.data.freezes.bought >= shop.data.freezes.boughtCap;
  const insufficient = Number(shop.data.cr) < freeze.priceCr;

  return (
    <Screen>
      <Row style={{ justifyContent: 'space-between' }}>
        <Title>Shop</Title>
        <T style={{ color: C.lime, fontWeight: '700' }}>{num(shop.data.cr)} CR</T>
      </Row>
      <Looks />
      <Title>Items</Title>
      <Card style={{ borderColor: C.violet }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <T style={{ fontWeight: '700' }}>{freeze.name.toUpperCase()}</T>
          <T style={{ color: C.lime, fontWeight: '700' }}>{num(freeze.priceCr)} CR</T>
        </Row>
        <Muted>{freeze.description}</Muted>
        <Muted>{shop.data.freezes.earned} earned · {shop.data.freezes.bought}/{shop.data.freezes.boughtCap} bought</Muted>
        <Button label={busy ? 'BUYING…' : 'BUY STREAK FREEZE'} onPress={buyFreeze}
          disabled={busy || atCap || insufficient}
          reason={atCap ? 'You already have the maximum number of bought freezes.' : insufficient ? 'Not enough CR.' : null} />
      </Card>
    </Screen>
  );
}
