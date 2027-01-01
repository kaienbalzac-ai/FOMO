import { useEffect, useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useApp, useLoad } from '../context';
import { crowdMood } from '../ground';
import { clockText } from '../liveState';
import { moments, openReplay, replayState } from '../replay';
import { C } from '../theme';
import { Button, Card, Muted, Row, Screen, T, Waiting } from '../ui';
import { useMatchSounds } from '../useMatchSounds';
import { songNow, walkout } from '../walkout';
import { Commentary } from './Live';
import CoinToss from './CoinToss';
import { castOf } from '../story';
import MatchStage, { Timeline } from './MatchStage';
import VarScreen from './VarScreen';

const SPEEDS = [1, 2, 4];

function Player({ data }) {
  const { api } = useApp();
  const match = useMemo(() => openReplay(data), [data]);
  const [at, setAt] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(1);
  const [wide, setWide] = useState(1);
  const last = match.frames.length - 1, ms = 1000 / match.framesPerSecond;
  useEffect(() => {
    if (!playing || at >= last) return undefined;
    const timer = setTimeout(() => setAt((n) => Math.min(last, n + speed)), ms);
    return () => clearTimeout(timer);
  }, [at, playing, speed, last, ms]);
  const state = useMemo(() => replayState(match, at), [match, at]);
  const sound = useMatchSounds(state, api);
  const numbers = useMemo(() => new Map([...match.lineups.home, ...match.lineups.away].map((p) => [p.id, p.number])), [match]);
  const people = useMemo(() => castOf(match.lineups), [match]);
  const jump = (frame) => { setAt(Math.min(last, Math.max(0, frame))); setPlaying(true); };
  const mine = match.yourSide ?? 'home', entering = songNow(state.frame);
  return (
    <>
      <Row style={{ justifyContent: 'center' }}>
        <View style={{ backgroundColor: C.violet, borderRadius: 999, paddingVertical: 5, paddingHorizontal: 12 }}><T style={{ fontSize: 12, fontWeight: '600' }}>FULL MATCH REPLAY</T></View>
        {sound ? <Pressable accessibilityRole="button" accessibilityLabel={sound[0] ? 'Turn match sound off' : 'Turn match sound on'} onPress={sound[1]} style={{ position: 'absolute', right: 0, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}><T style={{ fontSize: 20 }}>{sound[0] ? '🔊' : '🔇'}</T></Pressable> : null}
      </Row>
      <Row>
        <T style={{ flex: 1, fontSize: 13, fontWeight: '600' }} numberOfLines={2}>{match.clubs.home}</T>
        <T style={{ fontSize: 38, fontWeight: '700' }}>{state.score.home} - {state.score.away}</T>
        <T style={{ flex: 1, fontSize: 13, fontWeight: '600', textAlign: 'right' }} numberOfLines={2}>{match.clubs.away}</T>
      </Row>
      <T style={{ textAlign: 'center', color: C.muted }}>{entering ? `♪ ${match.clubs[entering.side]}` : clockText(state.phase, state.minute)}</T>
      {state.over && match.penalties ? <Muted style={{ textAlign: 'center' }}>Penalties {match.penalties.home} - {match.penalties.away}</Muted> : null}
      <Timeline state={state} />
      <MatchStage state={state} people={people} events={state.events} frame={walkout(state.frame)} mine={mine} ms={ms} ground={match.ground} mood={crowdMood(state.frame, state.events)} numbers={numbers} goals={state.score.home + state.score.away} weather={match.weather}><CoinToss frame={state.frame} events={state.events} clubs={match.clubs} /><VarScreen state={state} mine={mine} /></MatchStage>
      <Pressable accessibilityRole="adjustable" accessibilityLabel="Match time" onLayout={(e) => setWide(e.nativeEvent.layout.width)}
        onPress={(e) => jump(Math.round(e.nativeEvent.locationX / wide * last))} style={{ height: 32, justifyContent: 'center' }}>
        <View pointerEvents="none" style={{ height: 8, borderRadius: 4, backgroundColor: C.border, overflow: 'hidden' }}><View style={{ height: 8, width: `${at / last * 100}%`, backgroundColor: C.lime }} /></View>
      </Pressable>
      <Row>
        <View style={{ width: 62 }}><Button label="−10s" kind="quiet" onPress={() => jump(at - 10 * match.framesPerSecond)} /></View>
        <View style={{ flex: 1 }}><Button label={at >= last ? 'WATCH AGAIN' : playing ? 'PAUSE' : 'PLAY'} onPress={() => (at >= last ? jump(0) : setPlaying(!playing))} /></View>
        <View style={{ width: 62 }}><Button label="+10s" kind="quiet" onPress={() => jump(at + 10 * match.framesPerSecond)} /></View>
        <View style={{ width: 52 }}><Button label={`${speed}×`} kind="quiet" onPress={() => setSpeed(SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length])} /></View>
      </Row>
      <Card style={{ gap: 6 }}>
        <Muted>JUMP TO</Muted>
        <Row style={{ flexWrap: 'wrap', gap: 6 }}>
          {moments(match).map((m) => (
            <Pressable key={m.key} accessibilityRole="button" onPress={() => jump(m.frame)} style={{ minHeight: 40, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, borderColor: !m.side ? C.line : m.side === mine ? C.lime : C.violetSoft, justifyContent: 'center' }}>
              <T style={{ fontSize: 13, fontWeight: '600' }}>{m.minute}' {m.mark}</T>
            </Pressable>
          ))}
        </Row>
      </Card>
      <Commentary state={state} />
    </>
  );
}

export default function Replay({ fixtureId }) {
  const state = useLoad(`/matches/${fixtureId}/replay`);
  return <Screen>{state.data ? <Player data={state.data} /> : <Waiting {...state} />}</Screen>;
}
