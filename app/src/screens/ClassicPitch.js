import { useEffect, useRef, useState } from 'react';
import { Animated, Platform, Pressable, StyleSheet, View } from 'react-native';
import { shownAt, varNow, varText } from '../liveState';
import { hurtOnes, noteNow, pictureNow } from '../matchArt';
import { ballScale, carrierOf, discSize, endsSwapped, fitPitch, lastLine, shortName, turn } from '../matchView';
import { offsideNow } from '../officials';
import { C } from '../theme';
import { T } from '../ui';

// The plain match view: the whole pitch in its real proportions, a small numbered disc for every player,
// thin lines, and a name only for the men who matter at this moment.
const WHITE = 'rgba(255,255,255,0.85)', GRASS = ['#3A7D44', '#35733E'], GOLD = '#FACC15';
const box = (left, top, width, height, extra) => ({ position: 'absolute', left, top, width, height, ...extra });

// Glides between two pictures of the match
function Glide({ x, y, z, ms, children }) {
  const place = useRef(null);
  place.current ??= new Animated.ValueXY({ x, y });
  useEffect(() => {
    const move = Animated.timing(place.current, { toValue: { x, y }, duration: ms, easing: (t) => t, useNativeDriver: Platform.OS !== 'web' });
    move.start();
    return () => move.stop();
  }, [x, y, ms]);
  return <Animated.View style={[box(0, 0, 0, 0, { zIndex: z }), { transform: place.current.getTranslateTransform() }]}>{children}</Animated.View>;
}

function Markings({ k }) {
  const line = { borderColor: WHITE, borderWidth: 1 }, area = (deep, wide, right) => box(right ? (105 - deep) * k : 0, (68 - wide) / 2 * k, deep * k, wide * k, line);
  const spot = (x) => <View key={x} style={box(x * k - 1.5, 34 * k - 1.5, 3, 3, { borderRadius: 2, backgroundColor: WHITE })} />;
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}>
      {Array.from({ length: 12 }, (_, i) => <View key={i} style={box(i * 105 / 12 * k, 0, 105 / 12 * k + 1, 68 * k, { backgroundColor: GRASS[i % 2] })} />)}
      {[false, true].map((right) => <View key={`d${right}`} style={box(right ? 78.4 * k : 16.5 * k, 24.8 * k, 10.1 * k, 18.4 * k, { overflow: 'hidden' })}><View style={box((right ? 94 - 78.4 - 9.15 : 11 - 16.5 - 9.15) * k, 0.05 * k, 18.3 * k, 18.3 * k, { ...line, borderRadius: 10 * k })} /></View>)}
      <View style={box(52.5 * k, 0, 1, 68 * k, { backgroundColor: WHITE })} />
      <View style={box((52.5 - 9.15) * k, (34 - 9.15) * k, 18.3 * k, 18.3 * k, { ...line, borderRadius: 10 * k })} />
      {[false, true].map((right) => <View key={`p${right}`}><View style={area(16.5, 40.32, right)} /><View style={area(5.5, 18.32, right)} /></View>)}
      {[11, 52.5, 94].map(spot)}
      <View style={[StyleSheet.absoluteFill, line]} />
    </View>
  );
}

const CARD = { GOAL: ['GOAL', C.lime], YELLOW_CARD: ['YELLOW CARD', GOLD], RED_CARD: ['RED CARD', '#F87171'], PENALTY_AWARDED: ['PENALTY', GOLD], SUBSTITUTION: ['SUBSTITUTION', C.white] };
// A small card in the corner, so the pitch stays in sight
function Corner({ e, state, numbers }) {
  const [title, color] = CARD[e.type] ?? [null], who = [...state.lineups.home, ...state.lineups.away].find((p) => p.id === e.playerId);
  if (!title) return null;
  const goals = e.type === 'GOAL' ? state.events.filter((x) => x.type === 'GOAL' && x.playerId === e.playerId && x.seq <= e.seq).length : 0;
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: 6, bottom: 6, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: 'rgba(9,9,14,0.94)', borderLeftWidth: 4, borderLeftColor: color, borderRadius: 6, paddingHorizontal: 9, paddingVertical: 6 }}>
      <T style={{ fontSize: 18, fontWeight: '900' }}>{numbers?.get(e.playerId) ?? ''}</T>
      <View><T style={{ fontSize: 10, fontWeight: '900', color }}>{title}{goals > 1 ? ` · HIS ${goals}${goals === 2 ? 'ND' : goals === 3 ? 'RD' : 'TH'} TODAY` : ''}</T><T style={{ fontSize: 13, fontWeight: '700' }}>{who?.name ?? state.clubs[e.side]}</T></View>
    </View>
  );
}

// For the test account: where the offside line is, where the engine sends each man, how fast he goes, and the state
function TestLayer({ frame, before, swapped, k }) {
  const turned = (p) => turn(p, swapped), players = frame.players.map(turned), was = new Map((before?.players ?? []).map((p) => [p.id, turned(p)])), span = Math.max(1, frame.tick - (before?.tick ?? frame.tick - 1)) / 20;
  const label = frame.phase === 'VAR_CHECK' ? 'VAR_CHECK' : frame.dead?.kind === 'KICK_OFF' ? 'KICK_OFF' : frame.dead ? `SET_PIECE · ${frame.dead.kind} · ${Math.max(0, frame.dead.left / 20).toFixed(1)}s` : /HALF$|^ET_/.test(frame.phase) ? 'OPEN_PLAY' : frame.phase;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {['home', 'away'].map((side) => { const x = lastLine(frame.players, side); return x === null ? null : <View key={side} style={box((swapped ? 105 - x : x) * k, 0, 0, 68 * k, { borderLeftWidth: 1, borderStyle: 'dashed', borderColor: '#F87171' })} />; })}
      {(frame.debug ?? []).map((a) => { const at = turned(a); return <View key={a.id} style={box(at.x * k - 4, at.y * k - 4, 8, 8, { borderRadius: 4, borderWidth: 1, borderColor: a.side === 'home' ? '#FDE047' : '#67E8F9' })} />; })}
      {players.map((p) => { const q = was.get(p.id); if (!q) return null; const vx = (p.x - q.x) / span, vy = (p.y - q.y) / span, long = Math.hypot(vx, vy) * k * 0.8; return long < 3 ? null : <View key={p.id} style={box(p.x * k + vx * k * 0.4 - long / 2, p.y * k + vy * k * 0.4, long, 1, { backgroundColor: '#FFFFFF', transform: [{ rotate: `${Math.atan2(vy, vx)}rad` }] })} />; })}
      <T style={{ position: 'absolute', left: 4, top: 2, fontSize: 9, fontWeight: '800', color: '#FDE047' }}>{label} · tick {frame.tick}</T>
    </View>
  );
}

const Banner = ({ tag, text, color }) => (
  <View pointerEvents="none" style={{ position: 'absolute', top: 6, left: 0, right: 0, alignItems: 'center' }}>
    <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center', backgroundColor: 'rgba(9,9,14,0.92)', borderRadius: 6, paddingHorizontal: 9, paddingVertical: 3 }}><T style={{ fontSize: 11, fontWeight: '900', color }}>{tag}</T><T style={{ fontSize: 11, fontWeight: '600' }}>{text}</T></View>
  </View>
);

// `height` limits it when the screen lies on its side. `test` draws the test layer.
export default function ClassicPitch({ frame, events = null, mine, people = null, numbers = null, state = null, ms = 100, room = null, height = Infinity, zoom = false, test = false, star = null, marks = null, onPick, onFoe, children }) {
  const [measured, setWidth] = useState(0), width = room ?? measured; // a page that lies on its side cannot be measured, so it says how much room there is
  const trail = useRef([]), last = useRef({ now: null, before: null }), lens = useRef(1);
  const { scale: k, ...size } = fitPitch(width, height), swapped = endsSwapped(events), d = discSize(k);
  const at = (p) => { const q = turn(p, swapped); return { x: q.x * k, y: q.y * k }; };
  const past = trail.current;
  if (frame && past.at(-1)?.tick !== frame.tick) {
    if (past.length && (frame.tick < past.at(-1).tick || frame.tick - past.at(-1).tick > 20)) past.length = 0;
    past.push({ tick: frame.tick, ...frame.ball });
    while (past.length > 1 && frame.tick - past[0].tick > 5) past.shift(); // a quarter of a second
  }
  if (frame && last.current.now?.tick !== frame.tick) last.current = { before: last.current.now, now: frame };
  const fast = past.length > 1 && Math.hypot(past.at(-1).x - past[0].x, past.at(-1).y - past[0].y) / Math.max(1, past.at(-1).tick - past[0].tick) * 20 > 9;
  const carrier = carrierOf(frame), picture = state ? pictureNow(state) : null, note = state ? noteNow(state) : null, checking = state ? varNow(state) : null, off = offsideNow(events, frame), hurt = hurtOnes(events);
  const scorer = picture?.type === 'GOAL' ? picture.playerId : null, named = new Set([carrier, frame?.target, frame?.dead?.takerId, scorer].filter(Boolean));
  // The soft zoom follows an attack near goal and lets go at every dead ball
  const ball = frame ? turn(frame.ball, swapped) : null, near = zoom && ball && !frame.dead && !checking && Math.abs(ball.x - 52.5) > 17.5;
  lens.current += ((near ? 1.25 : 1) - lens.current) * 0.15;
  const goal = ball ? { x: (ball.x + (ball.x > 52.5 ? 105 : 0)) / 2, y: (ball.y + 34) / 2 } : { x: 52.5, y: 34 }, slide = (part, full) => -(part - 0.5) * full * (lens.current - 1);
  const keeper = (p) => people?.get(p.id)?.keeper;
  const kit = (p) => (p.side === mine ? (keeper(p) ? ['#FB923C', C.black] : [C.lime, C.black]) : keeper(p) ? ['#F472B6', C.black] : [C.violet, C.white]);
  const own = (p) => p.side === mine;
  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ alignItems: 'center' }}>
      {width ? (
        <View style={{ ...size, overflow: 'hidden', borderRadius: 4 }} accessibilityLabel="The whole pitch with both teams and the ball">
          <View style={{ ...size, transform: [{ translateX: slide(goal.x / 105, size.width) }, { translateY: slide(goal.y / 68, size.height) }, { scale: lens.current }] }}>
            <Markings k={k} />
            {[0, 105].map((x) => <View key={x} pointerEvents="none" style={box(x ? size.width - 3 : 0, 30.34 * k, 3, 7.32 * k, { backgroundColor: C.white })} />)}
            {off ? <View pointerEvents="none" style={box((swapped ? 105 - off.line : off.line) * k - 1, 0, 2, 68 * k, { backgroundColor: '#F97316' })} /> : null}
            {fast ? past.slice(0, -1).map((p, i) => { const q = at(p); return <View key={p.tick} pointerEvents="none" style={box(q.x - 1.5, q.y - 1.5, 3, 3, { borderRadius: 2, backgroundColor: C.white, opacity: 0.15 + i * 0.13 })} />; }) : null}
            {frame ? frame.players.map((p) => {
              const q = at(p), [shirt, text] = kit(p), pick = own(p) ? onPick : onFoe;
              return (
                <Glide key={p.id} x={q.x} y={q.y} z={p.id === carrier ? 60 : own(p) ? 40 : 30} ms={ms}>
                  {p.id === carrier || p.id === star ? <View pointerEvents="none" style={box(-d / 2 - 2.5, -d / 2 - 2.5, d + 5, d + 5, { borderRadius: d, borderWidth: 2, borderColor: p.id === carrier ? C.white : GOLD })} /> : null}
                  <View pointerEvents="none" style={box(-d / 2, -d / 2, d, d, { borderRadius: d / 2, backgroundColor: shirt, borderWidth: 1, borderColor: marks?.[p.id] ? '#F87171' : C.white, alignItems: 'center', justifyContent: 'center' })}>
                    <T style={{ fontSize: d * 0.58, lineHeight: d * 0.72, fontWeight: '900', color: text }}>{numbers?.get(p.id) ?? ''}</T>
                  </View>
                  {own(p) && hurt.has(p.id) ? <T style={{ position: 'absolute', left: d / 2 - 3, top: -d / 2 - 7, fontSize: 9, lineHeight: 11, fontWeight: '900', color: '#F87171' }}>✚</T> : null}
                  {named.has(p.id) ? <View pointerEvents="none" style={box(-35 + Math.max(0, 30 - q.x) - Math.max(0, q.x - size.width + 30), q.y > size.height - 20 ? -d / 2 - 12 : d / 2 + 1, 70, 11, { alignItems: 'center' })}><T style={s.name} numberOfLines={1}>{shortName(people?.get(p.id)?.name)}</T></View> : null}
                  {pick && !keeper(own(p) ? {} : p) ? <Pressable accessibilityRole="button" accessibilityLabel={own(p) ? 'Give this player an order or replace him' : 'Watch this opponent'} onPress={() => pick(p.id)} style={box(-15, -15, 30, 30)} /> : null}
                </Glide>
              );
            }) : null}
            {frame ? (
              <Glide {...at(frame.ball)} z={80} ms={ms}>
                <View pointerEvents="none" style={box(-2.6, -1.6, 5.2, 5.2, { borderRadius: 3, backgroundColor: 'rgba(0,0,0,0.38)' })} />
                <View pointerEvents="none" style={box(-3.2, -3.2 - frame.ball.z * 2, 6.4, 6.4, { borderRadius: 4, backgroundColor: '#F8FAFC', borderWidth: 1, borderColor: '#0F172A', transform: [{ scale: ballScale(frame.ball.z) }] })} />
              </Glide>
            ) : null}
            {test && frame ? <TestLayer frame={frame} before={last.current.before} swapped={swapped} k={k} /> : null}
          </View>
          {checking ? <Banner tag="VAR" color="#38BDF8" text={varText(state).replace('VAR CHECK · ', 'Checking: ')} /> : note && !picture ? <Banner tag={note.title} color={GOLD} text={note.takes ? `${shortName(people?.get(note.playerId)?.name)} takes it` : note.text} /> : null}
          {picture && frame.tick - shownAt(events, picture) < 90 ? <Corner e={picture} state={state} numbers={numbers} /> : null}
          {children}
        </View>
      ) : <View style={{ height: 200 }} />}
    </View>
  );
}

const s = StyleSheet.create({
  name: { fontSize: 9, lineHeight: 11, fontWeight: '800', color: C.white, textShadowColor: C.black, textShadowRadius: 2, textShadowOffset: { width: 0, height: 1 } },
});
