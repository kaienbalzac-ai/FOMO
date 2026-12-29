import { memo, useEffect, useRef, useState } from 'react';
import { Animated, Platform, StyleSheet, View } from 'react-native';
import { bowlLook, crowdText } from '../ground';
import { C } from '../theme';
import { T } from '../ui';

const FONT = Platform.select({ web: 'monospace', ios: 'Courier', default: 'monospace' });
const MOVES = [[0.6, 1300], [1.6, 420], [4, 170]]; // how far and how fast: calm, excited, a goal

// Two halves of the crowd that move against each other
function useCrowdMoves(mood) {
  const wave = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const [, ms] = MOVES[mood];
    const step = (toValue) => Animated.timing(wave, { toValue, duration: ms, useNativeDriver: Platform.OS !== 'web' });
    const loop = Animated.loop(Animated.sequence([step(1), step(0)]));
    loop.start();
    return () => loop.stop();
  }, [mood, wave]);
  const far = MOVES[mood][0];
  return [wave.interpolate({ inputRange: [0, 1], outputRange: [0, -far] }), wave.interpolate({ inputRange: [0, 1], outputRange: [-far, 0] })];
}

const People = memo(function People({ width, height, fill, seed, colors }) {
  const text = crowdText(Platform.OS === 'web' ? Math.ceil(width / 6) : Math.floor(width / 6.3), Math.max(1, Math.floor((height - 2) / 7)), fill, seed);
  return text.map((half, i) => <T key={i} style={[s.people, { color: colors[i] }]}>{half}</T>);
});

function Stand({ level, skin, width, height, fill, seed, moves, edge }) {
  const look = bowlLook(level, skin);
  const people = [0, 1].map((i) => (
    <Animated.View key={i} style={[StyleSheet.absoluteFill, { transform: [{ translateY: moves[i] }] }]}>
      <People width={width} height={height} fill={fill} seed={seed + i * 97} colors={i ? ['#F4F4F5', '#8B8B96'] : look.crowd} />
    </Animated.View>
  ));
  return (
    <View style={{ width, height, overflow: 'hidden', backgroundColor: look.stand }}>
      {people}
      {look.roof ? <View style={[{ position: 'absolute', backgroundColor: look.roof, shadowColor: look.roof, shadowOpacity: 1, shadowRadius: look.glow, shadowOffset: { width: 0, height: 0 } }, edge]} /> : null}
    </View>
  );
}

// The boards along the pitch. They show the home club's sponsors, or FOMO's own words.
function Boards({ ads, bright, offset, color }) {
  const [at, setAt] = useState(0);
  useEffect(() => { const timer = setInterval(() => setAt((n) => n + 1), 5000); return () => clearInterval(timer); }, []);
  return (
    <View style={s.boards} pointerEvents="none">
      {[0, 1, 2].map((i) => {
        const ad = ads[(at + i + offset) % ads.length];
        return <View key={i} style={[s.board, bright && { backgroundColor: ad.color ?? color }]}><T style={[s.ad, bright && { color: C.white }]} numberOfLines={1}>{ad.text}</T></View>;
      })}
    </View>
  );
}

// The stands around whatever is inside: bigger, fuller and brighter with every upgrade. `mood`: 0 calm, 1 excited, 2 a goal.
export default function StadiumBowl({ ground, mood = 0, children }) {
  const [width, setWidth] = useState(0);
  const moves = useCrowdMoves(mood);
  const { NORTH, SOUTH, EAST, WEST } = ground.levels;
  const best = Math.min(NORTH, SOUTH, EAST, WEST), fill = Math.min(1, ground.attendance / ground.capacity);
  const deep = (level) => 10 + level * 7, side = (level) => 6 + level * 4;
  const [pitch, setPitch] = useState(0);
  const skin = ground.skin, look = bowlLook(best, skin);
  const ads = ground.ads?.length ? ground.ads : [{ text: 'FOMO' }, { text: 'FOOTBALL MANAGER ONLINE' }, { text: 'YOUR CLUB. YOUR RULES.' }];
  const boards = Math.max(NORTH, SOUTH, EAST, WEST) >= 2;
  return (
    <View style={[s.bowl, { borderColor: look.rim, shadowColor: look.rim, shadowOpacity: look.glow ? 0.9 : 0, shadowRadius: look.glow * 1.5, shadowOffset: { width: 0, height: 0 } }]} onLayout={(e) => setWidth(Math.round(e.nativeEvent.layout.width) - 4)}
      accessibilityLabel={`Stadium with ${ground.attendance} fans`}>
      {width ? (
        <>
          <Stand skin={skin} level={NORTH} width={width} height={deep(NORTH)} fill={fill} seed={1} moves={moves} edge={{ left: 0, right: 0, top: 0, height: 3 }} />
          {boards ? <Boards color={look.board} ads={ads} bright={best >= 3} offset={0} /> : null}
          <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
            <Stand skin={skin} level={WEST} width={side(WEST)} height={pitch} fill={fill} seed={2} moves={moves} edge={{ left: 0, top: 0, bottom: 0, width: 3 }} />
            <View style={{ flex: 1, paddingHorizontal: 9, paddingVertical: 4, backgroundColor: '#0B1711' }} onLayout={(e) => setPitch(Math.round(e.nativeEvent.layout.height))}>{children}</View>
            <Stand skin={skin} level={EAST} width={side(EAST)} height={pitch} fill={fill} seed={3} moves={moves} edge={{ right: 0, top: 0, bottom: 0, width: 3 }} />
          </View>
          {boards ? <Boards color={look.board} ads={ads} bright={best >= 3} offset={1} /> : null}
          <Stand skin={skin} level={SOUTH} width={width} height={deep(SOUTH)} fill={fill} seed={4} moves={moves} edge={{ left: 0, right: 0, bottom: 0, height: 3 }} />
          {look.lights ? [{ left: 4, top: 4 }, { right: 4, top: 4 }, { left: 4, bottom: 4 }, { right: 4, bottom: 4 }].map((at, i) => (
            <View key={i} pointerEvents="none" style={[s.light, at, { backgroundColor: look.lights }]} />
          )) : null}
        </>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  bowl: { borderWidth: 2, borderRadius: 18, overflow: 'hidden', backgroundColor: C.black, minHeight: 200 },
  people: { position: 'absolute', left: 2, top: 1, fontFamily: FONT, fontSize: 10, lineHeight: 7, ...(Platform.OS === 'web' && { whiteSpace: 'pre' }) },
  boards: { flexDirection: 'row', height: 14, gap: 2, backgroundColor: C.black, paddingVertical: 1 },
  board: { flex: 1, backgroundColor: C.border, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  ad: { fontSize: 8, lineHeight: 11, fontWeight: '800', color: C.muted },
  light: { position: 'absolute', width: 12, height: 12, borderRadius: 6, shadowColor: '#FFFFFF', shadowOpacity: 1, shadowRadius: 10, shadowOffset: { width: 0, height: 0 } },
});
