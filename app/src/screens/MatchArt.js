import { useEffect, useRef } from 'react';
import { Animated, Image, Platform, StyleSheet, View } from 'react-native';
import { scatter } from '../matchArt';
import { shortClub, splitName } from '../story';
import { C } from '../theme';
import { T } from '../ui';
import Face from './Face';

const INK = '#0B0B10', YELLOW = '#FACC15', SLEEVE = '#38BDF8', SKIN = '#C98B5E', SHADE = '#A46C43';
const at = (left, top, width, height, backgroundColor, extra) => ({ position: 'absolute', left, top, width, height, backgroundColor, ...extra });

// Runs once from 0 to 1 in `ms`. The pieces of a picture read their own part of it.
export function useRun(ms, again) {
  const run = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    run.setValue(0);
    const move = Animated.timing(run, { toValue: 1, duration: ms, easing: (t) => t, useNativeDriver: Platform.OS !== 'web' });
    move.start();
    return () => move.stop();
  }, [ms, again, run]);
  return run;
}
export function useLoop(ms) {
  const run = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(run, { toValue: 1, duration: ms, easing: (t) => t, useNativeDriver: Platform.OS !== 'web' }));
    loop.start();
    return () => loop.stop();
  }, [ms, run]);
  return run;
}
const move = (run, inputRange, outputRange) => run.interpolate({ inputRange, outputRange, extrapolate: 'clamp' });

// Big blocky letters with a dark edge, like a scoreboard
export const Title = ({ children, color = C.lime, size = 30, style }) => (
  <T style={[{ fontSize: size, lineHeight: size * 1.12, fontWeight: '900', letterSpacing: 2, color, textAlign: 'center', textShadowColor: INK, textShadowOffset: { width: 2, height: 3 }, textShadowRadius: 0 }, style]}>{children}</T>
);

const PAPER = [C.lime, C.violet, C.white, YELLOW, '#38BDF8'];
export function Confetti({ width, height, count = 26, colors = PAPER, ms = 2600 }) {
  const run = useLoop(ms);
  return Array.from({ length: count }, (_, i) => {
    const start = scatter(i, 3), x = scatter(i) * width, drift = (scatter(i, 5) - 0.5) * 50;
    const y = (f) => ((f + start) % 1) * (height + 30) - 15, turn = `${Math.round(scatter(i, 7) * 900 + 300)}deg`;
    const cut = Math.min(0.998, Math.max(0.002, 1 - start));
    return <Animated.View key={i} style={{ position: 'absolute', left: x, top: 0, width: 5, height: 9, borderRadius: 1, backgroundColor: colors[i % colors.length],
      transform: [{ translateY: move(run, [0, cut - 0.001, cut, 1], [y(0), height + 15, -15, y(0)]) }, { translateX: move(run, [0, 0.5, 1], [0, drift, 0]) }, { rotate: move(run, [0, 1], ['0deg', turn]) }] }} />;
  });
}

export function Crest({ name, logo, size, color }) {
  return (
    <View style={{ width: size, height: size * 1.15, borderTopLeftRadius: size * 0.16, borderTopRightRadius: size * 0.16, borderBottomLeftRadius: size * 0.5, borderBottomRightRadius: size * 0.5, borderWidth: 3, borderColor: color, backgroundColor: INK, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
      {logo ? <Image source={{ uri: logo }} resizeMode="contain" style={{ width: size * 0.7, height: size * 0.7 }} /> : <T style={{ fontSize: size * 0.3, fontWeight: '900', color }}>{shortClub(name)}</T>}
    </View>
  );
}

// The referee's arm. The hand is drawn at the top; what he holds comes from `children`. 90 wide, 190 high.
export function RefArm({ children, open }) {
  return (
    <View style={{ width: 90, height: 190 }}>
      {children}
      <View style={at(26, 84, 32, 70, SKIN, { borderWidth: 3, borderColor: INK, borderTopLeftRadius: 8, borderTopRightRadius: 8 })}><View style={at(20, 0, 6, 70, SHADE)} /></View>
      <View style={at(12, 130, 62, 70, SLEEVE, { borderWidth: 3, borderColor: INK, borderTopLeftRadius: 14, borderTopRightRadius: 14 })}>
        <View style={at(0, 6, 56, 7, INK)} /><View style={at(42, 13, 14, 60, '#0E7FB8')} />
      </View>
      {open ? ( // a flat hand with one finger that points
        <>
          <View style={at(36, 12, 13, 48, SKIN, { borderWidth: 3, borderColor: INK, borderRadius: 7 })} />
          <View style={at(20, 48, 44, 44, SKIN, { borderWidth: 3, borderColor: INK, borderRadius: 13 })}>{[0, 1].map((i) => <View key={i} style={at(9 + i * 10, 4, 3, 18, SHADE, { borderRadius: 2 })} />)}</View>
          <View style={at(12, 58, 14, 26, SKIN, { borderWidth: 3, borderColor: INK, borderRadius: 7, transform: [{ rotate: '-24deg' }] })} />
        </>
      ) : ( // a fist
        <>
          <View style={at(18, 48, 48, 44, SKIN, { borderWidth: 3, borderColor: INK, borderRadius: 12 })} />
          {[0, 1, 2, 3].map((i) => <View key={i} style={at(18 + i * 11.5, 44, 14, 24, SKIN, { borderWidth: 3, borderColor: INK, borderRadius: 7 })} />)}
          <View style={at(24, 68, 32, 14, SKIN, { borderWidth: 3, borderColor: INK, borderRadius: 7, transform: [{ rotate: '-12deg' }] })} />
        </>
      )}
    </View>
  );
}

const WHY = { LAST_MAN: 'The last man in front of goal', SERIOUS: 'Dangerous tackle', SECOND_YELLOW: 'Second yellow card', TACTICAL: 'Stopped a fast attack', REPEATED: 'One foul too many', RECKLESS: 'Wild tackle', TIME_WASTING: 'Wasting time', GOAL_HAND: 'Stopped a goal with his hands', ELBOW: 'Elbow in the face', SIMULATION: 'He dived', SCUFFLE: 'Pushing an opponent', SHIRT_OFF: 'Took off his shirt' };

// A band across the pitch with the player and his club, and the card held high
function CardPicture({ e, state, logos, width, height, color }) {
  const red = e.type === 'RED_CARD', paint = red ? C.red : YELLOW, ms = red ? 3200 : 2700, run = useRun(ms, e.seq);
  const who = state.lineups[e.side].find((p) => p.id === e.playerId), top = height * 0.9; // low, so the men in the middle stay in sight
  return (
    <>
      <Animated.View style={{ position: 'absolute', left: 0, top, width, height: 86, transform: [{ translateX: move(run, [0, 0.12, 0.88, 1], [-width, 0, 0, -width]) }] }}>
        <View style={at(0, 8, width, 70, 'rgba(9,9,14,0.95)', { borderTopWidth: 3, borderBottomWidth: 3, borderColor: paint })} />
        {[0.2, 0.35, 0.55].map((o, i) => <View key={o} style={at(width * (0.4 + i * 0.2), 11, width * 0.2, 64, paint, { opacity: o * 0.55 })} />)}
        <View style={{ position: 'absolute', left: 10, top: 14 }}><Crest name={state.clubs[e.side]} logo={logos?.[e.side]} size={50} color={color(e.side)} /></View>
        <View style={{ position: 'absolute', left: 68, top: 17, borderRadius: 8, borderWidth: 2, borderColor: C.white, overflow: 'hidden', backgroundColor: C.charcoal }}><Face id={e.playerId} size={48} style={{ borderRadius: 0 }} /></View>
        <View style={{ position: 'absolute', left: 126, top: 12, width: width - 210 }}>
          <Title size={19} color={paint} style={{ textAlign: 'left', letterSpacing: 1 }}>{red ? 'RED CARD' : 'YELLOW CARD'}</Title>
          <T style={{ fontSize: 13, fontWeight: '800' }} numberOfLines={1}>{who?.name}</T>
          <T style={{ fontSize: 10, color: '#E4E4E7' }}>{WHY[e.detail?.reason] ?? ''}</T>
        </View>
      </Animated.View>
      <Animated.View style={{ position: 'absolute', right: 0, top: top - 6, transform: [{ translateY: move(run, [0, 0.1, 0.2, 0.26, 0.86, 1], [height, height, -16, 0, 0, height]) }, { rotate: move(run, [0, 0.2, 0.26, 0.32, 1], ['30deg', '-9deg', '5deg', '0deg', '0deg']) }] }}>
        <RefArm><View style={at(16, -14, 54, 72, paint, { borderWidth: 4, borderColor: INK, borderRadius: 6 })}><View style={at(5, 5, 8, 54, 'rgba(255,255,255,0.35)', { borderRadius: 3 })} />{e.detail?.reason === 'SECOND_YELLOW' ? <View style={at(-16, 10, 22, 46, YELLOW, { borderWidth: 3, borderColor: INK, borderRadius: 4 })} /> : null}</View></RefArm>
      </Animated.View>
    </>
  );
}

// The net drops over the picture and shakes, and the letters jump in one after the other
export function GoalPicture({ e, state, width, height, color, ms = 2150 }) {
  const run = useRun(ms, e.seq), own = color(e.side), who = state.lineups[e.side].find((p) => p.id === e.playerId);
  const size = 26, wide = Math.ceil(width / size) + 1, tall = 6;
  return (
    <>
      <Animated.View style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: own, opacity: move(run, [0, 0.03, 0.14, 1], [0, 0.55, 0, 0]) }} />
      <Animated.View style={{ position: 'absolute', left: -8, top: height * 0.12, width: width + 16, height: tall * size, overflow: 'hidden', transform: [{ translateY: move(run, [0, 0.08, 0.13, 0.18, 0.23, 0.88, 1], [-height, 8, -7, 4, 0, 0, -height]) }, { rotate: move(run, [0, 0.13, 0.2, 0.27, 1], ['0deg', '-1.5deg', '1.5deg', '0deg', '0deg']) }] }}>
        <View style={at(0, 0, width + 16, tall * size, 'rgba(6,6,12,0.5)')} />
        {Array.from({ length: wide * tall }, (_, i) => <View key={i} style={at((i % wide) * size + (Math.floor(i / wide) % 2 ? size / 2 : 0) - size / 2, Math.floor(i / wide) * size * 0.98, size * 0.76, size * 0.76, 'transparent', { borderWidth: 2, borderColor: 'rgba(226,232,240,0.62)', transform: [{ rotate: '45deg' }] })} />)}
      </Animated.View>
      <View style={{ position: 'absolute', left: 0, right: 0, top: height * 0.12 + 32, alignItems: 'center' }}>
        <View style={{ flexDirection: 'row', gap: 5 }}>
          {['G', 'O', 'A', 'L'].map((letter, i) => (
            <Animated.View key={i} style={{ transform: [{ translateY: move(run, [0, 0.1 + i * 0.035, 0.17 + i * 0.035, 0.22 + i * 0.035, 0.88, 1], [-height, -height, 9, 0, 0, -height]) }] }}>
              <View style={{ width: 48, height: 56, borderRadius: 8, borderWidth: 4, borderColor: INK, backgroundColor: own, alignItems: 'center', justifyContent: 'center' }}><T style={{ fontSize: 38, lineHeight: 44, fontWeight: '900', color: own === C.lime ? C.black : C.white }}>{letter}</T></View>
            </Animated.View>
          ))}
        </View>
        <Animated.View style={{ marginTop: 8, opacity: move(run, [0, 0.26, 0.32, 0.86, 0.92, 1], [0, 0, 1, 1, 0, 0]), flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: INK, borderRadius: 10, borderWidth: 2, borderColor: own, paddingVertical: 4, paddingHorizontal: 10 }}>
          <Face id={e.playerId} size={34} /><View><T style={{ fontWeight: '900', fontSize: 14 }}>{who?.name}</T><T style={{ fontSize: 11, color: C.muted }}>{state.clubs[e.side]} · {e.minute}'</T>{e.detail?.late ? <T style={{ fontSize: 12, fontWeight: '900', color: own }}>{e.detail.late === 'WINNER' ? 'LAST-MINUTE WINNER!' : 'LAST-MINUTE EQUALISER!'}</T> : null}</View>
        </Animated.View>
      </View>
      {Array.from({ length: 18 }, (_, i) => { const a = i / 18 * Math.PI * 2, far = 70 + scatter(i, 9) * 90; return <Animated.View key={i} style={{ position: 'absolute', left: width / 2, top: height * 0.38, width: 6, height: 10, borderRadius: 1, backgroundColor: PAPER[i % PAPER.length], opacity: move(run, [0, 0.16, 0.18, 0.5, 0.6, 1], [0, 0, 1, 1, 0, 0]), transform: [{ translateX: move(run, [0, 0.16, 0.55, 1], [0, 0, Math.cos(a) * far, Math.cos(a) * far]) }, { translateY: move(run, [0, 0.16, 0.35, 0.6, 1], [0, 0, Math.sin(a) * far * 0.6, Math.sin(a) * far * 0.6 + 60, Math.sin(a) * far * 0.6 + 60]) }, { rotate: `${i * 47}deg` }] }} />; })}
    </>
  );
}

const Band = ({ run, width, top, color, title, text, side = 'left' }) => (
  <Animated.View style={{ position: 'absolute', top, left: 0, width, transform: [{ translateX: move(run, [0, 0.14, 0.86, 1], [-width, 0, 0, -width]) }] }}>
    <View style={{ backgroundColor: 'rgba(9,9,14,0.94)', borderTopWidth: 3, borderBottomWidth: 3, borderColor: color, paddingVertical: 8, paddingLeft: side === 'left' ? 16 : 104, paddingRight: side === 'left' ? 104 : 16, minHeight: 62, justifyContent: 'center' }}>
      <Title size={22} color={color} style={{ textAlign: 'left' }}>{title}</Title><T style={{ fontSize: 12, fontWeight: '700' }} numberOfLines={2}>{text}</T>
    </View>
  </Animated.View>
);

// He points to the spot
function PenaltyPicture({ e, state, width, height }) {
  const run = useRun(2200, e.seq), who = state.lineups[e.side].find((p) => p.id === e.playerId);
  return (
    <>
      <Band run={run} width={width} top={height * 0.36} color={YELLOW} title="PENALTY" text={e.detail?.hand ? 'Stopped with the hands' : `${splitName(who?.name ?? '')[1]} was fouled`} />
      <Animated.View style={{ position: 'absolute', right: 26, top: height * 0.2, transform: [{ translateX: move(run, [0, 0.14, 0.86, 1], [200, 0, 0, 200]) }, { rotate: move(run, [0, 0.16, 0.24, 0.32, 1], ['0deg', '-72deg', '-54deg', '-62deg', '-62deg']) }] }}><RefArm open /></Animated.View>
    </>
  );
}

function FlagPicture({ e, state, width, height }) {
  const run = useRun(2300, e.seq), who = state.lineups[e.side].find((p) => p.id === e.playerId);
  return (
    <>
      <Band run={run} width={width} top={height * 0.36} color="#F97316" title="OFFSIDE" text={`${splitName(who?.name ?? '')[1]} · ${e.detail.metres.toFixed(2)} m`} />
      <Animated.View style={{ position: 'absolute', right: 0, top: height * 0.4, transform: [{ translateY: move(run, [0, 0.16, 0.86, 1], [height, 0, 0, height]) }, { rotate: move(run, [0, 0.16, 0.26, 0.36, 0.46, 1], ['0deg', '14deg', '-10deg', '7deg', '0deg', '0deg']) }] }}>
        <RefArm>
          <View style={at(39, -58, 7, 112, '#E4E4E7', { borderWidth: 2, borderColor: INK, borderRadius: 3 })} />
          <View style={at(-22, -58, 62, 46, YELLOW, { borderWidth: 3, borderColor: INK, overflow: 'hidden' })}><View style={at(0, 0, 29, 21, '#EA580C')} /><View style={at(29, 21, 30, 22, '#EA580C')} /></View>
        </RefArm>
      </Animated.View>
    </>
  );
}

// The fourth official's board: off in red, on in lime
function BoardPicture({ e, state, width, height }) {
  const run = useRun(2300, e.seq), team = state.lineups[e.side], on = team.find((p) => p.id === e.playerId), off = team.find((p) => p.id === e.detail?.out);
  return (
    <Animated.View style={{ position: 'absolute', left: (width - 250) / 2, top: height * 0.24, width: 250, transform: [{ translateY: move(run, [0, 0.14, 0.2, 0.86, 1], [height, -8, 0, 0, height]) }] }}>
      <View style={{ borderRadius: 12, borderWidth: 4, borderColor: '#3F3F46', backgroundColor: INK, padding: 8, gap: 6 }}>
        <T style={{ textAlign: 'center', fontSize: 11, fontWeight: '800', color: C.muted }} numberOfLines={1}>{state.clubs[e.side]}</T>
        <View style={{ flexDirection: 'row', gap: 6 }}>
          {[[off, C.red, '▼ OFF'], [on, C.lime, '▲ ON']].map(([p, color, word]) => (
            <View key={word} style={{ flex: 1, alignItems: 'center', borderRadius: 8, backgroundColor: '#18181B', paddingVertical: 4 }}>
              <T style={{ fontSize: 38, lineHeight: 44, fontWeight: '900', color, textShadowColor: color, textShadowRadius: 10, textShadowOffset: { width: 0, height: 0 } }}>{p?.number ?? '–'}</T>
              <T style={{ fontSize: 12, fontWeight: '700' }} numberOfLines={1}>{splitName(p?.name ?? '')[1]}</T><T style={{ fontSize: 9, fontWeight: '800', color }}>{word}</T>
            </View>
          ))}
        </View>
      </View>
      <View style={{ alignSelf: 'center', width: 12, height: 60, backgroundColor: '#3F3F46' }} />
    </Animated.View>
  );
}

// Minutes the referee adds, held up on the board
function TimePicture({ e, width, height }) {
  const run = useRun(2200, e.seq);
  return (
    <Animated.View style={{ position: 'absolute', left: (width - 150) / 2, top: height * 0.26, width: 150, alignItems: 'center', transform: [{ translateY: move(run, [0, 0.14, 0.2, 0.86, 1], [height, -8, 0, 0, height]) }] }}>
      <View style={{ width: 150, borderRadius: 12, borderWidth: 4, borderColor: '#3F3F46', backgroundColor: INK, padding: 6, alignItems: 'center' }}>
        <T style={{ fontSize: 48, lineHeight: 54, fontWeight: '900', color: C.lime, textShadowColor: C.lime, textShadowRadius: 12, textShadowOffset: { width: 0, height: 0 } }}>+{e.detail.minutes}</T>
        <T style={{ fontSize: 11, fontWeight: '800', color: C.muted }}>ADDED TIME</T>
      </View>
      <View style={{ width: 12, height: 70, backgroundColor: '#3F3F46' }} />
    </Animated.View>
  );
}

function HurtPicture({ e, state, width, height }) {
  const run = useRun(3000, e.seq), who = state.lineups[e.side].find((p) => p.id === e.playerId);
  return (
    <>
      <Band run={run} width={width} top={height * 0.36} color={C.redSoft} title="INJURY" text={`${splitName(who?.name ?? '')[1]} cannot go on.`} />
      <Animated.View style={{ position: 'absolute', right: 20, top: height * 0.36 - 4, transform: [{ scale: move(run, [0, 0.12, 0.2, 0.5, 0.86, 1], [0, 0, 1.15, 1, 1, 0]) }] }}>
        <View style={{ width: 72, height: 72, borderRadius: 16, borderWidth: 4, borderColor: INK, backgroundColor: C.white }}><View style={at(26, 9, 12, 46, C.red, { borderRadius: 2 })} /><View style={at(9, 26, 46, 12, C.red, { borderRadius: 2 })} /></View>
      </Animated.View>
    </>
  );
}

// The referee close up: cheeks full, brows down, and the whistle goes
function WhistlePicture({ e, width, height }) {
  const run = useRun(1500, e.seq), blow = move(run, [0, 0.16, 0.24, 0.32, 0.4, 0.5, 1], [1, 1, 1.12, 1, 1.12, 1, 1]);
  return (
    <Animated.View style={{ position: 'absolute', left: 10, top: height - 104, transform: [{ translateX: move(run, [0, 0.12, 0.86, 1], [-130, 0, 0, -130]) }] }}>
      <View style={{ width: 92, height: 92, borderRadius: 18, borderWidth: 3, borderColor: '#FACC15', backgroundColor: '#0E3A2A', overflow: 'hidden' }}>
        <View style={at(12, 66, 62, 40, '#38BDF8', { borderRadius: 14, borderWidth: 2, borderColor: INK })} />
        <View style={at(20, 14, 46, 54, '#CE9466', { borderRadius: 21, borderWidth: 2, borderColor: INK, overflow: 'hidden' })}>
          <View style={at(-2, -2, 50, 14, '#17120F')} />
          {[[7, 16], [24, -16]].map(([l, turn]) => <View key={l} style={at(l, 17, 13, 3.4, '#17120F', { transform: [{ rotate: `${turn}deg` }] })} />)}
          {[11, 27].map((l) => <View key={l} style={at(l, 23, 5, 6, INK, { borderRadius: 3 })} />)}
        </View>
        {[17, 49].map((l) => <Animated.View key={l} style={at(l, 43, 20, 18, '#DDA07A', { borderRadius: 10, borderWidth: 1.5, borderColor: INK, transform: [{ scale: blow }] })} />)}
        <View style={at(38, 47, 30, 11, '#FACC15', { borderRadius: 5, borderWidth: 2, borderColor: INK })} />
        {[0, 1, 2].map((i) => <Animated.View key={i} style={at(70 + i * 3, 36 + i * 11, 13, 3, '#FFFFFF', { opacity: move(run, [0, 0.16, 0.2, 0.52, 0.6, 1], [0, 0, 1, 1, 0, 0]), transform: [{ rotate: `${-28 + i * 28}deg` }] })} />)}
      </View>
      <View style={{ alignSelf: 'center', marginTop: -14, backgroundColor: INK, borderRadius: 6, borderWidth: 1.5, borderColor: '#FACC15', paddingHorizontal: 9 }}><T style={{ fontSize: 13, fontWeight: '900', color: '#FACC15' }}>FOUL!</T></View>
    </Animated.View>
  );
}

const PICTURES = { FOUL: WhistlePicture, INJURY: HurtPicture, ADDED_TIME: TimePicture, GOAL: GoalPicture, YELLOW_CARD: CardPicture, RED_CARD: CardPicture, PENALTY_AWARDED: PenaltyPicture, OFFSIDE: FlagPicture, SUBSTITUTION: BoardPicture };
export function Picture({ e, ...rest }) {
  const Shape = PICTURES[e.type];
  return <View pointerEvents="none" style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]} accessibilityLiveRegion="assertive"><Shape e={e} {...rest} /></View>;
}
