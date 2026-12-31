import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useApp, useLoad, useNow } from '../context';
import { countdown, errorText, localKickoff, when } from '../format';
import { C } from '../theme';
import { Button, Card, Empty, Field, Muted, Row, Screen, T, Tabs, Waiting } from '../ui';
import { SavedReport } from './MatchReport';
import Ranked from './Ranked';

const DAYS = [['asap', 'ASAP'], ['0', 'TODAY'], ['1', 'TMRW'], ['2', '+2 D'], ['3', '+3 D'], ['7', '+7 D']];
const label = { fontWeight: '600' };

function LiveList() {
  const { go } = useApp();
  const now = useNow();
  const state = useLoad('/fixtures', 10000); // so WATCH LIVE appears soon after kickoff
  if (!state.data) return <Waiting {...state} />;
  const { fixtures } = state.data;
  if (!fixtures.length) return <Empty>No scheduled matches. Find a match under RANKED, or play a friendly.</Empty>;
  return fixtures.map((f) => {
    const live = f.status === 'LIVE';
    const left = new Date(f.kickoff_utc) - now;
    return (
      <Card key={f.id} style={live && { borderColor: C.red }}>
        <Muted>{f.competition.replace(/_/g, ' ')} · {f.side.toUpperCase()}</Muted>
        <T style={label}>{f.home} v {f.away}</T>
        {live ? <Button label="WATCH LIVE" onPress={() => go('live', { fixtureId: String(f.id), tab: 'live' })} />
          : <Muted>{when(f.kickoff_utc, now)} · {left > 0 ? `starts in ${countdown(left)}` : 'kicking off'}</Muted>}
        {!live && left > 0 ? <Button label="PREPARE" kind="quiet" onPress={() => go('prep', { fixtureId: String(f.id), tab: 'live' })} /> : null}
      </Card>
    );
  });
}

// Day and time in the phone's own time zone; ASAP sends no time
function KickoffForm({ submitLabel, delay, busy, onSubmit, onClose }) {
  const [day, setDay] = useState('asap');
  const [time, setTime] = useState('20:00');
  const [problem, setProblem] = useState(null);
  const submit = () => {
    if (day === 'asap') return onSubmit(null);
    const kickoff = localKickoff(Number(day), time);
    if (!kickoff) return setProblem('Enter the time as HH:MM, for example 20:30.');
    if (new Date(kickoff) <= new Date()) return setProblem(errorText('KICKOFF_IN_PAST'));
    setProblem(null);
    return onSubmit(kickoff);
  };
  return (
    <>
      <T style={label}>Kickoff</T>
      <Tabs small value={day} onChange={(value) => { setDay(value); setProblem(null); }} items={DAYS} />
      {day === 'asap' ? <Muted>Starts {delay} minutes after it is accepted.</Muted>
        : <Field label="Time" hint="Your local time, 24-hour" value={time} onChangeText={setTime} placeholder="20:30" maxLength={5} />}
      {problem ? <T style={{ color: C.redSoft }}>{problem}</T> : null}
      <Button label={busy ? 'SENDING…' : submitLabel} disabled={busy} onPress={submit} />
      <Button label="CLOSE" kind="quiet" onPress={onClose} />
    </>
  );
}

function Challenge({ delay, onDone }) {
  const { api, go, notify } = useApp();
  const [text, setText] = useState('');
  const [search, setSearch] = useState('');
  const [club, setClub] = useState(null);
  const [busy, setBusy] = useState(false);
  const found = useLoad(`/friendlies/opponents?search=${encodeURIComponent(search)}`);

  useEffect(() => { // one request when typing pauses, not one per letter
    const timer = setTimeout(() => setSearch(text.trim()), 300);
    return () => clearTimeout(timer);
  }, [text]);

  const send = async (kickoffUtc) => {
    setBusy(true);
    try {
      const r = await api('/friendlies/challenges', { body: { opponentClubId: club.clubId, kickoffUtc } });
      if (r.status === 'SCHEDULED' && !kickoffUtc) return go('prep', { fixtureId: r.fixtureId, back: 'matches', tab: 'friendly' });
      notify(r.status === 'SCHEDULED' ? `${club.name} accepted.` : `Challenge sent to ${club.name}.`);
      return onDone();
    } catch (e) {
      notify(errorText(e.code));
      return setBusy(false);
    }
  };

  if (club) {
    return (
      <Card style={{ borderColor: C.violet }}>
        <T style={label}>Challenge {club.name}</T>
        <KickoffForm submitLabel="SEND CHALLENGE" delay={delay} busy={busy} onSubmit={send} onClose={() => setClub(null)} />
      </Card>
    );
  }
  return (
    <Card style={{ borderColor: C.violet }}>
      <Field label="Choose an opponent" placeholder="Search by club name" value={text} onChangeText={setText} />
      {!found.data ? <Waiting {...found} /> : found.data.opponents.length ? found.data.opponents.map((o) => (
        <Pressable key={o.clubId} accessibilityRole="button" onPress={() => setClub(o)}
          style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8, borderBottomWidth: 1, borderBottomColor: C.border }}>
          <T style={{ flex: 1 }} numberOfLines={2}>{o.name}</T>
          <Muted>{o.isBot ? 'Bot' : 'Manager'} · {o.division.replace('DIV_', '')}</Muted>
        </Pressable>
      )) : <Muted>No club matches that name.</Muted>}
      <Button label="CLOSE" kind="quiet" onPress={onDone} />
    </Card>
  );
}

const BADGE = { PENDING: ['WAITING', C.violetSoft], DECLINED: ['DECLINED', C.redSoft], SCHEDULED: ['AGREED', C.lime], COMPLETED: ['FULL TIME', C.muted] };

function Friendly({ f, delay, reload }) {
  const { api, go, notify } = useApp();
  const [editing, setEditing] = useState(false);
  const [report, setReport] = useState(false);
  const [busy, setBusy] = useState(false);
  const act = async (action, body, done) => {
    setBusy(true);
    try {
      await api(`/friendlies/${f.id}/${action}`, { method: 'POST', body });
      notify(done);
      setEditing(false);
    } catch (e) {
      notify(errorText(e.code));
    }
    await reload();
    setBusy(false);
  };
  const live = f.fixtureStatus === 'LIVE';
  const [badge, color] = live ? ['LIVE', C.redSoft] : f.awaitingYou ? ['NEW', C.lime] : BADGE[f.status];
  const open = !live && (f.status === 'PENDING' || f.status === 'SCHEDULED');
  return (
    <Card style={f.awaitingYou && { borderColor: C.lime }}>
      <Row>
        <T style={[label, { flex: 1 }]} numberOfLines={2}>{f.side === 'home' ? 'Home' : 'Away'} v {f.opponent.name}</T>
        {f.score ? <T style={{ fontWeight: '700' }}>{f.score.home} - {f.score.away}</T> : null}
        <T style={{ color, fontSize: 11, fontWeight: '700' }}>{badge}</T>
      </Row>
      <Muted>{f.kickoffUtc ? when(f.kickoffUtc) : `Kickoff ${delay} minutes after it is accepted`}</Muted>
      {live ? <Button label="WATCH LIVE" onPress={() => go('live', { fixtureId: f.fixtureId, tab: 'friendly' })} /> : null}
      {f.status === 'COMPLETED' ? <Button label="MATCH REPORT" kind="quiet" onPress={() => setReport(true)} /> : null}
      {report ? <SavedReport fixtureId={f.fixtureId} onClose={() => setReport(false)} /> : null}
      {open && editing ? (
        <KickoffForm submitLabel="SEND NEW TIME" delay={delay} busy={busy} onClose={() => setEditing(false)}
          onSubmit={(kickoffUtc) => act('schedule', { kickoffUtc }, f.opponent.isBot ? 'Kickoff changed.' : 'New time sent. The other club must accept it.')} />
      ) : null}
      {open && !editing ? (
        <>
          {f.status === 'SCHEDULED' && f.opponent.isBot ? (
            <>
              <Button label="PLAY" disabled={busy} onPress={() => go('prep', { fixtureId: f.fixtureId, back: 'matches', tab: 'friendly' })} />
              <Button label={busy ? 'PLAYING…' : 'SKIP TO THE RESULT'} kind="quiet" disabled={busy} onPress={() => act('instant', undefined, 'Full time! The match report is ready.')} />
            </>
          ) : f.status === 'SCHEDULED' ? <Button label="PREPARE" onPress={() => go('prep', { fixtureId: f.fixtureId, back: 'matches', tab: 'friendly' })} /> : null}
          {f.awaitingYou ? (
            <Row>
              <View style={{ flex: 1 }}><Button label="ACCEPT" disabled={busy} onPress={() => act('accept', undefined, 'Friendly accepted.')} /></View>
              <View style={{ flex: 1 }}><Button label="DECLINE" kind="quiet" disabled={busy} onPress={() => act('decline', undefined, 'Friendly declined.')} /></View>
            </Row>
          ) : null}
          <Row>
            <View style={{ flex: 1 }}><Button label="CHANGE TIME" kind="quiet" disabled={busy} onPress={() => setEditing(true)} /></View>
            {f.awaitingYou ? null : <View style={{ flex: 1 }}><Button label="CANCEL" kind="quiet" disabled={busy} onPress={() => act('cancel', undefined, 'Friendly cancelled.')} /></View>}
          </Row>
        </>
      ) : null}
    </Card>
  );
}

function Friendlies() {
  const state = useLoad('/friendlies', 10000);
  const { api, go, notify } = useApp();
  const [adding, setAdding] = useState(false);
  const [finding, setFinding] = useState(false);
  const quick = async () => {
    setFinding(true);
    try {
      const f = await api('/friendlies/quick', { method: 'POST' });
      go('prep', { fixtureId: f.fixtureId, back: 'matches', tab: 'friendly' });
    } catch (e) { notify(errorText(e.code)); setFinding(false); }
  };
  if (!state.data) return <Waiting {...state} />;
  const { incoming, outgoing, scheduled, recent, rules } = state.data;
  const delay = rules.instantDelayMinutes;
  const section = (title, list) => (list.length ? (
    <View key={title} style={{ gap: 8 }}>
      <Muted>{title}</Muted>
      {list.map((f) => <Friendly key={f.id} f={f} delay={delay} reload={state.reload} />)}
    </View>
  ) : null);
  return (
    <>
      <Muted>Friendlies pay no CR. The first five a day give you XP, and your players gain experience in every one.</Muted>
      {adding ? <Challenge delay={delay} onDone={() => { setAdding(false); state.reload(); }} />
        : (
          <>
            <Button label={finding ? 'FINDING AN OPPONENT…' : 'QUICK MATCH v BOT'} disabled={finding} onPress={quick} />
            <Button label="CHALLENGE A CLUB" kind="quiet" onPress={() => setAdding(true)} />
          </>
        )}
      {section('CHALLENGES TO YOU', incoming)}
      {section('SENT BY YOU', outgoing)}
      {section('SCHEDULED', scheduled)}
      {section('RECENT FRIENDLIES', recent)}
      {!incoming.length && !outgoing.length && !scheduled.length && !recent.length ? <Empty>No friendlies yet.</Empty> : null}
    </>
  );
}

export default function Matches({ initial = 'live' }) {
  const [tab, setTab] = useState(initial);
  return (
    <Screen>
      <Tabs value={tab} onChange={setTab} items={[['live', 'LIVE'], ['ranked', 'RANKED'], ['friendly', 'FRIENDLY']]} />
      {tab === 'live' ? <LiveList /> : tab === 'ranked' ? <Ranked /> : <Friendlies />}
    </Screen>
  );
}
