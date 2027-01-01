import { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { commentary } from '../commentary';
import { clockText } from '../liveState';
import { liveNumbers, momentumNow, timelineMarks } from '../matchView';
import { loadChoice, saveChoice } from '../storage';
import { C } from '../theme';
import { Row, T } from '../ui';
import ClassicPitch from './ClassicPitch';
import MatchPitch from './MatchPitch';

const HOME = C.lime, AWAY = C.violetSoft;

// Goals, cards and checks over the line of the match
export function Timeline({ state }) {
  const minute = state.minute ?? 0, marks = timelineMarks(state.events, minute), end = Math.max(90, minute);
  return (
    <View style={{ height: 22, justifyContent: 'center' }} accessibilityLabel="What happened in the match so far">
      <View style={{ height: 3, borderRadius: 2, backgroundColor: C.border }}><View style={{ height: 3, borderRadius: 2, width: `${Math.min(100, minute / end * 100)}%`, backgroundColor: C.muted }} /></View>
      <View style={{ position: 'absolute', left: `${45 / end * 100}%`, width: 1, height: 9, backgroundColor: C.line }} />
      {marks.map((m) => <View key={m.seq} style={{ position: 'absolute', left: `${Math.min(97, m.at)}%`, top: m.side === 'away' ? 12 : 0 }}><T style={{ fontSize: m.mark === 'VAR' ? 6 : 8, lineHeight: 10, fontWeight: '900', color: m.mark === 'VAR' ? '#38BDF8' : m.side === 'away' ? AWAY : HOME }}>{m.mark}</T></View>)}
    </View>
  );
}

export function MomentumBar({ state }) {
  const home = momentumNow(state.dataHub, state.minute ?? 0);
  return (
    <View style={{ gap: 2 }} accessibilityLabel={`Last five minutes: home ${home} percent`}>
      <View style={{ flexDirection: 'row', height: 6, borderRadius: 3, overflow: 'hidden', gap: 2 }}><View style={{ width: `${Math.max(3, Math.min(97, home))}%`, backgroundColor: HOME }} /><View style={{ flex: 1, backgroundColor: AWAY }} /></View>
      <T style={{ fontSize: 9, color: C.muted, textAlign: 'center' }}>LAST 5 MINUTES</T>
    </View>
  );
}

export function LiveNumbers({ state, big = false }) {
  const lines = liveNumbers(state.dataHub);
  return lines.map(([name, home, away]) => (
    <Row key={name} style={{ minHeight: big ? 24 : 18 }}>
      <T style={{ width: big ? 62 : 38, fontWeight: '800', fontSize: big ? 15 : 12, color: HOME }}>{home}</T><T numberOfLines={1} style={{ flex: 1, textAlign: 'center', fontSize: big ? 12 : 10, color: '#D4D4D8' }}>{name}</T><T style={{ width: big ? 62 : 38, textAlign: 'right', fontWeight: '800', fontSize: big ? 15 : 12, color: AWAY }}>{away}</T>
    </Row>
  ));
}

// The quiet part: the pitch goes dark and the numbers run until something happens
function Quiet({ state }) {
  const line = commentary(state)[0];
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(5,8,10,0.95)', zIndex: 500, justifyContent: 'center', paddingHorizontal: 22, gap: 6 }]}>
      <LiveNumbers state={state} big />
      {line ? <T style={{ textAlign: 'center', fontSize: 12, color: C.white }} numberOfLines={2}>{line.minute}' {line.text}</T> : null}
    </View>
  );
}

const Choice = ({ label, onPress, help, on }) => (
  <Pressable accessibilityRole="button" accessibilityLabel={help} onPress={onPress} style={[s.choice, on && { borderColor: C.lime }]}><T style={{ fontSize: 11, fontWeight: '800', color: on ? C.lime : C.white }}>{label}</T></Pressable>
);

// Chooses how the match is drawn: the plain view with the whole pitch, or close to the players.
// The plain view can also fill the screen, lying on its side.
export default function MatchStage({ state, tools = null, tester = false, onDebug, onOpen, onFoe, marks, ...rest }) {
  const [view, setView] = useState('PLAIN'), [full, setFull] = useState(false), [zoom, setZoom] = useState(false), [test, setTest] = useState(false);
  const screen = useWindowDimensions();
  useEffect(() => { loadChoice('fomo.view').then((x) => { if (x) setView(x); }); loadChoice('fomo.zoom').then((x) => setZoom(x === 'on')); }, []);
  const change = (to) => { setView(to); saveChoice('fomo.view', to); };
  const plain = { ...rest, state, zoom, test, marks, onFoe };
  const quiet = state.frame?.fast && !state.over ? <Quiet state={state} /> : null;
  const wide = Math.max(screen.width, screen.height), tall = Math.min(screen.width, screen.height), lying = screen.width > screen.height;
  const panel = Math.min(210, wide * 0.25);
  const lines = full ? commentary(state).slice(0, 5) : [];
  return (
    <>
      {view === 'CLOSE' ? <MatchPitch {...rest} state={state}>{quiet}{rest.children}</MatchPitch> : full ? <View style={{ height: 120 }} /> : <View style={{ marginHorizontal: -14 }}><ClassicPitch {...plain}>{quiet}{rest.children}</ClassicPitch></View>}
      <Row style={{ flexWrap: 'wrap', gap: 6 }}>
        <Choice label={view === 'CLOSE' ? 'WHOLE PITCH' : 'CLOSE-UP'} help="Change how the match is drawn" onPress={() => change(view === 'CLOSE' ? 'PLAIN' : 'CLOSE')} />
        {view === 'CLOSE' ? null : <><Choice label="FULL SCREEN" help="Fill the screen with the pitch" onPress={() => setFull(true)} /><Choice label="ZOOM" on={zoom} help="Zoom in a little near goal" onPress={() => { setZoom(!zoom); saveChoice('fomo.zoom', zoom ? 'off' : 'on'); }} /></>}
        {tools}
        {tester && view !== 'CLOSE' ? <Choice label="TEST" on={test} help="Show what the engine is doing" onPress={() => { setTest(!test); onDebug?.(!test); }} /> : null}
      </Row>
      <Modal visible={full} animationType="fade" onRequestClose={() => setFull(false)}>
        <View style={{ flex: 1, backgroundColor: C.black, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
          <View style={{ width: wide, height: tall, flexDirection: 'row', gap: 10, padding: 8, paddingLeft: lying ? 8 : 34, transform: lying ? [] : [{ rotate: '90deg' }] }}>
            <View style={{ flex: 1, justifyContent: 'center' }}>{full ? <ClassicPitch {...plain} height={tall - 16} room={wide - panel - 18 - (lying ? 8 : 34)}>{quiet}</ClassicPitch> : null}</View>
            <View style={{ width: panel, gap: 6 }}>
              <Choice label="CLOSE" help="Back to the match page" onPress={() => setFull(false)} />
              <Row><T style={{ flex: 1, fontSize: 11, fontWeight: '700' }} numberOfLines={1}>{state.clubs.home}</T><T style={{ flex: 1, fontSize: 11, fontWeight: '700', textAlign: 'right' }} numberOfLines={1}>{state.clubs.away}</T></Row>
              <T style={{ textAlign: 'center', fontSize: 26, lineHeight: 30, fontWeight: '900' }}>{state.score.home} - {state.score.away}</T>
              <T style={{ textAlign: 'center', fontSize: 11, color: C.muted }}>{clockText(state.phase, state.minute)}</T>
              <Timeline state={state} /><MomentumBar state={state} />
              {state.frame?.fast ? null : <LiveNumbers state={state} />}
              <View style={{ flex: 1, overflow: 'hidden', gap: 3 }}>{lines.map((x, i) => <T key={x.key} style={{ fontSize: 11, color: i ? '#A1A1AA' : C.white }}>{x.minute}' {x.text}</T>)}</View>
              {onOpen ? <Row style={{ gap: 6 }}>{[['SUBS', 'SUBS'], ['TACTICS', 'TACTICS']].map(([id, name]) => <View key={id} style={{ flex: 1 }}><Choice label={name} help={name} onPress={() => { setFull(false); onOpen(id); }} /></View>)}</Row> : null}
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
}

const s = StyleSheet.create({
  choice: { minHeight: 34, paddingHorizontal: 11, borderRadius: 9, borderWidth: 1, borderColor: C.violet, backgroundColor: C.charcoal, alignItems: 'center', justifyContent: 'center' },
});
