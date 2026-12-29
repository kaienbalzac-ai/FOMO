import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { varResult, varText } from '../liveState';
import { C } from '../theme';
import { T } from '../ui';

const STEPS = { goal: ['Finding the moment of the pass', 'Drawing the offside line', 'Final look'], penalty: ['Looking for contact', 'Did he touch the ball first?', 'Final look'], straightRed: ['Looking at the tackle', 'How dangerous was it?', 'Final look'] };

// Over the pitch while the VAR looks, and then what it found
export default function VarScreen({ state }) {
  const checking = varText(state), result = varResult(state);
  const kind = state.events.filter((e) => e.type === 'VAR_CHECK').at(-1)?.detail.kind ?? 'goal';
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (!checking) { setStep(0); return undefined; }
    const timer = setInterval(() => setStep((n) => Math.min(2, n + 1)), 1500);
    return () => clearInterval(timer);
  }, [!checking]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!checking && !result) return null;
  const color = !result ? '#38BDF8' : result.overturned ? C.redSoft : C.lime;
  return (
    <View pointerEvents="none" style={s.over} accessibilityLiveRegion="assertive">
      <View style={[s.card, { borderColor: color }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><View style={s.tag}><T style={{ fontWeight: '900', fontSize: 13, color: C.black }}>VAR</T></View><T style={{ fontWeight: '800', color }}>{result ? result.title : 'CHECKING'}</T></View>
        <T style={{ fontSize: 12, textAlign: 'center' }}>{result ? `${result.text}${result.metres ? ` by ${result.metres.toFixed(2)} m` : ''}` : STEPS[kind][step]}</T>
        {result?.line ? (
          // The last defender's line, and the attacker in front of it or behind it
          <View style={s.grass}>
            <View style={[s.line, { left: '50%', backgroundColor: '#38BDF8' }]} />
            <View style={[s.line, { left: `${50 + (result.overturned ? 1 : -1) * (5 + result.metres * 28)}%`, backgroundColor: color }]} />
            <View style={[s.man, { left: '50%', marginLeft: -9, top: 6, backgroundColor: C.violet }]} />
            <View style={[s.man, { left: `${50 + (result.overturned ? 1 : -1) * (5 + result.metres * 28)}%`, marginLeft: result.overturned ? -10 : -10, top: 26, backgroundColor: C.lime }]} />
          </View>
        ) : null}
        {checking ? <View style={{ flexDirection: 'row', gap: 5 }}>{[0, 1, 2].map((i) => <View key={i} style={{ width: 26, height: 4, borderRadius: 2, backgroundColor: i <= step ? color : C.border }} />)}</View> : null}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  over: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.35)' },
  card: { minWidth: 230, maxWidth: 290, borderRadius: 12, borderWidth: 2, backgroundColor: 'rgba(9,9,11,0.94)', padding: 12, gap: 8, alignItems: 'center' },
  tag: { backgroundColor: '#FFFFFF', borderRadius: 4, paddingHorizontal: 6 },
  grass: { width: 220, height: 50, backgroundColor: '#143023', borderRadius: 6, overflow: 'hidden' },
  line: { position: 'absolute', top: 0, bottom: 0, width: 2 },
  man: { position: 'absolute', width: 10, height: 16, borderRadius: 5 },
});
