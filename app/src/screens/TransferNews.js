import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useLoad } from '../context';
import { when } from '../format';
import { money } from '../story';
import { C } from '../theme';
import { Card, Empty, Muted, Row, Screen, T, Tabs, Title, Waiting } from '../ui';
import Face from './Face';
import { GOLD, StoryCard } from './StoryParts';

const KIND = { FREE: 'Free', LOAN: 'Loan' };

export default function TransferNews() {
  const news = useLoad('/transfers', 60000);
  const [tab, setTab] = useState('all');
  if (!news.data) return <Screen><Waiting {...news} /></Screen>;
  const all = news.data.transfers;
  const big = [...all].filter((t) => t.kind === 'TRANSFER').sort((a, b) => b.jackpot - a.jackpot || b.feeCr - a.feeCr).slice(0, 6);
  const list = all.filter((t) => tab === 'all' || (tab === 'jackpot' ? t.jackpot : t.yours));
  return (
    <Screen>
      <Title>Transfer News</Title>
      {big.length ? (
        <>
          <Muted>BIGGEST DEALS</Muted>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <Row style={{ gap: 12, alignItems: 'flex-start' }}>
              {big.map((t) => (
                <StoryCard key={t.id} id={t.playerId ?? t.id} name={t.player} mark={t.position} top={t.jackpot ? '★ JACKPOT' : (t.continent ?? '').replace('_', ' ')} topRight={t.season}
                  badges={[t.from ? { name: t.from } : null, { name: t.to }]} note={`${t.from ? `${t.from} → ` : ''}${t.to}`} foot={money(t.feeCr)} footColor={t.jackpot ? GOLD : undefined} />
              ))}
            </Row>
          </ScrollView>
        </>
      ) : null}
      <Tabs small value={tab} onChange={setTab} items={[['all', 'ALL'], ['mine', 'MY CLUB'], ['jackpot', 'JACKPOTS']]} />
      {list.length ? list.map((t) => (
        <Card key={t.id} style={[{ padding: 10 }, t.jackpot && { borderColor: GOLD }]}>
          <Row>
            <Face id={t.playerId ?? t.id} size={44} />
            <View style={{ flex: 1, gap: 2 }}>
              <T style={{ fontWeight: '700' }}>{t.player} <T style={{ fontSize: 12, color: C.muted }}>{t.position}</T></T>
              <Muted>{t.from ?? 'No club'} → {t.to}</Muted>
              <Muted style={{ fontSize: 11 }}>{when(t.atUtc)}</Muted>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <T style={{ fontWeight: '800', color: t.jackpot ? GOLD : C.lime }}>{t.feeCr ? money(t.feeCr) : KIND[t.kind] ?? 'Free'}</T>
              {t.jackpot ? <T style={{ fontSize: 10, fontWeight: '800', color: GOLD }}>JACKPOT</T> : t.kind === 'LOAN' ? <Muted style={{ fontSize: 10 }}>LOAN FEE</Muted> : null}
            </View>
          </Row>
        </Card>
      )) : <Empty>{tab === 'jackpot' ? 'No jackpot deal yet. A club sometimes pays about double for a player it really wants.' : 'No transfers yet.'}</Empty>}
    </Screen>
  );
}
