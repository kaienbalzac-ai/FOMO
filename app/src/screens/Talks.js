import { useState } from 'react';
import { View } from 'react-native';
import { useApp, useLoad, useNow } from '../context';
import { countdown, errorText, num, when } from '../format';
import { C } from '../theme';
import { Button, Card, Empty, Muted, Row, Screen, T, Waiting } from '../ui';
import Face from './Face';

const TEMPER = { PROFESSIONAL: 'Professional', LEADER: 'Leader', AMBITIOUS: 'Ambitious', LOYAL: 'Loyal', CALM: 'Calm', FIERY: 'Hot-tempered' };
// His own words, from what really happened
const SAYS = {
  RAISE: (t) => `“Boss, I have played ${t.data.apps} of the last matches and my average is ${t.data.rating.toFixed(1)}${t.data.goals ? `, with ${t.data.goals} ${t.data.goals === 1 ? 'goal' : 'goals'}` : ''}. I think I have earned ${t.data.pct}% more.”`,
  CONTRACT: () => '“I am happy here and I want to stay. Can we sign a longer contract now?”',
  BENCHED: (t) => `“I have not played in any of the last ${t.data.matches} matches. I did not come here to watch.”`,
  OFFER: (t) => `${t.data.club} offer ${num(t.data.feeCr)} CR for him. The offer is only on the table today.`,
};
const signed = (n) => (n > 0 ? `+${n}` : `${n}`);
const effect = (a, wage) => [a.wageCr ? `Wage ${num(wage)} → ${num(a.wageCr)} CR a day` : null, a.gamble ? 'He may accept or be offended' : a.sale ? 'He leaves today' : `Morale ${signed(a.morale)}`, a.promise ? 'He must play an official match within 5 days' : null].filter(Boolean).join(' · ');
const OUTCOME = (t) => {
  const r = t.result ?? {};
  if (t.answer === 'NONE') return t.kind === 'OFFER' ? 'The offer ran out.' : `You did not answer. Morale ${r.morale}.`;
  if (t.answer === 'SELL') return `Sold to ${r.club} for ${num(r.feeCr)} CR.`;
  if (t.answer === 'HALF') return r.taken ? 'He accepted half.' : `He was offended. Morale ${r.morale}.`;
  return `${{ YES: 'You agreed.', NO: 'You said no.', LATER: 'You put it off.', PROMISE: 'You promised he would play.', PATIENCE: 'You asked for patience.', KEEP_PAY: 'You kept him with a better wage.' }[t.answer]} Morale ${signed(r.morale)}.`;
};

function Talk({ talk, onDone }) {
  const { api, notify } = useApp();
  const now = useNow();
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(null);
  const p = talk.player, left = new Date(talk.expiresAtUtc) - now;
  const say = async (a) => {
    if (a.sale && sure !== a.id) return setSure(a.id);
    setBusy(true);
    try {
      const r = await api(`/talks/${talk.id}`, { body: { answer: a.id } });
      notify(OUTCOME({ ...talk, answer: a.id, result: r.result }));
    } catch (e) { notify(errorText(e.code)); }
    await onDone();
    return setBusy(false);
  };
  return (
    <Card style={{ borderColor: left < 6 * 3600000 ? C.red : '#FACC15', gap: 10 }}>
      <Row>
        <Face id={p.id} size={54} />
        <View style={{ flex: 1, gap: 2 }}><T style={{ fontWeight: '800', fontSize: 16 }} numberOfLines={1}>{p.name}</T><Muted>{p.position} · {p.age} years · {TEMPER[p.personality]} · ♥ {p.morale}%</Muted></View>
        <T style={{ fontWeight: '800', color: left < 6 * 3600000 ? C.redSoft : '#FACC15' }}>{countdown(Math.max(0, left))}</T>
      </Row>
      <T style={{ lineHeight: 21 }}>{SAYS[talk.kind](talk)}</T>
      {talk.answers.map((a) => (
        <View key={a.id} style={{ gap: 3 }}>
          <Button label={sure === a.id ? `YES, SELL ${p.name.toUpperCase()}` : a.label} kind={a === talk.answers[0] ? 'primary' : 'quiet'} disabled={busy || left <= 0} onPress={() => say(a)} />
          <Muted style={{ textAlign: 'center' }}>{effect(a, p.wageCr)}</Muted>
        </View>
      ))}
      {talk.silence ? <Muted style={{ textAlign: 'center' }}>No answer in time: morale {talk.silence}</Muted> : null}
    </Card>
  );
}

export default function Talks() {
  const state = useLoad('/talks', 60000);
  if (!state.data) return <Screen><Waiting {...state} /></Screen>;
  const { open, past } = state.data;
  return (
    <Screen>
      <Muted>Your players have their own wishes. Each one waits for an answer only for so long.</Muted>
      {open.length ? open.map((t) => <Talk key={t.id} talk={t} onDone={state.reload} />) : <Empty>Nobody is waiting for you right now. Players start to talk after your first five official matches.</Empty>}
      {past.length ? <Muted>BEFORE</Muted> : null}
      {past.map((t) => <Card key={t.id} style={{ padding: 10 }}><Row><Face id={t.player.id} size={36} /><View style={{ flex: 1, gap: 2 }}><T style={{ fontWeight: '600' }} numberOfLines={1}>{t.player.name}</T><Muted>{OUTCOME(t)}</Muted></View><Muted>{when(t.openedAtUtc)}</Muted></Row></Card>)}
    </Screen>
  );
}
