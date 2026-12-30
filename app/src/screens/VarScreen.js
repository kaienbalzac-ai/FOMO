import { useEffect, useState } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { varNow, varResult } from '../liveState';
import { C } from '../theme';
import { T } from '../ui';
import { GoalPicture, Title, useLoop, useRun } from './MatchArt';

const BLUE = '#38BDF8', INK = '#0B0B10', GOAL_MS = 1700;
const at = (left, top, width, height, backgroundColor, extra) => ({ position: 'absolute', left, top, width, height, backgroundColor, ...extra });

// The referee draws a screen in the air: he is going to look for himself
function Signal() {
  const run = useLoop(1500), move = (inputRange, outputRange) => run.interpolate({ inputRange, outputRange });
  const line = { borderWidth: 2, borderColor: INK };
  return (
    <View style={{ width: 92, height: 92 }}>
      <Animated.View style={at(10, 6, 72, 46, 'transparent', { borderWidth: 3, borderColor: C.white, borderRadius: 4, opacity: move([0, 0.5, 1], [0.25, 1, 0.25]) })} />
      <View style={at(28, 62, 36, 34, BLUE, { ...line, borderTopLeftRadius: 12, borderTopRightRadius: 12 })} />
      <View style={at(34, 34, 24, 28, '#C98B5E', { ...line, borderRadius: 11, overflow: 'hidden' })}><View style={at(0, 0, 24, 9, '#17120F')} />{[4, 12].map((l) => <View key={l} style={at(l, 13, 3, 4, INK, { borderRadius: 2 })} />)}</View>
      {[-1, 1].map((side) => (
        <Animated.View key={side} style={at(41 + side * 27, 34, 10, 42, BLUE, { ...line, borderRadius: 5, transform: [{ translateX: move([0, 0.25, 0.5, 0.75, 1], [side * -8, side * 6, side * 6, side * -8, side * -8]) }, { translateY: move([0, 0.25, 0.5, 0.75, 1], [-12, -12, 4, 4, -12]) }, { rotate: `${side * -8}deg` }] })}><View style={at(-1, -9, 9, 13, '#C98B5E', { ...line, borderRadius: 5 })} /></Animated.View>
      ))}
    </View>
  );
}

// The frozen moment on the monitor: the real places of the players around the ball
function Still({ frame, side }) {
  const run = useLoop(1900), width = 150, height = 92, k = 4.4;
  const spot = (p) => ({ left: (p.x - frame.ball.x) * k + width / 2, top: (p.y - frame.ball.y) * k + height / 2 });
  return (
    <View style={{ width, height, backgroundColor: '#1D5030', overflow: 'hidden' }}>
      {[0, 2, 4].map((i) => <View key={i} style={at(i * 30, 0, 30, height, '#225C37')} />)}
      {[0, 16.5, 88.5, 105].map((x) => <View key={x} style={at((x - frame.ball.x) * k + width / 2, 0, 1.5, height, 'rgba(255,255,255,0.7)')} />)}
      {frame.players.map((p) => { const { left, top } = spot(p); return left < -9 || left > width + 9 || top < -12 || top > height + 12 ? null : <View key={p.id} style={at(left - 5, top - 9, 10, 15, p.side === side ? C.lime : C.violet, { borderRadius: 5, borderWidth: 1.5, borderColor: INK })} />; })}
      <View style={at(width / 2 - 4, height / 2 - 2, 8, 8, C.white, { borderRadius: 4, borderWidth: 1.5, borderColor: INK })} />
      <View style={at(width / 2 - 17, height / 2 - 17, 34, 34, 'transparent', { borderRadius: 17, borderWidth: 2, borderColor: '#FACC15' })} />
      <Animated.View style={at(0, 0, width, 3, 'rgba(255,255,255,0.45)', { transform: [{ translateY: run.interpolate({ inputRange: [0, 1], outputRange: [0, height] }) }] })} />
      <T style={{ position: 'absolute', left: 5, top: 3, fontSize: 9, fontWeight: '900', color: C.redSoft }}>● REPLAY</T>
    </View>
  );
}

const STAGES = { FACT: ['The VAR looks at every camera', 'He measures it', 'He tells the referee'], MONITOR: ['The VAR looks at every camera', 'He asks the referee to look', 'The referee looks at the screen'] };

function Checking({ now, state, mine }) {
  const [stage, setStage] = useState(0);
  useEffect(() => { const timer = setInterval(() => setStage((n) => Math.min(2, n + 1)), now.ms / 3); return () => clearInterval(timer); }, [now.seq, now.ms]);
  const monitor = now.way === 'MONITOR' && stage > 0;
  return (
    <View style={s.card}>
      <View style={s.top}><View style={s.tag}><T style={s.tagText}>VAR</T></View><T style={{ fontWeight: '900', color: BLUE, flex: 1 }}>{now.asked.toUpperCase()}</T></View>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
        <View style={{ borderWidth: 5, borderColor: '#27272A', borderRadius: 8, overflow: 'hidden' }}><Still frame={state.frame} side={mine} /></View>
        {monitor ? <Signal /> : null}
      </View>
      <T style={{ fontSize: 12, fontWeight: '700', textAlign: 'center' }}>{STAGES[now.way][stage]}</T>
      <View style={{ flexDirection: 'row', gap: 5 }}>{[0, 1, 2].map((i) => <View key={i} style={{ width: 40, height: 5, borderRadius: 3, backgroundColor: i <= stage ? BLUE : C.border }} />)}</View>
    </View>
  );
}

function Result({ result }) {
  const run = useRun(900, result.seq), color = result.overturned && !result.given ? C.redSoft : C.lime, dx = result.line ? (result.overturned ? 1 : -1) * (5 + Math.min(1.3, result.metres) * 28) : 0;
  return (
    <Animated.View style={[s.card, { borderColor: color, transform: [{ scale: run.interpolate({ inputRange: [0, 0.2, 0.35, 1], outputRange: [0.4, 1.12, 1, 1] }) }] }]}>
      <View style={s.top}><View style={s.tag}><T style={s.tagText}>VAR</T></View><T style={{ fontSize: 11, fontWeight: '800', color: C.muted }}>{result.overturned ? 'DECISION CHANGED' : 'DECISION STANDS'}</T></View>
      <Title size={27} color={color}>{result.title}</Title>
      <T style={{ fontSize: 12, fontWeight: '600', textAlign: 'center' }}>{result.text}{result.metres ? ` by ${result.metres.toFixed(2)} m` : ''}</T>
      {result.line ? ( // the last defender's line, and the attacker in front of it or behind it
        <View style={s.grass}>
          {[0, 2, 4, 6].map((i) => <View key={i} style={at(i * 30, 0, 30, 56, '#225C37')} />)}
          <View style={[s.line, { left: '50%', backgroundColor: BLUE }]} /><View style={[s.line, { left: `${50 + dx}%`, backgroundColor: color }]} />
          <View style={[s.man, { left: '50%', marginLeft: -11, top: 7, backgroundColor: C.violet }]} /><View style={[s.man, { left: `${50 + dx}%`, marginLeft: -11, top: 30, backgroundColor: C.lime }]} />
        </View>
      ) : null}
    </Animated.View>
  );
}

// Over the pitch while the VAR looks, and then what it found
export default function VarScreen({ state, mine = 'home' }) {
  const now = varNow(state), result = varResult(state);
  const [size, setSize] = useState(null), [ready, setReady] = useState(null);
  // A goal is celebrated first; the check comes when the players are already in the corner
  const goal = now?.goal ? state.events.findLast((e) => e.type === 'GOAL') : null;
  useEffect(() => {
    if (!goal) return undefined;
    const timer = setTimeout(() => setReady(goal.seq), GOAL_MS);
    return () => clearTimeout(timer);
  }, [goal?.seq]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!now && !result) return null;
  const party = goal && ready !== goal.seq;
  return (
    <View pointerEvents="none" onLayout={(e) => setSize(e.nativeEvent.layout)} style={[s.over, party && { backgroundColor: 'transparent' }]} accessibilityLiveRegion="assertive">
      {party ? (size ? <GoalPicture e={goal} state={state} width={size.width} height={size.height} color={(side) => (side === mine ? C.lime : C.violet)} ms={GOAL_MS} /> : null)
        : now ? <Checking key={now.seq} now={{ ...now, ms: now.ms - (goal ? GOAL_MS : 0) }} state={state} mine={mine} /> : <Result result={result} />}
    </View>
  );
}

const s = StyleSheet.create({
  over: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.45)', overflow: 'hidden' },
  card: { minWidth: 250, maxWidth: 310, borderRadius: 14, borderWidth: 3, borderColor: BLUE, backgroundColor: 'rgba(9,9,14,0.97)', padding: 10, gap: 7, alignItems: 'center' },
  top: { flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'stretch' },
  tag: { backgroundColor: '#FFFFFF', borderRadius: 4, paddingHorizontal: 7 }, tagText: { fontWeight: '900', fontSize: 14, color: C.black },
  grass: { width: 230, height: 56, backgroundColor: '#1D5030', borderRadius: 6, overflow: 'hidden' },
  line: { position: 'absolute', top: 0, bottom: 0, width: 2.5 },
  man: { position: 'absolute', width: 11, height: 18, borderRadius: 6, borderWidth: 1.5, borderColor: INK },
});
