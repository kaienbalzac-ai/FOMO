import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { Animated, Platform, Pressable, StyleSheet, View } from 'react-native';
import { STARTER } from '../ground';
import { flagNow, moveOfficials, offsideNow } from '../officials';
import { loadChoice, saveChoice } from '../storage';
import { isStruggling } from '../matchReport';
import { C } from '../theme';
import { T } from '../ui';
import { focusOf, hurtOnes, lookOf, medicsNow, noteNow, refereeNow, pictureNow, poses, silentCheck, wordNow } from '../matchArt';
import { shownAt, varNow } from '../liveState';
import { endsSwapped } from '../matchView';
import Figure from './MatchFigure';
import { Picture } from './MatchArt';
import StadiumBowl from './StadiumBowl';

const YELLOW = '#FACC15', LINE = 'rgba(226,240,230,0.55)', WORN = '#6B5A34';
const disc = (size) => ({ position: 'absolute', left: -size / 2, top: -size / 2, width: size, height: size, borderRadius: size / 2 });
const LIFT = 1.5; // the ball is drawn higher on the screen the higher it flies
const DEPTH = 2.2, GOAL_TOP = (34 - 3.66) / 68, GOAL_HEIGHT = 7.32 / 68;

const Ends = createContext(false); // true after half time, when the picture is turned round
// Glides from one position to the next, so nothing jumps
export function Mover({ x: x0, y: y0, up = 0, z, area, ms, children }) {
  const swapped = useContext(Ends), x = swapped ? 105 - x0 : x0, y = swapped ? 68 - y0 : y0;
  const to = { x: x / 105 * area.width, y: y / 68 * area.height - up * LIFT * area.height / 68 };
  const place = useRef(null);
  place.current ??= new Animated.ValueXY(to);
  useEffect(() => {
    const move = Animated.timing(place.current, { toValue: { x: to.x, y: to.y }, duration: ms, easing: (t) => t, useNativeDriver: Platform.OS !== 'web' });
    move.start();
    return () => move.stop();
  }, [to.x, to.y, ms]); // eslint-disable-line react-hooks/exhaustive-deps
  return <Animated.View style={{ position: 'absolute', left: 0, top: 0, width: 0, height: 0, zIndex: z, transform: place.current.getTranslateTransform() }}>{children}</Animated.View>;
}

// Posts and net, outside the line. The net shakes when a goal goes in.
function Goal({ right, area, shake, color }) {
  const width = DEPTH / 105 * area.width, height = GOAL_HEIGHT * area.height;
  const move = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!shake) return;
    move.setValue(1);
    Animated.spring(move, { toValue: 0, friction: 3, tension: 120, useNativeDriver: Platform.OS !== 'web' }).start();
  }, [shake, move]);
  const push = move.interpolate({ inputRange: [-1, 1], outputRange: right ? [-3, 3] : [3, -3] }), belly = move.interpolate({ inputRange: [-1, 0, 1], outputRange: [0.8, 1, 2.2] });
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: GOAL_TOP * area.height, height, width, ...(right ? { left: area.width } : { left: -width }) }}>
      <Animated.View style={[StyleSheet.absoluteFill, { transform: [{ translateX: push }, { scaleX: belly }], backgroundColor: 'rgba(255,255,255,0.14)', borderColor: color, borderWidth: 1.5, ...(right ? { borderTopRightRadius: 4, borderBottomRightRadius: 4 } : { borderTopLeftRadius: 4, borderBottomLeftRadius: 4 }) }]}>
        {[0.14, 0.28, 0.42, 0.57, 0.71, 0.85].map((f) => <View key={f} style={{ position: 'absolute', left: 0, right: 0, top: `${f * 100}%`, height: 1, backgroundColor: 'rgba(255,255,255,0.4)' }} />)}
        <View style={{ position: 'absolute', top: 0, bottom: 0, left: '50%', width: 1, backgroundColor: 'rgba(255,255,255,0.3)' }} />
      </Animated.View>
      {[0, 1].map((i) => <View key={i} style={{ position: 'absolute', width: 5, height: 5, borderRadius: 3, backgroundColor: C.white, ...(right ? { left: -2.5 } : { right: -2.5 }), ...(i ? { bottom: -2.5 } : { top: -2.5 }) }} />)}
      <View style={{ position: 'absolute', top: 0, bottom: 0, width: 2, backgroundColor: C.white, ...(right ? { left: -1 } : { right: -1 }) }} />
    </View>
  );
}

// Where the grass is worn: in front of both goals, around the middle and along the wings
const PUDDLES = [[7, 44, 5, 4], [90, 53, 4, 5], [46, 47, 6, 4], [54, 55, 4, 3], [33, 28, 4, 3], [68, 72, 5, 4]]; // where the water stands when it keeps raining
const PATCHES = [[4, 50, 11, 40, 0.32], [5, 50, 7, 24, 0.35], [96, 50, 11, 40, 0.32], [95, 50, 7, 24, 0.35], [50, 50, 17, 24, 0.26], [47, 53, 8, 13, 0.29], [36, 46, 20, 18, 0.16], [66, 56, 22, 20, 0.16], [28, 14, 24, 13, 0.16], [73, 87, 24, 13, 0.16], [70, 20, 13, 13, 0.13], [30, 80, 14, 15, 0.13]];

function Lines({ mud = 0 }) {
  const box = (right, w, h) => <View key={`${right}${w}`} style={[s.box, { width: `${w / 105 * 100}%`, height: `${h / 68 * 100}%`, top: `${(68 - h) / 136 * 100}%` }, right ? { right: 0, borderRightWidth: 0 } : { left: 0, borderLeftWidth: 0 }]} />;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {[1, 3, 5, 7, 9].map((i) => <View key={i} style={{ position: 'absolute', top: 0, bottom: 0, left: `${i * 10}%`, width: '10%', backgroundColor: '#26643A' }} />)}
      {PATCHES.map(([x, y, w, h, o], i) => <View key={`w${i}`} style={{ position: 'absolute', left: `${x - w / 2}%`, top: `${y - h / 2}%`, width: `${w}%`, height: `${h}%`, borderRadius: 999, backgroundColor: mud ? '#5A3E22' : WORN, opacity: Math.min(0.75, o * (1 + mud * 1.4)) }} />)}
      {mud > 0.15 ? PUDDLES.map(([x, y, w, h], i) => <View key={`p${i}`} style={{ position: 'absolute', left: `${x}%`, top: `${y}%`, width: `${w}%`, height: `${h}%`, borderRadius: 999, backgroundColor: '#8FB4CC', borderWidth: 1, borderColor: '#5A3E22', opacity: mud * 0.4 }} />) : null}
      <View style={s.half} /><View style={s.circle} />
      {[false, true].flatMap((right) => [box(right, 16.5, 40.3), box(right, 5.5, 18.3)])}
      {[11, 94, 52.5].map((x) => <View key={x} style={{ position: 'absolute', left: `${x / 105 * 100}%`, top: '50%', width: 3, height: 3, marginLeft: -1.5, marginTop: -1.5, borderRadius: 2, backgroundColor: LINE }} />)}
      {[{ left: -5, top: -5 }, { right: -5, top: -5 }, { left: -5, bottom: -5 }, { right: -5, bottom: -5 }].map((at, i) => <View key={i} style={[s.corner, at]} />)}
    </View>
  );
}

function Officials({ swapped, frame, area, ms, off, card, checking, acts, spot, away }) {
  const at = useRef(null);
  if (at.current?.tick !== frame.tick) at.current = moveOfficials(at.current, frame, { spot, away });
  const seen = flagNow(frame), over = seen && swapped ? { ...seen, way: -seen.way } : seen, sx = (x) => (swapped ? 105 - x : x);
  // A ball over the line: the flag points the way the throw-in goes, to the corner or to the goal
  const flag = (up, who) => (over?.who === who && !up ? <View style={{ position: 'absolute', left: over.way > 0 ? 4 : -16, top: -20, width: 13, height: 1.5, backgroundColor: '#FFFFFF' }}><View style={{ position: 'absolute', left: over.way > 0 ? 6 : -4, top: -7, width: 11, height: 8, backgroundColor: '#F97316' }} /></View> : up ? <><View style={{ position: 'absolute', left: 4, top: -24, width: 1.5, height: 16, backgroundColor: '#FFFFFF' }} /><View style={{ position: 'absolute', left: 5, top: -25, width: 11, height: 8, backgroundColor: '#F97316' }} /></>
    : <View style={{ position: 'absolute', left: 5, top: -11, width: 6, height: 5, backgroundColor: '#FACC15' }} />);
  return ['referee', 'near', 'far'].map((who) => (
    <Mover key={who} x={at.current[who].x} y={at.current[who].y} area={area} ms={ms}>
      <Figure id={who} x={sx(at.current[who].x)} y={at.current[who].y} shirt="#38BDF8" shorts="#111118" small tick={frame.tick} pose={who === 'referee' ? (card ? 'CARD' : checking ? 'EAR' : acts?.pose) : over?.who === who ? 'POINTING' : null} whistle={who === 'referee' && !card && !!acts?.whistle} mood={who === 'referee' && card ? 'ANGRY' : null} card={who === 'referee' ? card : null} />{who === 'referee' ? null : flag(off && who === (off.side === 'home' ? 'far' : 'near'), who)}
    </Mover>
  ));
}

function Rain({ area }) {
  const fall = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(fall, { toValue: 1, duration: 700, easing: (t) => t, useNativeDriver: Platform.OS !== 'web' }));
    loop.start();
    return () => loop.stop();
  }, [fall]);
  const drop = fall.interpolate({ inputRange: [0, 1], outputRange: [-area.height, 0] });
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { overflow: 'hidden', backgroundColor: 'rgba(80,110,160,0.14)' }]}>
      <Animated.View style={{ position: 'absolute', left: 0, right: 0, top: 0, height: area.height * 2, transform: [{ translateY: drop }] }}>
        {Array.from({ length: 44 }, (_, i) => { const n = i % 22; return <View key={i} style={{ position: 'absolute', left: `${(n * 37) % 100}%`, top: (i < 22 ? 0 : area.height) + ((n * 61) % 100) / 100 * area.height, width: 1, height: 9, backgroundColor: 'rgba(200,220,255,0.45)' }} />; })}
      </Animated.View>
    </View>
  );
}

// The word over a player who did something good, with a bolt that points at him
function Word({ word, x, y, area }) {
  const at = useRef(new Animated.Value(0)).current;
  useEffect(() => { at.setValue(0); Animated.spring(at, { toValue: 1, friction: 5, tension: 160, useNativeDriver: Platform.OS !== 'web' }).start(); }, [word.tick, at]);
  const width = word.text.length * 5 + 14, px = x / 105 * area.width, left = Math.min(area.width - width / 2 - 2, Math.max(width / 2 + 2, px)) - px, low = y < 14;
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: px, top: y / 68 * area.height + (low ? 14 : -48), zIndex: 300 }}>
      <Animated.View style={{ transform: [{ scale: at }] }}>
        <View style={{ position: 'absolute', left: left - width / 2, top: low ? 8 : 0, width, height: 14, backgroundColor: '#0B0B10', borderLeftWidth: 3, borderLeftColor: C.lime, alignItems: 'center', justifyContent: 'center', transform: [{ skewX: '-14deg' }] }}><T style={{ fontSize: 8, lineHeight: 10, fontWeight: '900', color: C.white, letterSpacing: 0.4 }}>{word.text}</T></View>
        {[[-1, 14, 3, 7, 20], [1, 18, 3, 7, -20]].map(([l, t, w, h, turn], i) => low ? null : <View key={i} style={{ position: 'absolute', left: l, top: t, width: w, height: h, backgroundColor: '#0B0B10', transform: [{ rotate: `${turn}deg` }] }} />)}
        {[0, 1, 2, 3].map((i) => <View key={`d${i}`} style={{ position: 'absolute', left: left + (i % 2 ? 1 : -1) * (width / 2 + 4 + i * 2), top: 2 + i * 3, width: 3, height: 3, backgroundColor: i % 2 ? C.lime : '#0B0B10' }} />)}
      </Animated.View>
    </View>
  );
}

const CAMERA_KEY = 'fomo.camera';
// Moves in when the ball is near a goal and follows it, the way a match looks on television
function useCamera(frame, area, target) {
  const [on, setOn] = useState(true);
  const at = useRef({ x: 0, y: 0, zoom: 1, tick: -1 });
  useEffect(() => { loadChoice(CAMERA_KEY).then((x) => { if (x === 'wide') setOn(false); }); }, []);
  const near = on && frame && frame.phase !== 'PRE_MATCH' ? (target.close ? 2.2 : Math.abs(target.x - 52.5) > 30 ? 2 : 1.7) : 1;
  if (frame && area && at.current.tick !== frame.tick) {
    const zoom = near, c = at.current;
    // How far the picture may slide without showing what is outside it
    const room = (size) => size * (zoom - 1) / 2;
    const slide = (part, size) => Math.min(room(size), Math.max(-room(size), -(part - 0.5) * size * zoom));
    const to = { x: slide(target.x / 105, area.width), y: slide(target.y / 68, area.height) };
    at.current = { tick: frame.tick, x: c.x + (to.x - c.x) * 0.14, y: c.y + (to.y - c.y) * 0.14, zoom: c.zoom + (zoom - c.zoom) * 0.1 };
  }
  const { x, y, zoom } = at.current;
  return { on, near: near > 1, style: { transform: [{ translateX: x }, { translateY: y }, { scale: zoom }], ...(Platform.OS === 'web' && { transitionProperty: 'transform', transitionDuration: '120ms', transitionTimingFunction: 'linear' }) },
    toggle: () => { setOn(!on); saveChoice(CAMERA_KEY, on ? 'wide' : 'follow'); } };
}

// Your side is always lime; a yellow dot marks a player who is struggling. The small bar is his energy.
// `ms` is the time between frames; `star` marks one player; `numbers` maps a player to his shirt number.
export default function MatchPitch({ frame, mine, onPick, live, ordered, ms = 100, star = null, ground = STARTER, mood = 0, numbers = null, goals = 0, events = null, weather = 'CLEAR', people = null, state = null, logos = null, children }) {
  const [area, setArea] = useState(null);
  const [view, setView] = useState(null); // the whole picture, stands included
  const swapped = endsSwapped(events), sx = (x) => (swapped ? 105 - x : x), sy = (y) => (swapped ? 68 - y : y);
  const focus = frame ? focusOf(frame, events) : null;
  const camera = useCamera(frame, area, focus && { ...focus, x: sx(focus.x), y: sy(focus.y) });
  const own = (p) => p.side === mine;
  const off = offsideNow(events, frame);
  const stand = poses(frame, events), picture = state ? pictureNow(state) : null, quiet = state ? silentCheck(state) : null, checking = state ? varNow(state) : null;
  const note = state ? noteNow(state) : null, hurt = hurtOnes(events);
  const foul = events?.findLast((e) => e.type === 'FOUL'), foulSpot = foul && frame && frame.tick >= shownAt(events, foul) && frame.tick - shownAt(events, foul) < 60 ? frame.ball : null;
  const celebrating = frame ? focusOf(frame, events).close : false;
  const word = useRef(null), trail = useRef([]);
  const saying = wordNow(frame, word.current);
  if (saying) word.current = saying;
  if (word.current && frame && frame.tick < word.current.tick) word.current = null; // a replay that went back
  const speaker = saying && frame.players.find((p) => p.id === saying.playerId);
  // The last places of the ball, for the puffs of dust behind a hard one
  const past = trail.current;
  if (frame && past.at(-1)?.tick !== frame.tick) {
    if (past.length && (frame.tick < past.at(-1).tick || frame.tick - past.at(-1).tick > 30)) past.length = 0;
    past.push({ tick: frame.tick, x: frame.ball.x, y: frame.ball.y, z: frame.ball.z });
    if (past.length > 7) past.shift();
  }
  const pace = past.length > 1 ? Math.hypot(past.at(-1).x - past.at(-2).x, past.at(-1).y - past.at(-2).y) / Math.max(1, past.at(-1).tick - past.at(-2).tick) * 20 : 0;
  // A ball that suddenly runs was kicked: the man who stood over it swings his leg
  const kick = useRef(null), was = past.at(-2), before = past.at(-3);
  if (frame && was && before && pace > 8 && kick.current?.tick !== was.tick) {
    const slow = Math.hypot(was.x - before.x, was.y - before.y) / Math.max(1, was.tick - before.tick) * 20;
    const by = pace - slow > 7 ? frame.players.reduce((best, p) => { const far = Math.hypot(p.x - was.x, p.y - was.y); return far < 2.6 && (!best || far < best.far) ? { id: p.id, far } : best; }, null) : null;
    if (by) kick.current = { id: by.id, tick: was.tick };
  }
  if (kick.current && frame && frame.tick - kick.current.tick < 8 && frame.tick >= kick.current.tick && [undefined, 'ARM_UP', 'WAIT', 'CALL', 'HOLD'].includes(stand.get(kick.current.id))) stand.set(kick.current.id, 'KICK');
  const side = (who) => (who === mine ? C.lime : C.violet);
  const kit = (p) => (people?.get(p.id)?.keeper ? { shirt: own(p) ? '#FB923C' : '#F472B6', text: C.black, shorts: '#111118' } : own(p) ? { shirt: C.lime, text: C.black, shorts: '#F4F4F5' } : { shirt: C.violet, text: C.white, shorts: '#1E1235' });
  const energy = (p) => (frame.phase === 'PRE_MATCH' ? null : live?.get(p.id)?.energy ?? null);
  const right = frame ? sx(frame.ball.x) > 52.5 : false;
  const high = frame ? Math.min(frame.ball.z, 6) : 0;
  return (
    <Ends.Provider value={swapped}>
    <View>
      <View onLayout={(e) => setView(e.nativeEvent.layout)} style={{ marginHorizontal: -14, overflow: 'hidden', borderRadius: 18 }}>
        <View style={camera.style}>
          <StadiumBowl ground={ground ?? STARTER} mood={mood}>
            <View style={s.pitch} onLayout={(e) => setArea(e.nativeEvent.layout)} accessibilityLabel="2D pitch with both teams and the ball">
              <View style={[StyleSheet.absoluteFill, { overflow: 'hidden', borderWidth: 1, borderColor: LINE }]}><Lines mud={weather === 'RAIN' ? Math.min(1, (state?.minute ?? 0) / 90) : 0} /></View>
              {area ? <><Goal area={area} shake={right ? 0 : goals} color={side(swapped ? 'away' : 'home')} /><Goal right area={area} shake={right ? goals : 0} color={side(swapped ? 'home' : 'away')} /></> : null}
              {area ? [[0, 0], [105, 0], [0, 68], [105, 68]].map(([x, y]) => <View key={`${x}-${y}`} pointerEvents="none" style={{ position: 'absolute', left: x / 105 * area.width - 0.75, top: y / 68 * area.height - 15, width: 1.5, height: 15, backgroundColor: C.white }}><View style={{ position: 'absolute', left: x ? -8 : 1.5, top: 0, width: 8, height: 6, backgroundColor: YELLOW }} /></View>) : null}
              {area && frame ? <Mover x={frame.ball.x} y={frame.ball.y} area={area} ms={ms}><View pointerEvents="none" style={{ position: 'absolute', left: -4 - high * 0.3, top: 0, width: 8 + high * 0.6, height: 4 + high * 0.3, borderRadius: 6, backgroundColor: `rgba(0,0,0,${0.6 - high * 0.05})` }} /></Mover> : null}
              {area && frame ? <Officials swapped={swapped} frame={frame} area={area} ms={ms} off={off} checking={checking} acts={refereeNow(frame, events)} spot={foulSpot} away={celebrating} card={picture?.type === 'YELLOW_CARD' ? YELLOW : picture?.type === 'RED_CARD' ? C.red : null} /> : null}
              {area && off ? <View pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, left: sx(off.line) / 105 * area.width - 1, width: 2, backgroundColor: '#F97316' }} /> : null}
{area && pace > 9 ? past.slice(0, -1).map((p, i) => <View key={p.tick} pointerEvents="none" style={{ position: 'absolute', left: sx(p.x) / 105 * area.width - 2.5, top: (sy(p.y) / 68 - p.z * LIFT / 68) * area.height - 3, width: 3 + i * 0.7, height: 3 + i * 0.7, borderRadius: 4, backgroundColor: '#E5E7EB', opacity: 0.08 + i * 0.07 }} />) : null}
              {area && frame ? [...frame.players].sort((a, b) => own(a) - own(b)).map((p) => (
                <Mover key={p.id} x={p.x} y={p.y} z={Math.round(sy(p.y)) + (['SLIDE', 'DIVE', 'DOWN', 'RISE', 'KNEES'].includes(stand.get(p.id)) ? 80 : 0)} area={area} ms={ms}>
                  {p.id === star ? <View style={[disc(28), { top: -17, borderWidth: 2, borderColor: YELLOW }]} /> : null}
                  <Figure id={p.id} x={sx(p.x)} y={sy(p.y)} tick={frame.tick} pose={stand.get(p.id)} mood={lookOf(stand.get(p.id))} number={numbers?.get(p.id)} {...kit(p)} edge={own(p) && ordered?.(p.id) ? C.white : undefined} />
                  {own(p) && hurt.has(p.id) ? <View pointerEvents="none" style={{ position: 'absolute', left: -13, top: -23, width: 9, height: 9, borderRadius: 2, backgroundColor: C.white, borderWidth: 1, borderColor: '#0A0A0A' }}><View style={{ position: 'absolute', left: 2.5, top: 0.5, width: 2, height: 6, backgroundColor: C.red }} /><View style={{ position: 'absolute', left: 0.5, top: 2.5, width: 6, height: 2, backgroundColor: C.red }} /></View> : null}
                  {own(p) && isStruggling(live?.get(p.id)?.rating) ? <View pointerEvents="none" style={{ position: 'absolute', left: 6, top: -22, width: 6, height: 6, borderRadius: 3, backgroundColor: YELLOW, borderWidth: 1, borderColor: '#0A0A0A' }} /> : null}
                  {own(p) && camera.near && !celebrating && people?.get(p.id) ? <View pointerEvents="none" style={{ position: 'absolute', left: -30, width: 60, top: 11 }}><T style={s.name} numberOfLines={1}>{people.get(p.id).name}</T></View> : null}
                  {own(p) && energy(p) !== null ? (
                    <View pointerEvents="none" style={s.energy}><View style={{ height: 3, width: `${energy(p)}%`, backgroundColor: energy(p) < 35 ? C.redSoft : C.white }} /></View>
                  ) : null}
                  {own(p) && onPick ? <Pressable accessibilityRole="button" accessibilityLabel="Give this player an order or replace him" onPress={() => onPick(p.id)} style={[disc(34), { top: -24 }]} /> : null}
                </Mover>
              )) : null}
              {area && frame ? medicsNow(frame, events)?.map((m) => <Mover key={m.id} x={m.x} y={m.y} z={Math.round(m.y) + 90} area={area} ms={ms}><Figure id={m.id} x={sx(m.x)} y={sy(m.y)} shirt="#F8FAFC" shorts="#DC2626" number="+" text="#DC2626" tick={frame.tick} /></Mover>) : null}
              {area && frame ? (
                <Mover x={frame.ball.x} y={frame.ball.y} up={frame.ball.z} z={200} area={area} ms={ms}>
                  <View pointerEvents="none" style={[disc(7.5 + high * 0.8), { marginTop: -2, backgroundColor: C.white, borderWidth: 1, borderColor: '#0B0B10', overflow: 'hidden', transform: [{ rotate: `${Math.round((frame.ball.x + frame.ball.y) * 70)}deg` }] }]}>
                    {[[32, 32], [-8, 10], [70, -4], [74, 66], [10, 82]].map(([l, t]) => <View key={l} style={{ position: 'absolute', left: `${l}%`, top: `${t}%`, width: '34%', height: '34%', borderRadius: 2, backgroundColor: '#0B0B10' }} />)}
                  </View>
                </Mover>
              ) : null}
              {area && speaker && !picture ? <Word word={saying} x={sx(speaker.x)} y={sy(speaker.y)} area={area} /> : null}
              {area && weather === 'RAIN' ? <Rain area={area} /> : null}
              {area && (weather === 'HOT' || weather === 'NIGHT') ? <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: weather === 'HOT' ? 'rgba(250,150,40,0.10)' : 'rgba(10,14,40,0.28)' }]} /> : null}
            </View>
          </StadiumBowl>
        </View>
        {picture && view ? <Picture key={picture.seq} e={picture} state={state} logos={logos} width={view.width} height={view.height} color={side} /> : null}
        {note && !picture && !quiet ? <View pointerEvents="none" style={{ position: 'absolute', top: 10, left: 0, right: 0, alignItems: 'center' }}><View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(9,9,14,0.92)', borderRadius: 8, borderWidth: 1, borderColor: YELLOW, paddingHorizontal: 9, paddingVertical: 4 }}><T style={{ fontSize: 11, fontWeight: '900', color: YELLOW }}>{note.title}</T><T style={{ fontSize: 11, fontWeight: '700' }}>{note.takes ? `${people?.get(note.playerId)?.name ?? ''} takes it` : <>{note.playerId ? `${people?.get(note.playerId)?.name ?? ''}: ` : ''}{note.text}</>}</T></View></View> : null}
        {quiet && !picture ? <View pointerEvents="none" style={{ position: 'absolute', top: 10, left: 0, right: 0, alignItems: 'center' }}><View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(9,9,14,0.92)', borderRadius: 8, borderWidth: 1, borderColor: C.lime, paddingHorizontal: 9, paddingVertical: 4 }}><T style={{ fontSize: 11, fontWeight: '900', backgroundColor: C.white, color: C.black, paddingHorizontal: 4, borderRadius: 3, overflow: 'hidden' }}>VAR</T><T style={{ fontSize: 11, fontWeight: '700' }}>{quiet} checked. It stands.</T></View></View> : null}
        {children}
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={camera.on ? 'Use the wide camera' : 'Let the camera follow the ball'} onPress={camera.toggle} style={{ alignSelf: 'flex-end', minHeight: 32, justifyContent: 'center' }}>
        <T style={{ fontSize: 11, color: C.violetSoft, fontWeight: '700' }}>{camera.on ? 'CAMERA: FOLLOWS THE BALL' : 'CAMERA: WIDE'}</T>
      </Pressable>
    </View>
    </Ends.Provider>
  );
}

const s = StyleSheet.create({
  pitch: { width: '100%', aspectRatio: 105 / 68, backgroundColor: '#215A34' },
  half: { position: 'absolute', left: '50%', top: 0, bottom: 0, width: 1, backgroundColor: LINE },
  circle: { position: 'absolute', left: '41.3%', width: '17.4%', aspectRatio: 1, top: '36.5%', borderRadius: 999, borderWidth: 1, borderColor: LINE },
  box: { position: 'absolute', borderWidth: 1, borderColor: LINE },
  corner: { position: 'absolute', width: 10, height: 10, borderRadius: 5, borderWidth: 1, borderColor: LINE },
  name: { fontSize: 6.5, lineHeight: 8, fontWeight: '800', textAlign: 'center', textShadowColor: C.black, textShadowRadius: 2, textShadowOffset: { width: 0, height: 1 } },
  energy: { position: 'absolute', left: -8, top: 8, width: 16, height: 2.5, borderRadius: 2, overflow: 'hidden', backgroundColor: C.black },
});
