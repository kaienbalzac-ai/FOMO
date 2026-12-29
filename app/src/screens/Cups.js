import { useState } from 'react';
import { View } from 'react-native';
import { cupName, MEDAL, STAGES, THEME } from '../cups';
import { useApp, useLoad, useNow } from '../context';
import { countdown, errorText, num, when } from '../format';
import { C } from '../theme';
import { Button, Card, Empty, Muted, Row, Screen, T, Tabs, Title, Waiting } from '../ui';
import { Tie } from './Competitions';

export const Prizes = ({ prizes }) => (
  <Row>
    {prizes.map((p) => (
      <View key={p.place} style={{ flex: 1, alignItems: 'center', gap: 2, paddingVertical: 8, borderRadius: 10, backgroundColor: C.black }}>
        <T style={{ fontSize: 22 }}>{MEDAL[p.place]}</T><T style={{ fontWeight: '800', fontSize: 13 }}>{num(p.cr)} CR</T><T style={{ color: '#67E8F9', fontSize: 13, fontWeight: '700' }}>💎 {p.diamonds}</T>
      </View>
    ))}
  </Row>
);

function Bracket({ cup, back }) {
  const { go } = useApp();
  const reached = STAGES.filter(([id]) => cup.ties.some((t) => t.stage === id));
  const [picked, setPicked] = useState(null);
  const stage = picked ?? reached.at(-1)?.[0];
  return (
    <View style={{ gap: 8 }}>
      <Row style={{ justifyContent: 'space-between' }}><T style={{ fontWeight: '800', flex: 1 }}>{cupName(cup)}{cup.kind === 'OPEN' ? ` · ${cup.tier === 'PRO' ? 'Pro' : 'Rookie'}` : ''}</T><Muted>{cup.status === 'DONE' ? `🏆 ${cup.winner}` : 'Playing today'}</Muted></Row>
      <Tabs small value={stage} onChange={setPicked} items={STAGES.map(([id]) => [id, id === 'FINAL' ? 'Final' : id])} />
      {reached.some(([id]) => id === stage) ? cup.ties.filter((t) => t.stage === stage).map((t) => <Tie key={t.fixtureId} tie={t} from={back} onOpenLive={(id) => go('live', { fixtureId: id, back })} />) : <Empty>Drawn after the previous round.</Empty>}
    </View>
  );
}

// A small cup every day: 16 clubs, four rounds, one champion before midnight
export default function Cups() {
  const { api, notify, go } = useApp();
  const now = useNow();
  const state = useLoad('/cups', 30000);
  const [busy, setBusy] = useState(false);
  const d = state.data;
  if (!d) return <Screen><Title>Daily Cup</Title><Waiting {...state} /></Screen>;
  const n = d.next, theme = THEME[n.theme], left = new Date(n.closesAtUtc) - now;
  const act = async () => {
    setBusy(true);
    try { await api(`/cups/${n.joined ? 'leave' : 'join'}`, { method: 'POST' }); notify(n.joined ? 'You left the cup.' : 'You are in! Your team plays even if you are away.'); } catch (e) { notify(errorText(e.code)); }
    await state.reload(); setBusy(false);
  };
  return (
    <Screen>
      <Card style={{ borderColor: n.kind === 'INVITE' ? '#FACC15' : C.lime, gap: 10 }}>
        <Row>
          <T style={{ fontSize: 34 }}>{n.kind === 'INVITE' ? '👑' : theme.icon}</T>
          <View style={{ flex: 1, gap: 2 }}><T style={{ fontSize: 19, fontWeight: '800' }}>{cupName(n)}</T><Muted>{n.kind === 'INVITE' ? 'Invited clubs only' : `Open to everyone · ${n.tier === 'PRO' ? 'Pro group' : 'Rookie group'}`}</Muted></View>
        </Row>
        <Muted>{theme.rule}{n.formation ? ` Today: ${n.formationName}.` : ''}</Muted>
        <Prizes prizes={n.prizes} />
        <Muted>{n.managers} {n.managers === 1 ? 'manager has' : 'managers have'} joined · bots fill the other places up to {n.places}</Muted>
        <Muted>Kick-offs: {n.kickoffsUtc.map((k) => when(k)).join(' · ')}</Muted>
        <T style={{ fontWeight: '700', textAlign: 'center' }}>Entry closes in {countdown(Math.max(0, left))}</T>
        <Button label={busy ? 'ONE MOMENT…' : n.joined ? 'LEAVE THE CUP' : 'JOIN FOR FREE'} kind={n.joined ? 'quiet' : 'primary'} disabled={busy || left <= 0} onPress={act} />
        <Muted style={{ textAlign: 'center' }}>Cup matches cost no energy and do not change league numbers.</Muted>
      </Card>
      {n.kind !== 'INVITE' ? <Card><Muted>{d.invitation ? '👑 You are invited to Sunday’s Invitational. The prizes are bigger.' : '👑 Finish in the top four of a daily cup and you are invited to Sunday’s Invitational.'}</Muted></Card> : null}
      {d.today.length ? <Title>Today</Title> : null}
      {d.today.map((c) => <Bracket key={c.id} cup={c} back="cups" />)}
      <Title>Champions</Title>
      {d.champions.length ? d.champions.map((c, i) => <Row key={i} style={{ paddingVertical: 4 }}><T style={{ fontSize: 18 }}>{c.kind === 'INVITE' ? '👑' : '🏆'}</T><T style={{ flex: 1, fontWeight: '600' }}>{c.club}</T><Muted>{cupName(c)} · {c.day.slice(8)}/{c.day.slice(5, 7)}</Muted></Row>) : <Empty>No champions yet. The first cup needs at least one manager to join.</Empty>}
      <Button label="WORLD CUP" kind="quiet" onPress={() => go('competitions', { tab: 'world' })} />
    </Screen>
  );
}
