import { memo } from 'react';
import { View } from 'react-native';
import { faceOf } from '../face';

const SKIN = [['#F6D3B8', '#E3B493'], ['#E8B98F', '#D09C70'], ['#CE9466', '#B47A4E'], ['#A86F45', '#8E5933'], ['#7E4F31', '#663D24'], ['#573522', '#432818']];
const HAIR = ['#17120F', '#3A2517', '#6B4423', '#B98544', '#8C3B1E', '#4B4B52'];
const SHIRT = ['#7F3AED', '#C6FF34', '#E4E4E7', '#1D4ED8', '#B91C1C', '#0F766E'];
const GROUND = ['#24184A', '#1B2A2F', '#2A3441', '#1F3322', '#33233A', '#2B2B33'];
const SHAPE = [{ w: 46, bottom: 26 }, { w: 50, bottom: 20 }, { w: 43, bottom: 21 }]; // round, broad, long

// A flat portrait drawn from simple shapes on a 100 x 100 grid, so it stays sharp at any size
function Face({ id, size = 40, ring, style }) {
  const f = faceOf(id), k = size / 100;
  const [skin, shade] = SKIN[f.skin], hair = HAIR[f.skin > 3 ? f.hairColor % 2 : f.hairColor], shape = SHAPE[f.shape];
  const left = 50 - shape.w / 2;
  let n = 0;
  // x, y, width, height, colour, corners (one number or [topLeft, topRight, bottomRight, bottomLeft])
  const box = (x, y, w, h, color, r = 0, extra) => {
    const [a, b, c, d] = (Array.isArray(r) ? r : [r, r, r, r]).map((v) => v * k);
    return <View key={n++} style={{ position: 'absolute', left: x * k, top: y * k, width: w * k, height: h * k, backgroundColor: color, borderTopLeftRadius: a, borderTopRightRadius: b, borderBottomRightRadius: c, borderBottomLeftRadius: d, ...extra }} />;
  };
  const cap = (top, height, sides) => [
    box(left - 1, top, shape.w + 2, height, hair, [24, 24, 5, 5]),
    ...(sides ? [box(left - 2, top + 12, 6, sides, hair, [6, 0, 3, 3]), box(left + shape.w - 4, top + 12, 6, sides, hair, [0, 6, 3, 3])] : []),
  ];
  const back = { // behind the head
    4: () => [box(left - 6, 18, shape.w + 12, 56, hair, [28, 28, 12, 12])],
    5: () => [box(left - 9, 8, shape.w + 18, 48, hair, 30)],
    7: () => [box(41, 5, 18, 17, hair, 9)],
  }[f.hair]?.() ?? [];
  const front = [
    () => [],                                                                             // shaved
    () => cap(16, 14, 12),                                                                // short
    () => [...cap(17, 11, 8), box(left + 4, 12, shape.w - 14, 14, hair, [14, 4, 8, 8])],  // side parting
    () => [...cap(18, 10, 10), box(40, 7, 20, 20, hair, [10, 10, 4, 4])],                 // mohawk
    () => [box(left - 2, 15, shape.w / 2 + 2, 20, hair, [24, 4, 24, 4]), box(50, 15, shape.w / 2 + 2, 20, hair, [4, 24, 4, 24])], // long
    () => cap(15, 14, 10),                                                                // afro
    () => [...cap(17, 12, 10), ...[0, 1, 2, 3, 4].map((i) => box(left + 1 + i * (shape.w - 13) / 4, 10 + Math.abs(i - 2) * 2, 12, 14, hair, 7))], // curls
    () => cap(16, 12, 8),                                                                 // top knot
    () => cap(16, 17, 14),                                                                // fringe
    () => [box(left, 16, shape.w, 11, hair, [22, 22, 14, 14], { opacity: 0.55 })],        // buzz cut
  ][f.hair]();
  const beard = {
    3: () => [box(42, 71, 16, 7, hair, 5)],                                               // goatee
    4: () => [box(41, 59, 18, 3.5, hair, 3)],                                             // moustache
    5: () => [box(left + 1, 57, shape.w - 2, 23, hair, [8, 8, shape.bottom, shape.bottom]), box(42, 58, 16, 4, skin, 2)], // full
    6: () => [box(left + 1, 55, shape.w - 2, 25, hair, [6, 6, shape.bottom, shape.bottom], { opacity: 0.28 })], // stubble
  }[f.beard]?.() ?? [];
  const eyeY = 45, open = [5.5, 4.5, 3.5][f.eyes], browY = [37, 38.5, 36][f.brow], tilt = [0, 9, -7][f.brow];
  const mouth = [[42, 64.5, 16, 2.6, 2], [41, 63.5, 18, 5, [1, 1, 9, 9]], [44, 65, 12, 2.4, 2], [43, 63.5, 14, 3.6, [1, 1, 6, 6]]][f.mouth];
  return (
    <View accessible={false} style={[{ width: size, height: size, borderRadius: size / 2, overflow: 'hidden', backgroundColor: GROUND[f.ground] }, style]}>
      {back}
      {box(12, 84, 76, 30, SHIRT[f.shirt], [26, 26, 0, 0])}
      {box(41, 68, 18, 22, shade, [0, 0, 9, 9])}
      {box(left - 4, 44, 8, 13, shade, 5)}{box(left + shape.w - 4, 44, 8, 13, shade, 5)}
      {box(left, 18, shape.w, 62, skin, [24, 24, shape.bottom, shape.bottom])}
      {beard}
      {front}
      {[36, 57].map((x, i) => [
        box(x - 0.5, browY, 9, 2.6, HAIR[f.skin > 3 ? 0 : Math.min(f.hairColor, 2)], 2, { transform: [{ rotate: `${i ? -tilt : tilt}deg` }] }),
        box(x, eyeY, 7.5, open, '#FFFFFF', 3), box(x + 2.2, eyeY, 3.6, Math.min(open, 4), '#1C1917', 2),
      ])}
      {box(48, 50, 4.5, 8, shade, [2, 2, 3, 3])}
      {box(...mouth.slice(0, 4), f.mouth === 1 ? '#FFFFFF' : '#7A2E2E', mouth[4], f.mouth === 1 && { borderWidth: Math.max(0.5, k), borderColor: '#7A2E2E' })}
      {ring ? <View style={{ position: 'absolute', left: 0, top: 0, width: size, height: size, borderRadius: size / 2, borderWidth: 2, borderColor: ring }} /> : null}
    </View>
  );
}
export default memo(Face);
