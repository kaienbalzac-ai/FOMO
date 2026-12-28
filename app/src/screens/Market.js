import { useState } from 'react';
import { useApp, useLoad, useNow } from '../context';
import { countdown, errorText, num } from '../format';
import { Button, Card, Muted, Row, Screen, T, Title, Waiting } from '../ui';

export default function Market() {
  const { api, notify } = useApp();
  const market = useLoad('/market', 15000);
  const offers = useLoad('/market/offers', 15000);
  const reports = useLoad('/scouting/reports', 15000);
  const now = useNow();
  const [busy, setBusy] = useState(null);
  const [report, setReport] = useState(null);

  const act = async (key, action) => {
    setBusy(key);
    try {
      await action();
      await Promise.all([market.reload(), offers.reload(), reports.reload()]);
    } catch (error) {
      notify(errorText(error.code));
    } finally {
      setBusy(null);
    }
  };

  const offer = (player) => act(`offer:${player.id}`, async () => {
    const result = await api(`/market/players/${player.id}/offers`, {
      method: 'POST', body: { amountCr: player.askingFeeCr },
    });
    notify(result.status === 'ACCEPTED' ? 'Transfer completed.' : 'Offer sent.');
  });

  const scout = (player) => act(`scout:${player.id}`, async () => {
    await api('/scouting', { method: 'POST', body: { playerId: player.id } });
    notify('Scouting started.');
  });

  const showReport = async (id) => {
    try {
      const data = await api(`/scouting/reports/${id}`);
      setReport(data);
    } catch (error) {
      notify(errorText(error.code));
    }
  };

  return (
    <Screen>
      <Title>Market</Title>
      <Card>
        <T style={{ fontWeight: '600' }}>Loans</T>
        <Muted>Coming soon</Muted>
      </Card>
      <Title>Transfer listings</Title>
      {!market.data ? <Waiting {...market} /> : market.data.players.map((player) => (
        <Card key={player.id}>
          <Row style={{ justifyContent: 'space-between' }}>
            <T style={{ flex: 1 }}>{player.name} · {player.position}</T>
            <Muted>{player.ovr === null ? 'Unscouted' : `OVR ${player.ovr}`}</Muted>
          </Row>
          <Muted>
            {player.sellerName ?? 'Free agent'} · Asking {num(player.askingFeeCr)} CR · Minimum wage {num(player.wageDemandCr)} CR
          </Muted>
          <Row>
            <Button label="SCOUT" kind="quiet" disabled={!!busy} onPress={() => scout(player)} />
            <Button label="OFFER ASKING FEE" disabled={!!busy} onPress={() => offer(player)} />
          </Row>
        </Card>
      ))}
      <Title>My offers</Title>
      {!offers.data ? <Waiting {...offers} /> : offers.data.offers.length === 0
        ? <Muted>No offers yet.</Muted>
        : offers.data.offers.map((item) => (
          <Card key={item.id}>
            <Row style={{ justifyContent: 'space-between' }}>
              <T>{item.player_name}</T><Muted>{item.status} · {num(item.amount_cr)} CR</Muted>
            </Row>
            {item.status === 'PENDING' ? (
              item.is_buyer
                ? <Button label="WITHDRAW OFFER" kind="quiet" disabled={!!busy}
                  onPress={() => act(`withdraw:${item.id}`, () => api(`/market/offers/${item.id}`, { method: 'DELETE' }))} />
                : <Button label="ACCEPT OFFER" disabled={!!busy}
                  onPress={() => act(`accept:${item.id}`, () => api(`/market/offers/${item.id}/accept`, { method: 'POST', body: {} }))} />
            ) : null}
          </Card>
        ))}
      <Title>Scouting reports</Title>
      {!reports.data ? <Waiting {...reports} /> : reports.data.reports.map((item) => (
        <Card key={item.id}>
          <Row style={{ justifyContent: 'space-between' }}>
            <T>{item.player_name}</T>
            <Muted>{item.status === 'COMPLETED'
              ? 'Complete'
              : countdown(Date.parse(item.finishes_at) - now.getTime())}</Muted>
          </Row>
          {item.status === 'COMPLETED'
            ? <Button label="VIEW REPORT" kind="quiet" onPress={() => showReport(item.id)} />
            : null}
        </Card>
      ))}
      {report?.player ? (
        <Card>
          <T style={{ fontWeight: '600' }}>{report.player.name} · OVR {report.player.ovr} · Potential {report.player.potential}</T>
          <Muted>{Object.entries(report.player.attributes).map(([name, value]) => `${name} ${value}`).join(' · ')}</Muted>
        </Card>
      ) : null}
    </Screen>
  );
}
