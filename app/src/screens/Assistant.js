import { useEffect, useState } from 'react';
import { TextInput, View } from 'react-native';
import { useApp, useLoad } from '../context';
import { errorText } from '../format';
import { C } from '../theme';
import { Button, Card, Muted, Row, Screen, T, Title, Waiting } from '../ui';

const WHY = {
  NO_ACTION: 'I do not see what the team should do.', NO_CONDITION: 'I do not understand when to do this.', NEGATIVE: 'Tell me what to do, not what to avoid.',
  ENGLISH_ONLY: 'I only understand English.',
  TOO_MANY: 'I can remember eight orders at most.',
};
const EXAMPLES = ['If losing after minute 70, play 4-2-4 and attack with everyone', 'If they play 4-3-3, play 4-5-1 and press', 'If leading by 2, defend and slow down', 'After minute 60, replace tired players', 'If level after minute 60, strikers take risks'];

// The manager writes what he wants, sees how it was understood, and the assistant does it in every match
export default function Assistant() {
  const { api, notify } = useApp();
  const state = useLoad('/assistant');
  const [text, setText] = useState(null);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const d = state.data;
  useEffect(() => { if (d && text === null) setText(d.text); }, [d, text]);
  if (!d || text === null) return <Screen><Title>Assistant</Title><Waiting {...state} /></Screen>;
  const send = async (path, options, done) => {
    setBusy(true);
    try { await api(path, options); await state.reload(); if (done) notify(done); } catch (e) { notify(errorText(e.code)); }
    setBusy(false); setAsking(false);
  };
  const changed = text.trim() !== d.text;
  return (
    <Screen>
      <Card style={{ borderColor: d.on && d.matches ? C.lime : C.border }}>
        <Row>
          <T style={{ fontSize: 30 }}>🤖</T>
          <View style={{ flex: 1, gap: 2 }}><T style={{ fontWeight: '800', fontSize: 17 }}>{!d.on ? 'Your assistant is resting' : !d.matches ? 'No matches left' : d.rules.length ? 'Your assistant is ready' : 'Write your first order'}</T><Muted>Helps in {d.matches} more {d.matches === 1 ? 'match' : 'matches'}</Muted></View>
        </Row>
        <Muted>Write what you want in English. One order per line. The assistant follows them in every match, also when you are away.</Muted>
      </Card>
      <TextInput accessibilityLabel="Your orders" value={text} onChangeText={setText} multiline maxLength={600} placeholder={EXAMPLES[0]} placeholderTextColor={C.muted}
        style={{ minHeight: 130, borderWidth: 1, borderColor: changed ? C.violetSoft : C.border, borderRadius: 12, padding: 12, color: C.white, backgroundColor: C.charcoal, fontSize: 15, lineHeight: 22, textAlignVertical: 'top' }} />
      <Button label={busy ? 'READING…' : 'SAVE AND CHECK'} disabled={busy || !changed} onPress={() => send('/assistant', { method: 'PUT', body: { text } }, 'Orders saved.')} />
      {d.rules.length ? <Title>What I will do</Title> : null}
      {d.rules.map((r, i) => <Card key={i} style={{ borderColor: C.lime }}><Row><T style={{ color: C.lime, fontWeight: '800' }}>✓</T><T style={{ flex: 1, lineHeight: 21 }}>{r.text}</T></Row></Card>)}
      {d.unread.map((u, i) => <Card key={i} style={{ borderColor: C.red }}><T style={{ fontWeight: '600' }}>“{u.text}”</T><Muted>{u.why === 'UNKNOWN_SHAPE' ? `I do not know the shape ${u.shape}.` : WHY[u.why]} Please write it another way.</Muted></Card>)}
      <Title>Examples</Title>
      {EXAMPLES.map((e) => <Button key={e} label={e} kind="quiet" disabled={text.length + e.length > 598 || text.includes(e)} onPress={() => setText(text.trim() ? `${text.trim()}\n${e}` : e)} />)}
      <Muted>I understand: the score, the minute, red cards and the other team’s shape. I can change shape, strategy, pressing, pace and tired players, and talk to the team. I can also tell one line or one player to press, take risks or play safe{d.example ? `, for example: ${d.example} press` : ''}.</Muted>
      <Card>
        <Row><T style={{ flex: 1, fontWeight: '700' }}>{d.pack.matches} more matches</T><T style={{ color: '#67E8F9', fontWeight: '800' }}>💎 {d.pack.diamonds}</T></Row>
        <Muted>You have {d.diamonds} diamonds.</Muted>
        {asking ? <Button label="CANCEL" kind="quiet" onPress={() => setAsking(false)} /> : null}
        <Button label={asking ? `YES, SPEND ${d.pack.diamonds} DIAMONDS` : 'ADD MATCHES'} disabled={busy || d.diamonds < d.pack.diamonds} reason={d.diamonds < d.pack.diamonds ? 'Not enough diamonds.' : null} onPress={() => (asking ? send('/assistant/matches', { method: 'POST' }, 'Matches added.') : setAsking(true))} />
      </Card>
      <Button label={d.on ? 'LET THE ASSISTANT REST' : 'WAKE THE ASSISTANT'} kind="quiet" disabled={busy} onPress={() => send('/assistant', { method: 'PUT', body: { on: !d.on } })} />
    </Screen>
  );
}
