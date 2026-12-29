import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useApp, useLoad, useNow } from '../context';
import { countdown, errorText, when } from '../format';
import { C } from '../theme';
import { Button, Card, Empty, Muted, Row, Screen, T, Title, Waiting } from '../ui';

const heading = { fontWeight: '700', fontSize: 14 };

export function Meter({ value, color = C.lime }) {
  return (
    <View style={{ height: 8, borderRadius: 4, backgroundColor: C.border, overflow: 'hidden' }}>
      <View style={{ height: 8, width: `${value}%`, backgroundColor: color }} />
    </View>
  );
}

function Part({ name, value, help }) {
  return (
    <View style={{ gap: 5 }}>
      <Row style={{ justifyContent: 'space-between' }}><T style={{ fontWeight: '600' }}>{name}</T><T style={{ fontWeight: '700' }}>{value}/100</T></Row>
      <Meter value={value} />
      <Muted>{help}</Muted>
    </View>
  );
}

function Report({ fixture, report, reload }) {
  const { api, notify, go } = useApp();
  const now = useNow();
  const [busy, setBusy] = useState(false);
  const left = report.finishesAtUtc ? new Date(report.finishesAtUtc) - now : 0;
  const due = report.status === 'WORKING' && left <= 0;
  useEffect(() => { if (due) reload(); }, [due]); // eslint-disable-line react-hooks/exhaustive-deps
  const scout = async () => {
    setBusy(true);
    try {
      await api('/preparation/scout', { body: { fixtureId: fixture.id } });
      await reload();
    } catch (e) {
      notify(errorText(e.code));
    } finally {
      setBusy(false);
    }
  };
  if (report.status === 'NONE') {
    const late = new Date(fixture.kickoffUtc) - now < report.minutes * 60000;
    return (
      <Card style={{ borderColor: C.violet }}>
        <T style={heading}>Scout report</T>
        <Muted>Your scout watches {fixture.opponent} and tells you where they are weak. Ready in {report.minutes} minutes.</Muted>
        <Button label={busy ? 'SENDING…' : 'SCOUT OPPONENT'} disabled={busy || late || !report.possible} onPress={scout}
          reason={!report.possible ? 'You have no scout.' : late ? 'Too close to kick-off.' : null} />
      </Card>
    );
  }
  if (report.status === 'WORKING') {
    return <Card style={{ borderColor: C.violet }}><T style={heading}>Scout report</T><Muted>Your scout is watching them. Ready in {countdown(left)}.</Muted></Card>;
  }
  return (
    <Card style={{ borderColor: C.lime, gap: 12 }}>
      <View style={{ gap: 3 }}><T style={heading}>Scout report</T>{report.summary ? <Muted>They play {report.summary}</Muted> : <Muted>They cannot field a full team right now.</Muted>}</View>
      {report.hints.map((h) => (
        <View key={h.id} style={{ gap: 3, borderLeftWidth: 3, borderLeftColor: C.violet, paddingLeft: 10 }}>
          <T style={{ fontWeight: '600' }}>{h.text}</T>
          <T style={{ color: C.lime, fontSize: 13 }}>{h.advice}</T>
        </View>
      ))}
      {report.lockedHints ? <Muted>🔒 {report.lockedHints} more {report.lockedHints === 1 ? 'hint' : 'hints'}. Upgrade Watchlist in Talents to see {report.lockedHints === 1 ? 'it' : 'them'}.</Muted> : null}
      <Button label="OPEN TACTICS" onPress={() => go('squad', { tab: 'tactics' })} />
    </Card>
  );
}

export default function MatchPrep({ fixtureId }) {
  const { api, go, notify } = useApp();
  const [starting, setStarting] = useState(false);
  const state = useLoad(fixtureId ? `/preparation?fixture=${fixtureId}` : '/preparation', 30000);
  const now = useNow();
  if (!state.data) return <Screen><Waiting {...state} /></Screen>;
  const { fixture, readiness, report, lineupReady, tired = [] } = state.data;
  if (!fixture) return <Screen><Empty>No match to prepare for. Send a challenge under Matches to play now.</Empty></Screen>;
  const left = new Date(fixture.kickoffUtc) - now;
  const begin = async () => {
    setStarting(true);
    try {
      await api(`/friendlies/${fixture.friendlyId}/start`, { method: 'POST' });
      go('live', { fixtureId: fixture.id, back: 'matches', tab: 'friendly' });
    } catch (e) { notify(errorText(e.code)); setStarting(false); }
  };
  return (
    <Screen>
      <Title>{fixture.home ? 'Home' : 'Away'} v {fixture.opponent}</Title>
      <Muted>{fixture.competition.replace(/_/g, ' ')} · {when(fixture.kickoffUtc, now)}{left > 0 ? ` · starts in ${countdown(left)}` : ''}</Muted>
      {fixture.isBot && fixture.friendlyId ? (
        <>
          <Button label={starting ? 'STARTING…' : 'NEXT · START MATCH'} disabled={starting || !lineupReady} onPress={begin} />
          <Button label="CHANGE TACTICS" kind="quiet" onPress={() => go('squad', { tab: 'tactics' })} />
        </>
      ) : !fixture.isBot && left > 0 ? <Muted>Your opponent is a real manager. Use this time to set your tactics: the match starts by itself.</Muted> : null}
      {state.data.rivalry?.played ? (
        <Card style={state.data.rivalry.derby && { borderColor: '#FACC15' }}>
          <T style={{ fontWeight: '800', color: state.data.rivalry.derby ? '#FACC15' : C.white }}>{state.data.rivalry.derby ? '🔥 DERBY' : 'You have met before'}</T>
          <T>{state.data.rivalry.won} won · {state.data.rivalry.drawn} drawn · {state.data.rivalry.lost} lost · goals {state.data.rivalry.goalsFor}-{state.data.rivalry.goalsAgainst}</T>
          {state.data.rivalry.derby ? <Muted>{fixture.competition === 'FRIENDLY' ? 'Only pride is at stake in a friendly.' : 'Twice the new fans for both clubs, and extra reputation for the winner.'}</Muted> : null}
        </Card>
      ) : null}
      {state.data.weather ? <Card><Row><T style={{ fontSize: 24 }}>{state.data.weather.icon}</T><View style={{ flex: 1, gap: 2 }}><T style={{ fontWeight: '700' }}>{state.data.weather.name}</T><Muted>{state.data.weather.text}</Muted></View></Row></Card> : null}
      <Card style={{ gap: 14 }}>
        <Row>
          <View style={{ flex: 1, gap: 2 }}><T style={{ fontWeight: '700', fontSize: 16 }}>Match readiness</T><Muted>Your players get +{readiness.bonusPct}% in this match, out of +{readiness.maxBonusPct}%.</Muted></View>
          <T style={{ fontSize: 30, fontWeight: '800', color: C.lime }}>{readiness.score}%</T>
        </Row>
        <Meter value={readiness.score} />
        <Part name="Opponent report" value={readiness.report} help={readiness.report ? 'Your scout’s report is in.' : 'Scout the opponent to fill this.'} />
        <Part name="Team chemistry" value={readiness.chemistry} help="Grows when the same players play next to each other." />
      </Card>
      {lineupReady ? null : <Card style={{ borderColor: C.red }}><T style={{ color: C.redSoft }}>You do not have eleven available players with a goalkeeper.</T></Card>}
      {tired.length ? (
        <Card style={{ borderColor: '#FACC15' }}>
          <T style={heading}>Tired starters</T>
          {tired.slice(0, 5).map((p) => <Row key={p.id}><T style={{ width: 30, fontWeight: '700', fontSize: 12 }}>{p.position}</T><T style={{ flex: 1 }} numberOfLines={1}>{p.name}</T><T style={{ color: '#FACC15', fontWeight: '700' }}>⚡ {p.energy}%</T></Row>)}
          <Muted>{tired.length > 5 ? `And ${tired.length - 5} more. ` : ''}Tired players start the match weaker. Rest them, or play someone fresh.</Muted>
        </Card>
      ) : null}
      <Report fixture={fixture} report={report} reload={state.reload} />
    </Screen>
  );
}
