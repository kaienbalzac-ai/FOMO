import { useEffect, useRef, useState } from 'react';
import { Animated, Platform, Pressable, StyleSheet, View } from 'react-native';
import { isStruggling } from '../matchReport';
import { C } from '../theme';

const YELLOW = '#FACC15';
const disc = (size) => ({ position: 'absolute', left: -size / 2, top: -size / 2, width: size, height: size, borderRadius: size / 2 });

// Glides from one position to the next, so the dots do not jump
function Mover({ x, y, area, ms, children }) {
  const to = { x: x / 105 * area.width, y: y / 68 * area.height };
  const place = useRef(null);
  place.current ??= new Animated.ValueXY(to);
  useEffect(() => {
    const move = Animated.timing(place.current, { toValue: { x: to.x, y: to.y }, duration: ms, easing: (t) => t, useNativeDriver: Platform.OS !== 'web' });
    move.start();
    return () => move.stop();
  }, [to.x, to.y]); // eslint-disable-line react-hooks/exhaustive-deps
  return <Animated.View style={{ position: 'absolute', left: 0, top: 0, width: 0, height: 0, transform: place.current.getTranslateTransform() }}>{children}</Animated.View>;
}

// Your side is lime, or yellow when a player is struggling. The small bar is his energy.
// `ms` is the time between frames; `star` marks one player, used in the highlights.
export default function MatchPitch({ frame, mine, onPick, live, ordered, ms = 100, star = null }) {
  const [area, setArea] = useState(null);
  const own = (p) => p.side === mine;
  const color = (p) => (isStruggling(live?.get(p.id)?.rating) ? YELLOW : C.lime);
  const energy = (p) => live?.get(p.id)?.energy ?? null;
  return (
    <View style={s.pitch} onLayout={(e) => setArea(e.nativeEvent.layout)} accessibilityLabel="2D pitch with both teams and the ball">
      <View style={[s.mark, { left: '50%', top: 0, bottom: 0, width: 1 }]} />
      <View style={[s.circle]} />
      <View style={[s.box, { left: 0 }]} /><View style={[s.box, { right: 0 }]} />
      {area && frame ? [...frame.players].sort((a, b) => own(a) - own(b)).map((p) => (
        <Mover key={p.id} x={p.x} y={p.y} area={area} ms={ms}>
          {p.id === star ? <View style={[disc(22), { borderWidth: 2, borderColor: YELLOW }]} /> : null}
          <View style={[disc(12), own(p) ? { backgroundColor: color(p), ...(ordered?.(p.id) && { borderWidth: 3, borderColor: C.violet }) }
            : { backgroundColor: C.violetSoft, borderWidth: 2, borderColor: C.white }]} />
          {own(p) && energy(p) !== null ? (
            <View pointerEvents="none" style={s.energy}><View style={{ height: 3, width: `${energy(p)}%`, backgroundColor: energy(p) < 35 ? C.redSoft : C.white }} /></View>
          ) : null}
          {own(p) && onPick ? <Pressable accessibilityRole="button" accessibilityLabel="Give this player an order or replace him" onPress={() => onPick(p.id)} style={disc(34)} /> : null}
        </Mover>
      )) : null}
      {area && frame ? (
        <Mover x={frame.ball.x} y={frame.ball.y} area={area} ms={ms}><View pointerEvents="none" style={[disc(8 + Math.min(frame.ball.z, 4)), { backgroundColor: C.white }]} /></Mover>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  pitch: { width: '100%', aspectRatio: 105 / 68, backgroundColor: C.charcoal, borderWidth: 1, borderColor: C.line },
  mark: { position: 'absolute', backgroundColor: C.line },
  circle: { position: 'absolute', left: '50%', top: '50%', width: 60, height: 60, marginLeft: -30, marginTop: -30, borderRadius: 30, borderWidth: 1, borderColor: C.line },
  box: { position: 'absolute', top: '20%', height: '60%', width: '15.7%', borderWidth: 1, borderColor: C.line },
  energy: { position: 'absolute', left: -8, top: 8, width: 16, height: 3, borderRadius: 2, overflow: 'hidden', backgroundColor: C.black },
});
