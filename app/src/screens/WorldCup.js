import { useState } from 'react';
import { View } from 'react-native';
import { monthNames } from '../cups';
import { useLoad, useNow } from '../context';
import { countdown, when } from '../format';
import { C } from '../theme';
import { Card, Empty, Muted, Row, T, Tabs, Title, Waiting } from '../ui';
import { Tie } from './Competitions';
import { Prizes } from './Cups';

const STAGE = { GROUP: 'Group matches', R16: 'Round of 16', QF: 'Quarter-finals', SF: 'Semi-finals', FINAL: 'Final' };

function Champions({ list }) {
  if (!list.length) return null;
  return <><Title>Past champions</Title>{list.map((c) => <Row key={c.day}><T>🏆</T><T style={{ flex: 1, fontWeight: '700' }}>{c.name}</T><Muted>{monthNames([Number(c.day.slice(5, 7))])[0]} {c.day.slice(0, 4)}</Muted></Row>)}</>;
}

export default function WorldCup() {
  const now = useNow();
  const state = useLoad('/world-cup', 30000);
  const [view, setView] = useState('groups');
  const [stage, setStage] = useState(null);
  const d = state.data;
  if (!d) return <Waiting {...state} />;
  const start = new Date(d.startsUtc) - now, draw = new Date(d.drawUtc) - now, months = monthNames(d.months);
  if (d.status === 'WAITING') return (
    <>
      <Card style={{ borderColor: '#FACC15', alignItems: 'center', gap: 8, paddingVertical: 20 }}>
        <T style={{ fontSize: 44 }}>🏆</T><T style={{ fontSize: 22, fontWeight: '800' }}>WORLD CUP</T>
        <T style={{ color: '#FACC15', fontWeight: '800', fontSize: 20 }}>{countdown(Math.max(0, start))}</T>
        <Muted>First match {when(d.startsUtc)}{draw > 0 ? ` · squads are chosen ${when(d.drawUtc)}` : ''}</Muted>
      </Card>
      <Prizes prizes={d.prizes} />
      <Card><T style={{ lineHeight: 21 }}>32 countries play three times a year: {months.slice(0, -1).join(', ')} and {months.at(-1)}. Each country calls up its best players from every club in the game, yours too.</T>
        <Muted>{d.inside ? 'The best-known manager from your country becomes its coach. Raise your reputation to get the job.' : 'Your country is not one of the 32, but your players can still be called up.'}</Muted></Card>
      <Champions list={d.champions} />
    </>
  );
  const stages = Object.keys(STAGE).filter((id) => d.ties.some((t) => t.stage === id)), shown = stage ?? stages.at(-1);
  return (
    <>
      {d.yours ? <Card style={{ borderColor: d.youCoach ? C.lime : C.violet }}><T style={{ fontWeight: '800' }}>{d.youCoach ? `You are the coach of ${d.yours}` : `Your country: ${d.yours}`}</T><Muted>{d.youCoach ? 'Open one of its matches when it is live to lead the team.' : 'Another manager coaches the team this time.'}</Muted></Card> : null}
      <Tabs small value={view} onChange={setView} items={[['groups', 'Groups'], ['matches', 'Matches'], ...(d.yours ? [['squad', 'Squad']] : [])]} />
      {view === 'groups' ? d.groups.map((g) => (
        <Card key={g.group}>
          <T style={{ fontWeight: '700', color: C.violetSoft }}>GROUP {g.group}</T>
          {g.table.map((r, i) => (
            <Row key={r.clubId}>
              <View style={{ flex: 1 }}><T style={r.isYou && { fontWeight: '700', color: C.lime }}>{i + 1}. {r.name}</T>{r.coach ? <Muted>Coach {r.coach}</Muted> : null}</View>
              <Muted>{r.played} played · GD {r.gd > 0 ? `+${r.gd}` : r.gd}</Muted><T style={{ width: 46, textAlign: 'right', fontWeight: '700' }}>{r.points} pts</T>
            </Row>
          ))}
        </Card>
      )) : view === 'squad' ? d.squad.map((p) => <Row key={p.id} style={{ paddingVertical: 5 }}><T style={{ width: 38, color: C.violetSoft, fontWeight: '700' }}>{p.position}</T><View style={{ flex: 1 }}><T style={{ fontWeight: '600' }}>{p.name}</T><Muted>{p.club ?? 'No club'}</Muted></View><T style={{ fontWeight: '800', color: C.lime }}>{p.ovr}</T></Row>)
        : <>
          <Tabs small value={shown} onChange={setStage} items={stages.map((id) => [id, { GROUP: 'Groups', FINAL: 'Final' }[id] ?? id])} />
          {d.ties.filter((t) => t.stage === shown).map((t) => <Tie key={t.fixtureId} tie={t} tab="world" />)}
        </>}
      {view === 'groups' ? <Muted>The top two of each group go on.</Muted> : null}
      <Champions list={d.champions} />
      {d.status === 'DONE' && start > 0 ? <Empty>The next World Cup starts {when(d.startsUtc)}.</Empty> : null}
    </>
  );
}
