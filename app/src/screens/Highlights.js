import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLoad } from '../context';
import { caption, clipFrame, decided } from '../highlights';
import { C } from '../theme';
import { Button, Card, Muted, Row, T, Waiting } from '../ui';
import { castOf } from '../story';
import MatchPitch from './MatchPitch';

const PAUSE_MS = 1800; // the end of a clip stays on screen before the next one

function Player({ data }) {
  const { clips, clubs, yourSide, framesPerSecond } = data;
  const [at, setAt] = useState({ clip: 0, frame: 0 });
  const [playing, setPlaying] = useState(true);
  const [fast, setFast] = useState(false);
  const clip = clips[at.clip];
  const ms = 1000 / framesPerSecond / (fast ? 2 : 1);
  const ended = at.frame >= clip.frames.length - 1;
  const known = decided(clip, at.frame);
  const finished = ended && at.clip === clips.length - 1;
  useEffect(() => {
    if (!playing || finished) return undefined;
    const timer = setTimeout(() => setAt((old) => (ended ? { clip: old.clip + 1, frame: 0 } : { ...old, frame: old.frame + 1 })), ended ? PAUSE_MS : ms);
    return () => clearTimeout(timer);
  }, [at, playing, ms, ended, finished]);
  const people = new Map([...data.lineups.home, ...data.lineups.away].map((p) => [p.id, p.name]));
  const cast = castOf(data.lineups);
  const name = (id) => people.get(id) ?? 'A player';
  const text = caption(clip, name, clubs[clip.side]);
  // The goal itself is a surprise until the ball is in
  const before = clip.result === 'GOAL' && !known ? { ...clip.score, [clip.side]: clip.score[clip.side] - 1 } : clip.score;
  const open = (i) => { setAt({ clip: i, frame: 0 }); setPlaying(true); };
  return (
    <>
      <Row>
        <T style={s.club} numberOfLines={2}>{clubs.home}</T>
        <T style={{ fontSize: 34, fontWeight: '700' }}>{before.home} - {before.away}</T>
        <T style={[s.club, { textAlign: 'right' }]} numberOfLines={2}>{clubs.away}</T>
      </Row>
      <MatchPitch people={cast} key={at.clip} frame={clipFrame(clip, at.frame)} mine={yourSide} ms={ms} star={clip.playerId} ground={data.ground} mood={known && clip.result === 'GOAL' ? 2 : 1} goals={known && clip.result === 'GOAL' ? 1 : 0} />
      <View style={{ minHeight: 46, alignItems: 'center', justifyContent: 'center' }} accessibilityLiveRegion="polite">
        <T style={{ fontSize: 17, fontWeight: '800', color: known && clip.result === 'GOAL' ? '#FACC15' : C.white }}>{known ? text.title : `${clip.minute}'  ${name(clip.playerId)}`}</T>
        <Muted>{known ? text.detail : clubs[clip.side]}</Muted>
      </View>
      <Row>
        <View style={{ flex: 1 }}><Button label={finished ? 'WATCH AGAIN' : playing ? 'PAUSE' : 'PLAY'} onPress={() => (finished ? open(0) : setPlaying(!playing))} /></View>
        <View style={{ width: 96 }}><Button label={fast ? 'SPEED 2×' : 'SPEED 1×'} kind="quiet" onPress={() => setFast(!fast)} /></View>
      </Row>
      <Card style={{ gap: 0 }}>
        {clips.map((c, i) => (
          <Pressable key={`${c.minute}-${c.playerId}-${i}`} accessibilityRole="button" accessibilityState={{ selected: i === at.clip }} onPress={() => open(i)} style={[s.clip, i === at.clip && s.clipOn]}>
            <T style={{ width: 36, color: C.muted }}>{c.minute}'</T>
            <T style={{ width: 24 }}>{c.result === 'GOAL' ? '⚽' : '·'}</T>
            <T style={{ flex: 1, fontWeight: c.result === 'GOAL' ? '700' : '400' }} numberOfLines={1}>{name(c.playerId)}</T>
            <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: c.side === yourSide ? C.lime : C.violetSoft }} />
          </Pressable>
        ))}
      </Card>
    </>
  );
}

export default function Highlights({ fixtureId, onClose }) {
  const state = useLoad(`/matches/${fixtureId}/highlights`);
  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={{ flex: 1, backgroundColor: C.black }}>
        <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }}>
          <Pressable accessibilityRole="button" onPress={onClose} style={{ minHeight: 44, justifyContent: 'center' }}><T style={{ color: C.lime, fontWeight: '700' }}>‹ Report</T></Pressable>
          {!state.data ? <Waiting {...state} /> : state.data.clips.length ? <Player data={state.data} /> : <Card><Muted>No shots in this match, so there is nothing to show.</Muted></Card>}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

const s = StyleSheet.create({
  club: { flex: 1, fontSize: 13, fontWeight: '600' },
  clip: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8, borderBottomWidth: 1, borderBottomColor: C.border },
  clipOn: { backgroundColor: '#2B1B4D', borderRadius: 8 },
});
