import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { TIPS } from '../manual';
import { C } from '../theme';
import { Muted, T } from '../ui';

// Written into the web page when it is built; phone builds have none
const written = globalThis.document?.querySelector?.('meta[name="version"]')?.content;
export const VERSION = written && written !== 'FOMO_VERSION' ? written : null;

const STEP = 40;

// Shown while the game opens. The web page draws the same picture before this code has even arrived.
export default function Loading({ ms }) {
  const [t, setT] = useState(0);
  const [tip] = useState(() => TIPS[Math.floor(Date.now() / 1000) % TIPS.length]);
  useEffect(() => {
    const timer = setInterval(() => setT((x) => Math.min(ms, x + STEP)), STEP);
    return () => clearInterval(timer);
  }, [ms]);
  const f = t / ms;
  return (
    <View style={s.page} accessibilityLabel="Loading the game">
      <View style={s.pitch}><View style={s.half} /><View style={s.circle} /></View>
      <View style={s.front}>
        <T style={s.logo}>FOMO</T>
        <T style={{ fontWeight: '600', letterSpacing: 2, fontSize: 12 }}>FOOTBALL MANAGER ONLINE</T>
        <View style={s.track}>
          <View style={[s.fill, { width: `${f * 100}%` }]} />
          <T style={[s.ball, { left: `${f * 100}%`, transform: [{ rotate: `${f * 720}deg` }] }]}>⚽</T>
        </View>
        <Muted style={{ textAlign: 'center' }}>{tip}</Muted>
        {VERSION ? <Muted style={{ fontSize: 11 }}>Version {VERSION}</Muted> : null}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 10, overflow: 'hidden' },
  front: { alignItems: 'center', gap: 10, zIndex: 1 },
  pitch: { position: 'absolute', top: 24, bottom: 24, left: 24, right: 24, borderWidth: 1, borderColor: C.border, borderRadius: 4, alignItems: 'center', justifyContent: 'center' },
  half: { position: 'absolute', left: 0, right: 0, top: '50%', height: 1, backgroundColor: C.border },
  circle: { width: 230, height: 230, borderRadius: 115, borderWidth: 1, borderColor: C.border, backgroundColor: C.black },
  logo: { color: C.lime, fontSize: 60, lineHeight: 66, fontWeight: '800', letterSpacing: 2 },
  track: { width: 190, height: 4, borderRadius: 2, backgroundColor: C.border, marginTop: 14, marginBottom: 12 },
  fill: { height: 4, borderRadius: 2, backgroundColor: C.violet },
  ball: { position: 'absolute', top: -9, marginLeft: -9, fontSize: 16, lineHeight: 22 },
});
