import { useRef } from 'react';
import { View } from 'react-native';
import { faceOf } from '../face';
import { T } from '../ui';

const INK = '#0B0B10';
const SKIN = ['#F6D3B8', '#E8B98F', '#CE9466', '#A86F45', '#7E4F31', '#573522'], HAIR = ['#17120F', '#3A2517', '#6B4423', '#B98544', '#8C3B1E', '#4B4B52'];
const at = (left, top, width, height, backgroundColor, extra) => ({ position: 'absolute', left, top, width, height, backgroundColor, ...extra });

// How the whole body lies or leans, and what the arms do (degrees from hanging down)
const POSE = {
  SLIDE: { turn: 78, drop: 5, arms: [-70, 110], kick: true }, LUNGE: { turn: 24, drop: 1, arms: [-60, 60], kick: true }, STUMBLE: { turn: -30, drop: 2, arms: [120, -120] },
  DOWN: { turn: -88, drop: 6, arms: [30, -30] }, RISE: { turn: -38, drop: 5, arms: [60, -20], kick: true }, KNEES: { turn: -8, drop: 5, arms: [118, -118], folded: true },
  JUMP: { turn: 0, drop: 0, arms: [168, -168] }, HEAD: { turn: 0, drop: 0.5, arms: [196, 164] }, SORRY: { turn: 0, drop: 0, arms: [62, -62] }, PROTEST: { turn: 8, drop: 0, arms: [95, -95] }, WAIT: { turn: 0, drop: 0, arms: [28, -28], soft: true },
  // What men do while they wait. `soft` ones are dropped as soon as he runs.
  ARM_UP: { turn: 0, drop: 0, arms: [12, 176], soft: true }, HOLD: { turn: 4, drop: 0, arms: [202, 158] }, KICK: { turn: -18, drop: 0, arms: [70, -60], kick: true }, SPREAD: { turn: 0, drop: 1, arms: [98, -98] },
  CALL: { turn: 0, drop: 0, arms: [10, 166], soft: true }, POINTING: { turn: 0, drop: 0, arms: [8, -96], soft: true }, CLAP: { turn: 0, drop: 0, arms: [-52, 52], soft: true }, GUARD: { turn: 0, drop: 0, arms: [-24, 24], soft: true },
  LINK: { turn: 0, drop: 0, arms: [104, -104], soft: true }, TIRED: { turn: 16, drop: 1.5, arms: [-18, 6], soft: true }, CALM: { turn: 0, drop: 0, arms: [68, -68] }, SPOT: { turn: 0, drop: 0, arms: [10, -48] },
  // Falls: on his face, holding his shin, rolling over, holding his head. And tempers.
  FRONT: { turn: 86, drop: 6, arms: [150, 172] }, SHIN: { turn: -84, drop: 6, arms: [-28, 34], tuck: true }, ROLL: { turn: -90, drop: 6, arms: [24, -24], rolls: true, tuck: true }, FACE: { turn: -10, drop: 5, arms: [194, 166], folded: true },
  PUSH: { turn: 12, drop: 0, arms: [-88, -80], ahead: true }, HAND: { turn: 0, drop: -5, arms: [186, 174] }, PLEAD: { turn: 0, drop: 5, arms: [132, -132], folded: true }, BARE: { turn: 0, drop: 0, arms: [40, 178] }, TRUDGE: { turn: 12, drop: 0.5, arms: [4, -4] },
  WHISTLE: { turn: 0, drop: 0, arms: [12, 158] }, POINT: { turn: 0, drop: 0, arms: [10, -92] }, PLAY_ON: { turn: 0, drop: 0, arms: [96, -96] }, DIVE: { turn: 64, drop: 0, arms: [165, 195] }, CHEER: { turn: 0, drop: 0, arms: [155, -155] }, CARD: { turn: 0, drop: 0, arms: [10, 178] }, EAR: { turn: 0, drop: 0, arms: [10, -140] },
};

// A little footballer seen from above and in front: big head, shirt, arms, shorts and boots. He runs, leans, slides, falls and cheers.
export default function Figure({ id, x, y, shirt, edge = INK, shorts, text, number, small, pose, tick = 0, card, faded, mood, whistle }) {
  const last = useRef({ x, y, run: 0, way: 1, dx: 0 });
  const m = last.current, dx = x - m.x, dy = y - m.y, step = Math.hypot(dx, dy);
  if (step > 0) last.current = { x, y, run: m.run + Math.min(step, 1.2), way: Math.abs(dx) > 0.04 ? Math.sign(dx) : m.way, dx: m.dx * 0.6 + dx * 0.4 };
  const now = last.current, running = step > 0.1 && step < 3, p = running && POSE[pose]?.soft ? undefined : POSE[pose];
  // Arms and legs keep moving in the poses that are alive: cheering, jumping, arguing
  const lively = p && { CHEER: 0.45, JUMP: 0.62, PROTEST: 0.5, SPREAD: 0.4, CALL: 0.5, CLAP: 0.9, CALM: 0.35, PUSH: 0.55, PLEAD: 0.4, BARE: 0.5 }[pose], beat = lively ? tick * lively + (number ?? 0) : now.run * 2.7, swing = running || lively ? Math.sin(beat) : 0;
  const hop = pose === 'JUMP' ? Math.abs(swing) * 7 : pose === 'CHEER' ? Math.abs(swing) * 4 : Math.abs(swing) * 1.1;
  const turn = p ? (p.turn + (p.rolls ? Math.sin(tick * 0.2) * 55 : 0)) * now.way : running ? Math.max(-13, Math.min(13, now.dx * 14)) : 0;
  const face = faceOf(id), skin = SKIN[face.skin], hair = face.hair === 0 ? skin : HAIR[face.skin > 3 ? face.hairColor % 2 : face.hairColor];
  const bare = pose === 'BARE', top = bare ? skin : shirt; // he has taken it off and waves it over his head
  const arm = (side) => (p ? p.arms[side < 0 ? 0 : 1] * (p.ahead ? now.way : 1) + (lively ? swing * 14 : 0) : side * 12 + swing * 34);
  const leg = (side) => (p?.folded ? 96 * now.way : p?.tuck && side > 0 ? 82 * now.way : p?.kick ? (side > 0 ? 38 : -14) * now.way : swing * side * 32);
  return (
    <View pointerEvents="none" style={{ transform: [{ scale: small ? 0.72 : 0.88 }], opacity: faded ? 0.5 : 1 }}>
      <View style={at(-8, 3.5, 17, 5.5, 'rgba(0,0,0,0.42)', { borderRadius: 6 })} />
      <View style={{ position: 'absolute', left: -10, top: -22, width: 20, height: 28, transform: [{ translateY: (p?.drop ?? 0) - hop }, { rotate: `${turn}deg` }] }}>
        {[-1, 1].map((side) => (
          <View key={`l${side}`} style={at(8.2 + side * 2.4, 18, 3.6, 8.5, skin, { borderRadius: 1.8, borderWidth: 0.8, borderColor: INK, transform: [{ translateY: -Math.max(0, swing * side) * 1.6 }, { rotate: `${leg(side)}deg` }] })}>
            <View style={at(-0.8, 5, 3.6, 3, INK, { borderRadius: 1.4 })} />
          </View>
        ))}
        {[-1, 1].map((side) => (
          <View key={`a${side}`} style={{ position: 'absolute', left: 8.4 + side * 5.6, top: 5.5, width: 3.2, height: 13, transform: [{ rotate: `${arm(side)}deg` }] }}>
            <View style={at(0, 6.5, 3.2, 6.5, skin, { borderRadius: 1.6, borderWidth: 0.8, borderColor: INK })} />
            <View style={at(-0.3, 6, 3.8, 3.4, top, { borderRadius: 1.4, borderWidth: 0.8, borderColor: edge })} />
            {bare && side > 0 ? <View style={at(-4, 11, 11, 9, shirt, { borderRadius: 2.4, borderWidth: 0.9, borderColor: edge, transform: [{ rotate: `${swing * 40}deg` }] })} /> : null}
            {card && side > 0 ? <View style={at(-1.4, 12, 6, 8, card, { borderRadius: 1, borderWidth: 0.8, borderColor: INK })} /> : null}
          </View>
        ))}
        <View style={at(5, 17, 10, 4.4, shorts ?? shirt, { borderRadius: 1.6, borderWidth: 0.9, borderColor: INK })} />
        <View style={at(4, 10, 12, 9, top, { borderRadius: 3.4, borderWidth: 1, borderColor: edge, alignItems: 'center', justifyContent: 'center' })}>
          {number && !bare ? <T style={{ fontSize: 6.5, lineHeight: 8, fontWeight: '900', color: text }}>{number}</T> : null}
        </View>
        <View style={at(4.6, 0.5, 10.8, 10.8, skin, { borderRadius: 5.4, borderWidth: 1, borderColor: INK, overflow: 'hidden' })}>
          <View style={at(-1, -1, 11, face.hair > 3 ? 5.2 : 4, hair, { borderBottomLeftRadius: now.way > 0 ? 1 : 4, borderBottomRightRadius: now.way > 0 ? 4 : 1 })} />
          <View style={at(now.way > 0 ? 4.4 : 1.6, 5.2, 1.3, 1.6, INK, { borderRadius: 1 })} />
          <View style={at(now.way > 0 ? 7 : 4.2, 5.2, 1.3, 1.6, INK, { borderRadius: 1 })} />
          {mood === 'HAPPY' ? <View style={at(now.way > 0 ? 4.6 : 1.8, 7.2, 3.8, 2.2, '#FFFFFF', { borderWidth: 0.7, borderColor: INK, borderBottomLeftRadius: 2.2, borderBottomRightRadius: 2.2 })} /> : null}
          {mood === 'SAD' ? <View style={at(now.way > 0 ? 5 : 2.2, 7.7, 2.8, 1.6, 'transparent', { borderTopWidth: 0.9, borderColor: INK, borderTopLeftRadius: 2, borderTopRightRadius: 2 })} /> : null}
          {mood === 'PAIN' ? <View style={at(now.way > 0 ? 5.2 : 2.4, 7.1, 2.4, 2.4, '#5B1A1A', { borderWidth: 0.7, borderColor: INK, borderRadius: 1.4 })} /> : null}
          {mood === 'ANGRY' ? <><View style={at(now.way > 0 ? 4 : 1.2, 4.4, 2, 0.9, INK, { transform: [{ rotate: '24deg' }] })} /><View style={at(now.way > 0 ? 6.8 : 4, 4.4, 2, 0.9, INK, { transform: [{ rotate: '-24deg' }] })} /><View style={at(now.way > 0 ? 5 : 2.2, 7.4, 2.8, 1.7, '#5B1A1A', { borderWidth: 0.7, borderColor: INK, borderRadius: 0.8 })} /></> : null}
        </View>
        {whistle ? <>{[0, 1, 2].map((i) => <View key={i} style={at(17 + i * 2.6, 3 - i * 2.2, 3.4, 1.1, '#FFFFFF', { transform: [{ rotate: `${-34 + i * 30}deg` }] })} />)}<View style={at(12.6, 6.8, 4, 2.6, '#FACC15', { borderRadius: 1.2, borderWidth: 0.6, borderColor: INK })} /></> : null}
      </View>
    </View>
  );
}
