import { useState } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { PALETTES } from '../ground';
import { scatter } from '../matchArt';
import { C } from '../theme';
import { Confetti, Title, useLoop, useRun } from './MatchArt';

const INK = '#0B0B10';
const at = (left, top, width, height, backgroundColor, extra) => ({ position: 'absolute', left, top, width, height, backgroundColor, ...extra });
const move = (run, inputRange, outputRange) => run.interpolate({ inputRange, outputRange, extrapolate: 'clamp' });
const TONES = ['#F1C9A5', '#D9A273', '#A86B3C', '#6B4226'];

// A stand full of people, floodlights and the pitch, in the colours of the stadium
function Ground({ width, height, colors, night }) {
  const rows = 5, line = height * 0.56;
  return (
    <>
      <View style={at(0, 0, width, height, night ? '#0B1030' : '#173A6B')} />
      {night ? null : [0.1, 0.45, 0.78].map((x, i) => <View key={x} style={at(width * x, 14 + i * 9, 74, 16, 'rgba(255,255,255,0.16)', { borderRadius: 9 })} />)}
      <View style={at(0, height * 0.18, width, line - height * 0.18, `rgb(${colors.seats.join(',')})`, { borderTopWidth: 5, borderColor: colors.glow })} />
      {Array.from({ length: rows }, (_, r) => Array.from({ length: Math.ceil(width / 11) }, (__, i) => (
        scatter(i + r * 90, 2) < 0.86 ? <View key={`${r}-${i}`} style={at(i * 11 + (r % 2) * 5, height * 0.22 + r * (line - height * 0.24) / rows, 6, 6, [...colors.crowd, '#3F3F56', '#52526B'][Math.floor(scatter(i, r + 4) * 4)], { borderRadius: 3 })} /> : null)))}
      {[0.06, 0.94].map((x) => <View key={x}>
        <View style={at(width * x - 2, height * 0.06, 4, height * 0.2, '#52525B')} />
        <View style={at(width * x - 17, height * 0.02, 34, 15, '#27272A', { borderRadius: 3, borderWidth: 1, borderColor: '#71717A', flexDirection: 'row', flexWrap: 'wrap', gap: 2, padding: 2 })}>{[0, 1, 2, 3, 4, 5].map((i) => <View key={i} style={{ width: 8, height: 4, borderRadius: 2, backgroundColor: colors.light }} />)}</View>
      </View>)}
      <View style={at(0, line, width, 9, INK)}><View style={at(0, 2, width, 4, colors.glow)} /></View>
      <View style={at(0, line + 9, width, height - line, '#1F5B34')} />
      {[0, 1, 2, 3].map((i) => <View key={i} style={at(i * width / 4, line + 9, width / 8, height - line, '#24683C')} />)}
      <View style={at(0, line + 26, width, 2, 'rgba(255,255,255,0.5)')} />
    </>
  );
}

function Flame({ x, y, size, run, late }) {
  const beat = (a, b) => move(run, [0, 0.25, 0.5, 0.75, 1], late ? [b, a, b, a, b] : [a, b, a, b, a]);
  const drop = (w, h, color, up) => <Animated.View style={{ position: 'absolute', left: -w / 2, top: -h - up, width: w, height: h, backgroundColor: color, borderTopLeftRadius: w * 0.9, borderTopRightRadius: w * 0.35, borderBottomLeftRadius: w * 0.5, borderBottomRightRadius: w * 0.5, transform: [{ scaleY: beat(0.82, 1.14) }, { skewX: beat('-7deg', '7deg') }] }} />;
  return <View style={{ position: 'absolute', left: x, top: y }}>{drop(size, size * 2.3, '#F97316', 0)}{drop(size * 0.66, size * 1.6, '#FBBF24', 1)}{drop(size * 0.34, size * 0.9, '#FEF9C3', 2)}<View style={at(-size * 0.35, -2, size * 0.7, 7, INK, { borderRadius: 2 })} /></View>;
}

// People in the front rows, seen from behind, with their arms in the air
function Fans({ width, height, run, colors }) {
  const many = Math.ceil(width / 46);
  return Array.from({ length: many + 1 }, (_, i) => {
    const size = 34 + scatter(i, 8) * 12, up = scatter(i, 6) < 0.6, hop = 4 + scatter(i, 12) * 8, shirt = i % 3 ? '#111827' : colors.crowd[i % 2];
    return (
      <Animated.View key={i} style={{ position: 'absolute', left: i * 46 - 24, top: height - size - 8, transform: [{ translateY: move(run, [0, 0.25, 0.5, 0.75, 1], i % 2 ? [0, -hop, 0, -hop, 0] : [-hop, 0, -hop, 0, -hop]) }] }}>
        {up ? [-1, 1].map((k) => <View key={k} style={at(size / 2 - 5 + k * size * 0.62, -size * 0.75, 11, size * 1.4, shirt, { borderWidth: 2, borderColor: INK, borderRadius: 6, transform: [{ rotate: `${k * 14}deg` }] })}><View style={at(-1, -5, 10, 13, TONES[i % 4], { borderRadius: 5, borderWidth: 1.5, borderColor: INK })} /></View>) : null}
        <View style={at(-size * 0.25, size * 0.72, size * 1.5, size, shirt, { borderRadius: size * 0.4, borderWidth: 2, borderColor: INK })} />
        <View style={at(0, 0, size, size, TONES[i % 4], { borderRadius: size / 2, borderWidth: 2, borderColor: INK, overflow: 'hidden' })}><View style={at(0, 0, size, size * 0.72, ['#17120F', '#3A2517', '#6B4423'][i % 3], { borderBottomLeftRadius: 14, borderBottomRightRadius: 14 })} /></View>
      </Animated.View>
    );
  });
}

// A player drawn large, facing us. `mood`: 1 cheers, 0 stands, -1 hangs his head.
function Hero({ x, y, size, shirt, trim, tone, hair, mood, run, late = 0, number }) {
  const k = size / 100, box = (l, t, w, h, color, extra) => <View style={at(l * k, t * k, w * k, h * k, color, { borderWidth: Math.max(1.2, 2.4 * k), borderColor: INK, ...extra })} />;
  const hop = mood > 0 ? move(run, [0, 0.25, 0.5, 0.75, 1], late ? [-9 * k, 0, -9 * k, 0, -9 * k] : [0, -9 * k, 0, -9 * k, 0]) : 0;
  const arm = (side) => (mood > 0 ? side * -150 : mood < 0 ? side * 8 : side * -12);
  return (
    <Animated.View style={{ position: 'absolute', left: x - 50 * k, top: y, width: 100 * k, height: 190 * k, transform: [{ translateY: hop }] }}>
      {[-1, 1].map((side) => (
        <View key={side} style={{ position: 'absolute', left: (43 + side * 30) * k, top: 6 * k, width: 15 * k, height: 112 * k, transform: [{ rotate: `${arm(side)}deg` }] }}>
          <View style={at(1 * k, 58 * k, 13 * k, 50 * k, tone, { borderRadius: 7 * k, borderWidth: Math.max(1.2, 2.4 * k), borderColor: INK })} />
          <View style={at(-1 * k, 56 * k, 17 * k, 24 * k, shirt, { borderRadius: 5 * k, borderWidth: Math.max(1.2, 2.4 * k), borderColor: INK })} />
        </View>
      ))}
      {box(30, 150, 16, 40, tone, { borderRadius: 5 * k })}{box(54, 150, 16, 40, tone, { borderRadius: 5 * k })}
      {box(24, 124, 52, 34, trim, { borderRadius: 6 * k })}
      {box(20, 56, 60, 74, shirt, { borderTopLeftRadius: 18 * k, borderTopRightRadius: 18 * k, borderBottomLeftRadius: 5 * k, borderBottomRightRadius: 5 * k })}
      <Title size={26 * k} color={trim} style={{ position: 'absolute', left: 20 * k, width: 60 * k, top: 78 * k, letterSpacing: 0, textShadowRadius: 0, textShadowColor: 'transparent' }}>{number}</Title>
      <View style={{ position: 'absolute', left: 27 * k, top: (mood < 0 ? 17 : 8) * k, width: 46 * k, height: 52 * k }}>
        {box(0, 0, 46, 52, tone, { borderRadius: 21 * k })}
        <View style={at(0, 0, 46 * k, (mood < 0 ? 26 : 19) * k, hair, { borderTopLeftRadius: 21 * k, borderTopRightRadius: 21 * k, borderBottomLeftRadius: 6 * k, borderBottomRightRadius: 10 * k, borderWidth: Math.max(1.2, 2.4 * k), borderColor: INK })} />
        {[13, 28].map((l) => <View key={l} style={at(l * k, (mood < 0 ? 33 : 25) * k, 5 * k, (mood < 0 ? 2 : 6) * k, INK, { borderRadius: 3 * k })} />)}
        <View style={at(16 * k, (mood < 0 ? 42 : 36) * k, 14 * k, (mood > 0 ? 8 : 3) * k, mood > 0 ? C.white : '#7A2E2E', { borderWidth: mood > 0 ? 1.2 : 0, borderColor: INK, borderBottomLeftRadius: 7 * k, borderBottomRightRadius: 7 * k })} />
      </View>
    </Animated.View>
  );
}

function Whistle({ run }) {
  return (
    <Animated.View style={{ width: 50, height: 32, transform: [{ rotate: move(run, [0, 0.1, 0.2, 0.3, 0.4, 1], ['0deg', '-14deg', '10deg', '-8deg', '0deg', '0deg']) }] }}>
      <View style={at(2, 8, 40, 11, '#A1A1AA', { borderWidth: 2, borderColor: INK, borderRadius: 3 })} />
      <View style={at(20, 6, 25, 25, '#D4D4D8', { borderWidth: 2, borderColor: INK, borderRadius: 13, alignItems: 'center', justifyContent: 'center' })}><View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: INK }} /></View>
    </Animated.View>
  );
}

// The black strip with the big word under a scene
export function Strip({ children, color = '#E4E4E7', whistle }) {
  const run = useRun(1600, children);
  return (
    <View style={{ minHeight: 48, backgroundColor: INK, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, overflow: 'hidden' }}>
      {Array.from({ length: 16 }, (_, i) => <View key={i} style={at(`${scatter(i, 21) * 100}%`, scatter(i, 22) * 46, 18 + scatter(i, 23) * 50, 4, i % 3 ? '#1D1D27' : 'rgba(124,58,237,0.5)')} />)}
      {whistle ? <Whistle run={run} /> : null}<View style={{ zIndex: 1 }}><Title size={26} color={color}>{children}</Title></View>
    </View>
  );
}

const Scene = ({ height, children, label }) => {
  const [width, setWidth] = useState(0);
  return <View accessibilityLabel={label} style={{ borderRadius: 16, borderWidth: 3, borderColor: INK, overflow: 'hidden' }}><View pointerEvents="none" style={{ height, overflow: 'hidden' }} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>{width ? children(width) : null}</View></View>;
};

// Before the teams come out: the full stadium, moving lights and fire
export function MatchDay({ skin }) {
  const beat = useLoop(1100), sweep = useLoop(4200), colors = PALETTES[skin] ?? PALETTES.MIDNIGHT, height = 196;
  return (
    <View style={{ borderRadius: 16, overflow: 'hidden' }}>
      <Scene height={height} label="The stadium is full">{(width) => (
        <>
          <Ground width={width} height={height} colors={colors} night />
          {[0.25, 0.5, 0.75].map((x, i) => <Animated.View key={x} style={{ position: 'absolute', left: width * x - 15, top: -70, width: 30, height: 270, backgroundColor: colors.light, opacity: 0.13, transform: [{ rotate: move(sweep, [0, 0.5, 1], i % 2 ? ['-26deg', '26deg', '-26deg'] : ['24deg', '-24deg', '24deg']) }] }} />)}
          {[0.1, 0.3, 0.7, 0.9].map((x, i) => <Flame key={x} x={width * x} y={height * 0.78} size={i % 3 ? 16 : 24} run={beat} late={i % 2} />)}
          <Fans width={width} height={height} run={beat} colors={colors} />
        </>
      )}</Scene>
      <Strip color={C.lime}>MATCH DAY</Strip>
    </View>
  );
}

// The end of a match, as your players feel it. `mood`: 1 won, 0 level, -1 lost.
export function FullTimeScene({ mood, skin, own = C.lime }) {
  const beat = useLoop(mood > 0 ? 1000 : 2600), colors = PALETTES[skin] ?? PALETTES.MIDNIGHT, height = 178;
  const trim = own === C.lime ? '#111118' : C.white;
  return (
    <View style={{ borderRadius: 16, overflow: 'hidden' }}>
      <Scene height={height} label={mood > 0 ? 'Your players celebrate' : mood < 0 ? 'Your players are disappointed' : 'The players shake hands'}>{(width) => (
        <>
          <Ground width={width} height={height} colors={colors} night={mood < 0} />
          {[[0.14, 58, 74, 1, 3], [0.3, 66, 74, 2, 6], [0.72, 66, 74, 0, 11], [0.88, 58, 74, 3, 9]].map(([x, size, y, tone, n], i) => <Hero key={x} x={width * x} y={height - y - 28} size={size} shirt={own} trim={trim} tone={TONES[tone]} hair={['#17120F', '#3A2517'][i % 2]} mood={mood} run={beat} late={i % 2} number={n} />)}
          <Hero x={width / 2} y={mood > 0 ? 44 : 36} size={96} shirt={own} trim={trim} tone={TONES[1]} hair="#4A2C17" mood={mood} run={beat} number={10} />
          {mood < 0 ? <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(8,12,40,0.34)' }]} /> : null}
          {mood > 0 ? <Confetti width={width} height={height} /> : null}
        </>
      )}</Scene>
      <Strip whistle color={mood > 0 ? C.lime : '#E4E4E7'}>{mood > 0 ? 'YOU WIN!' : mood < 0 ? 'FULL TIME' : 'IT IS A DRAW'}</Strip>
    </View>
  );
}
