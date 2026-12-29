import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useApp, useLoad } from '../context';
import { errorText, num } from '../format';
import { ROLE_TEXT, YOUNG } from '../market';
import { C } from '../theme';
import { Button, Card, Muted, Row, T, Tabs, Waiting } from '../ui';
import Face from './Face';
import { LoanContract } from './ContractSheet';

const ROLE_COLOR = { STAR: C.lime, IMPORTANT: '#FACC15', SQUAD: C.muted };

function Player({ p, detail, right }) {
  return (
    <Row style={{ minHeight: 48 }}>
      <Face id={p.id} size={38} />
      <T style={{ width: 26, fontSize: 12, fontWeight: '800' }}>{p.position}</T>
      <View style={{ flex: 1, gap: 2 }}><T style={{ fontWeight: '700' }} numberOfLines={1}>{p.name}</T><Muted>{detail}</Muted></View>
      {right}
    </Row>
  );
}

export default function Loans({ budget, onChanged, onBack }) {
  const { api, notify } = useApp();
  const state = useLoad('/loans');
  const squad = useLoad('/squad');
  const [tab, setTab] = useState('in');
  const [contract, setContract] = useState(null);
  const [busy, setBusy] = useState(null);
  const [shown, setShown] = useState(12);
  const data = state.data;
  const changed = async (message) => { await Promise.all([state.reload(), squad.reload()]); await onChanged(message); };
  const lend = async (p) => {
    setBusy(p.id);
    try {
      const loan = await api('/loans/out', { body: { playerId: p.id } });
      await changed(`${p.name} joins ${loan.club} until the season ends.`);
    } catch (e) {
      notify(errorText(e.code));
    } finally {
      setBusy(null);
    }
  };
  const wanted = new Set(data?.lendable ?? []);
  const borrowed = new Set((data?.borrowed ?? []).map((p) => p.id));
  // The young and the unused gain most from playing somewhere else
  const mine = (squad.data?.players ?? []).filter((p) => !borrowed.has(p.id))
    .sort((a, b) => wanted.has(b.id) - wanted.has(a.id) || (a.squadStatus === 'FIRST_ELEVEN') - (b.squadStatus === 'FIRST_ELEVEN') || (b.potential - b.ovr) - (a.potential - a.ovr));
  return (
    <>
      <Row style={{ justifyContent: 'space-between' }}><T style={{ fontSize: 18, fontWeight: '700' }}>Loans</T>
        <Pressable accessibilityRole="button" onPress={onBack} style={{ padding: 8 }}><T style={{ color: C.violetSoft }}>Menu</T></Pressable></Row>
      {!data ? <Waiting {...state} /> : (
        <>
          {data.borrowed.length || data.lent.length ? (
            <Card style={{ borderColor: C.violet }}>
              {data.borrowed.map((p) => <Player key={p.id} p={p} detail={`Here on loan from ${p.owner}`} right={<T style={{ fontWeight: '800' }}>{p.ovr}</T>} />)}
              {data.lent.map((p) => <Player key={p.id} p={p} detail={`At ${p.borrower} · ${p.apps} ${p.apps === 1 ? 'match' : 'matches'}`} right={<T style={{ fontWeight: '800', color: C.lime }}>+{Math.min(data.maxGrowth, Math.floor(p.apps / data.growEvery))}</T>} />)}
            </Card>
          ) : null}
          {!data.open ? <Card><Muted>{errorText('LOANS_CLOSED')}</Muted></Card> : (
            <>
              <Tabs small value={tab} onChange={setTab} items={[['in', 'BORROW'], ['out', 'LEND OUT']]} />
              {tab === 'in' ? (
                <>
                  <Muted>Borrow up to {data.maxIn} players until the season ends. You pay a small fee and the wage. They cannot be sold or renewed.</Muted>
                  {data.offers.slice(0, shown).map((p) => (
                    <Pressable key={p.id} accessibilityRole="button" onPress={() => setContract(p)}>
                      <Card><Player p={p} detail={`Age ${p.age}${p.age <= YOUNG ? ' · young talent' : ''} · ${p.club}\nAbility ${p.ability.min}–${p.ability.max} · ${num(p.feeCr)} CR fee · ${num(p.wageCr)}/day`}
                        right={<T style={{ fontSize: 11, fontWeight: '800', color: ROLE_COLOR[p.squadRole] }}>{ROLE_TEXT[p.squadRole]}</T>} /></Card>
                    </Pressable>
                  ))}
                  {!data.offers.length ? <Card><Muted>No club is lending anyone right now.</Muted></Card> : null}
                  {data.offers.length > shown ? <Button label="SHOW MORE" kind="quiet" onPress={() => setShown(shown + 12)} /> : null}
                </>
              ) : (
                <>
                  <Muted>Send a player to a club that promises to play him. Every {data.growEvery} matches make him 1 point better, up to {data.maxGrowth}. It also frees a squad place and his wage.</Muted>
                  {mine.slice(0, shown).map((p) => (
                    <Card key={p.id}><Player p={p} detail={`Age ${p.age} · ability ${p.ovr} of ${p.potential}${wanted.has(p.id) ? '' : ' · no club for him now'}`}
                      right={wanted.has(p.id) ? <View style={{ width: 92 }}><Button label={busy === p.id ? '…' : 'LEND'} kind="quiet" disabled={!!busy} onPress={() => lend(p)} /></View> : null} /></Card>
                  ))}
                  {mine.length > shown ? <Button label="SHOW MORE" kind="quiet" onPress={() => setShown(shown + 12)} /> : null}
                </>
              )}
            </>
          )}
        </>
      )}
      {contract ? (
        <LoanContract player={contract} budget={budget} onSign={() => api('/loans/in', { body: { playerId: contract.id } })}
          onClose={(signed) => { setContract(null); if (signed) changed(`${contract.name} is yours until the season ends.`); }} />
      ) : null}
    </>
  );
}
