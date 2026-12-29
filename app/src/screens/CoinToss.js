import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { HZ } from '../liveState';
import { C } from '../theme';
import { T } from '../ui';
import { coinAt, COIN_SECONDS, TOSS_FROM, TOSS_SECONDS } from '../walkout';

const START = TOSS_FROM + 0.9; // the captains need a moment to walk to the middle

// The coin over the pitch: small in his hand, big as it flies up, and then it shows who chooses
export default function CoinToss({ frame, events, clubs }) {
  const seconds = frame?.phase === 'PRE_MATCH' ? frame.tick / HZ : -1;
  const shown = seconds >= TOSS_FROM + 0.4 && seconds < TOSS_FROM + TOSS_SECONDS;
  const toss = events.find((e) => e.type === 'COIN_TOSS');
  const [began, setBegan] = useState(null);
  const [, draw] = useState(0);
  useEffect(() => {
    if (!shown) { setBegan(null); return undefined; }
    setBegan(Date.now() - (seconds - START) * 1000);
    const timer = setInterval(() => draw((n) => n + 1), 33); // smoother than the ten pictures a second of the match
    return () => clearInterval(timer);
  }, [shown]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!shown || !toss || began === null) return null;
  const { up, size, turn, done } = coinAt((Date.now() - began) / 1000);
  const heads = done ? toss.detail.face === 'HEADS' : turn > 0;
  const other = clubs[toss.side === 'home' ? 'away' : 'home'], ball = toss.detail.choice === 'BALL';
  return (
    <View pointerEvents="none" style={s.over}>
      <View style={[s.coin, { borderColor: heads ? '#FFE08A' : '#E5E7EB', backgroundColor: heads ? '#D4A017' : '#9CA3AF', transform: [{ translateY: -up * 50 }, { scale: size }, { scaleX: Math.max(0.06, Math.abs(turn)) }] }]}>
        <View style={s.ring}><T style={{ fontSize: 15, fontWeight: '900', color: heads ? '#5C4300' : '#1F2937' }}>{heads ? '♛' : '⚽'}</T></View>
      </View>
      {done ? (
        <View style={s.words}>
          <T style={{ fontWeight: '900', fontSize: 15, color: '#FACC15', textAlign: 'center' }}>{heads ? 'HEADS' : 'TAILS'}</T>
          <T style={{ fontSize: 12, fontWeight: '700', textAlign: 'center' }}>{clubs[toss.side]} choose {ball ? 'the ball' : 'their side'}. {other} {ball ? 'choose a side' : 'kick off'}.</T>
        </View>
      ) : null}
    </View>
  );
}

export { COIN_SECONDS };

const s = StyleSheet.create({
  over: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
  coin: { width: 44, height: 44, borderRadius: 22, borderWidth: 3, alignItems: 'center', justifyContent: 'center', shadowColor: C.black, shadowOpacity: 0.8, shadowRadius: 8, shadowOffset: { width: 0, height: 6 } },
  ring: { width: 30, height: 30, borderRadius: 15, borderWidth: 1, borderColor: 'rgba(0,0,0,0.35)', alignItems: 'center', justifyContent: 'center' },
  words: { position: 'absolute', bottom: 26, left: 40, right: 40, backgroundColor: 'rgba(0,0,0,0.8)', borderRadius: 10, padding: 8, gap: 2 },
});
