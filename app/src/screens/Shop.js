import { useRef, useState } from 'react';
import { useApp, useLoad } from '../context';
import { errorText, num } from '../format';
import { C } from '../theme';
import { Button, Card, Muted, Row, Screen, T, Title, Waiting } from '../ui';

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
      <Muted>Spend club CR on useful items.</Muted>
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
