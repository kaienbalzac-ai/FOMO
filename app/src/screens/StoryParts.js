import { Image, StyleSheet, View } from 'react-native';
import { favouriteCorner, goalSpot, goalZones, shortClub, splitName } from '../story';
import { C } from '../theme';
import { Muted, Row, T } from '../ui';
import Face from './Face';

export const GOLD = '#E8BE3F';
export const PAPER = { sheet: '#FBFAF6', edge: '#E7C6C6', ink: '#1F1B3A', soft: '#6B6785', line: '#CFCBDD', mark: '#F3D25B', red: '#B3261E' };

// The club's own logo, or its first letters
export function Badge({ name, logo, size = 40, style }) {
  return (
    <View style={[{ width: size, height: size, borderRadius: size / 2, borderWidth: 2, borderColor: C.black, backgroundColor: C.white, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }, style]}>
      {logo ? <Image source={{ uri: logo }} resizeMode="contain" style={{ width: '82%', height: '82%' }} /> : <T style={{ color: PAPER.ink, fontSize: size * 0.27, fontWeight: '800' }}>{shortClub(name)}</T>}
    </View>
  );
}

// A collector's card: a bar on top, the person, his name, and one line of news
export function StoryCard({ id, name, photo, top, topRight, mark, badges = [], note, foot, footColor = '#D9D7E3', width = 200 }) {
  const [first, last] = splitName(name), k = width / 200;
  return (
    <View style={{ width, borderRadius: 14 * k, overflow: 'hidden', backgroundColor: PAPER.sheet }}>
      <Row style={{ backgroundColor: PAPER.ink, minHeight: 26 * k, paddingHorizontal: 10 * k, justifyContent: 'space-between', gap: 4 }}>
        <T style={{ fontSize: Math.max(8, 10 * k), fontWeight: '700', letterSpacing: 0.5 }} numberOfLines={1}>{top}</T>
        {topRight ? <T style={{ fontSize: Math.max(8, 10 * k), fontWeight: '700', color: GOLD }}>{topRight}</T> : null}
      </Row>
      <View style={{ height: 118 * k, backgroundColor: C.violet, alignItems: 'center', justifyContent: 'flex-end', overflow: 'hidden' }}>
        {[0, 1, 2, 3].map((i) => <View key={i} style={{ position: 'absolute', width: 260 * k, height: 9 * k, right: -90 * k, bottom: (6 + i * 22) * k, backgroundColor: C.white, opacity: 0.1, transform: [{ rotate: '-32deg' }] }} />)}
        {mark ? <T style={{ position: 'absolute', left: 0, right: 0, top: 4 * k, textAlign: 'center', fontSize: 64 * k, lineHeight: 76 * k, fontWeight: '900', color: C.white, opacity: 0.25 }}>{mark}</T> : null}
        {photo ? <Image source={{ uri: photo }} resizeMode="cover" style={{ width: 96 * k, height: 104 * k, borderTopLeftRadius: 48 * k, borderTopRightRadius: 48 * k }} />
          : <Face id={id} size={112 * k} style={{ backgroundColor: 'transparent', borderRadius: 0 }} />}
        {badges[0] ? <Badge {...badges[0]} size={40 * k} style={{ position: 'absolute', left: 10 * k, bottom: 8 * k }} /> : null}
        {badges[1] ? <Badge {...badges[1]} size={40 * k} style={{ position: 'absolute', right: 10 * k, bottom: 8 * k }} /> : null}
      </View>
      <View style={{ paddingVertical: 6 * k, paddingHorizontal: width < 60 ? 1 : 6 * k, alignItems: 'center', minHeight: 48 * k, justifyContent: 'center' }}>
        {first ? <T style={{ color: PAPER.soft, fontSize: Math.max(9, 11 * k) }} numberOfLines={1}>{first}</T> : null}
        <T style={{ color: PAPER.ink, fontSize: width < 60 ? Math.min(9, 66 / Math.max(6, last.length)) : Math.max(11, 20 * k), fontWeight: '900', textAlign: 'center' }} numberOfLines={width < 60 ? 1 : 2}>{last.toUpperCase()}</T>
      </View>
      {note || foot ? (
        <View style={{ backgroundColor: footColor, paddingVertical: 6 * k, paddingHorizontal: 6 * k, alignItems: 'center' }}>
          {note ? <T style={{ color: PAPER.soft, fontSize: Math.max(9, 11 * k), textAlign: 'center' }} numberOfLines={2}>{note}</T> : null}
          {foot ? <T style={{ color: PAPER.ink, fontSize: Math.max(9, 17 * k), fontWeight: '800', textAlign: 'center' }}>{foot}</T> : null}
        </View>
      ) : null}
    </View>
  );
}

// The goal as the shooter sees it. Full dots went in, open ones did not; warmer squares are where he aims.
export function GoalMap({ shots, width = 300 }) {
  const side = width * 0.12, w = width - side * 2, h = w / 3, top = h * 0.3;
  const zones = goalZones(shots), most = Math.max(1, ...zones);
  return (
    <View style={{ width, height: top + h + 8 }} accessibilityLabel="Goal seen from the front with his shots">
      <View style={{ position: 'absolute', left: side, top, width: w, height: h, flexDirection: 'row', flexWrap: 'wrap' }}>
        {zones.map((n, i) => <View key={i} style={{ width: w / 3, height: h / 3, borderWidth: 0.5, borderColor: C.line, backgroundColor: n ? `rgba(127,58,237,${0.18 + 0.6 * n / most})` : 'transparent' }} />)}
      </View>
      {Array.from({ length: 11 }, (_, i) => <View key={`v${i}`} style={{ position: 'absolute', left: side + w * (i + 1) / 12, top, width: 1, height: h, backgroundColor: C.white, opacity: 0.09 }} />)}
      {Array.from({ length: 4 }, (_, i) => <View key={`h${i}`} style={{ position: 'absolute', left: side, top: top + h * (i + 1) / 5, width: w, height: 1, backgroundColor: C.white, opacity: 0.09 }} />)}
      <View style={{ position: 'absolute', left: side - 4, top: top - 4, width: w + 8, height: h + 4, borderWidth: 4, borderBottomWidth: 0, borderColor: C.white }} />
      <View style={{ position: 'absolute', left: 0, right: 0, top: top + h, height: 2, backgroundColor: C.violetSoft }} />
      {shots.map((shot, i) => {
        const spot = goalSpot(shot);
        if (!spot) return null;
        const goal = shot.result === 'GOAL', size = 12;
        return <View key={i} style={[{ position: 'absolute', left: side + spot.x * w - size / 2, top: Math.max(0, Math.min(top + h - size, top + spot.y * h - size / 2)), width: size, height: size, borderRadius: size / 2 },
          goal ? { backgroundColor: C.lime, borderWidth: 1, borderColor: C.black } : { borderWidth: 2, borderColor: shot.result === 'SAVED' ? GOLD : C.redSoft }]} />;
      })}
    </View>
  );
}

// The attacking half from above, with the places he shoots from
export function ShotSpots({ shots, width = 300 }) {
  const height = width * 52.5 / 68, box = (w, d) => ({ position: 'absolute', top: 0, left: (68 - w) / 2 / 68 * width, width: w / 68 * width, height: d / 52.5 * height, borderWidth: 1, borderTopWidth: 0, borderColor: C.line });
  return (
    <View style={{ width, height, borderWidth: 1, borderColor: C.line, backgroundColor: '#10251B', overflow: 'hidden' }} accessibilityLabel="Places he shoots from">
      <View style={box(40.3, 16.5)} /><View style={box(18.3, 5.5)} />
      {shots.filter((x) => x.x > 52.5).map((x, i) => {
        const goal = x.result === 'GOAL', size = 10;
        return <View key={i} style={[{ position: 'absolute', left: x.y / 68 * width - size / 2, top: (105 - x.x) / 52.5 * height - size / 2, width: size, height: size, borderRadius: size / 2 },
          goal ? { backgroundColor: C.lime } : { borderWidth: 1.5, borderColor: C.violetSoft }]} />;
      })}
    </View>
  );
}

export function Legend({ keeper }) {
  const dot = (style, text) => <Row style={{ gap: 5 }}><View style={[{ width: 10, height: 10, borderRadius: 5 }, style]} /><Muted>{text}</Muted></Row>;
  return (
    <Row style={{ justifyContent: 'center', gap: 14 }}>
      {dot({ backgroundColor: C.lime }, 'Goal')}{dot({ borderWidth: 2, borderColor: GOLD }, 'Saved')}{keeper ? null : dot({ borderWidth: 2, borderColor: C.redSoft }, 'Missed')}
    </Row>
  );
}

export const aimText = (record) => {
  const corner = favouriteCorner(record.shots);
  return corner ? (record.keeper ? `Most shots at him go ${corner}.` : `He likes to shoot ${corner}.`) : 'Not enough shots to see a habit yet.';
};

const TROPHY = {
  // Three shapes of FOMO's own: a shield for the league, a two-handled cup, and a star on a column
  league: (c) => [
    [28, 12, 44, 40, c, [6, 6, 22, 22]], [36, 20, 28, 24, C.black, [4, 4, 14, 14]], [44, 26, 12, 12, c, 6], [46, 52, 8, 18, c, 0], [30, 70, 40, 8, c, 3], [24, 78, 52, 10, c, 3],
    [32, 16, 5, 30, C.white, 3, 0, 0.5], [60, 14, 10, 34, C.black, [2, 5, 18, 2], 0, 0.22], [30, 79, 40, 2, C.white, 1, 0, 0.5],
  ],
  cup: (c) => [
    [14, 18, 16, 26, 'transparent', 12, 4], [70, 18, 16, 26, 'transparent', 12, 4], [26, 12, 48, 38, c, [4, 4, 24, 24]], [34, 18, 8, 22, C.white, 4, 0, 0.45], [45, 50, 10, 18, c, 0], [32, 68, 36, 8, c, 3], [24, 76, 52, 12, c, 3], [60, 14, 12, 34, C.black, [2, 3, 20, 2], 0, 0.2], [28, 12, 44, 3, C.white, 2, 0, 0.55], [30, 78, 40, 2, C.white, 1, 0, 0.5],
  ],
  ulc: (c) => [
    [38, 8, 24, 24, c, 12], [44, 14, 12, 12, C.black, 6], [22, 30, 12, 20, c, [10, 2, 10, 2]], [66, 30, 12, 20, c, [2, 10, 2, 10]], [42, 32, 16, 38, c, [2, 2, 6, 6]], [34, 70, 32, 8, c, 2], [26, 78, 48, 10, c, 2],
    [44, 34, 3, 32, C.white, 2, 0, 0.55], [52, 34, 6, 34, C.black, 2, 0, 0.22], [42, 11, 7, 5, C.white, 4, 0, 0.6], [32, 79, 36, 2, C.white, 1, 0, 0.5],
  ],
  daily: (c) => [
    [30, 10, 14, 26, C.violet, 2], [56, 10, 14, 26, C.violet, 2], [26, 30, 48, 48, c, 24], [33, 37, 34, 34, C.black, 17, 0, 0.3], [44, 44, 12, 20, c, 3], [34, 36, 14, 5, C.white, 4, 0, 0.5],
  ],
  invite: (c) => [
    [22, 26, 10, 30, c, [8, 0, 0, 0]], [45, 16, 10, 40, c, [5, 5, 0, 0]], [68, 26, 10, 30, c, [0, 8, 0, 0]], [22, 48, 56, 18, c, 3], [47, 52, 6, 8, C.violet, 3], [30, 53, 5, 5, C.violet, 3], [65, 53, 5, 5, C.violet, 3], [28, 72, 44, 8, c, 2], [24, 50, 52, 2, C.white, 1, 0, 0.5],
  ],
};
export function Trophy({ kind, size = 34, color = GOLD, won = true }) {
  const k = size / 100;
  return (
    <View style={{ width: size, height: size, opacity: won ? 1 : 0.18 }}>
      {TROPHY[kind](won ? color : C.muted).map(([x, y, w, h, fill, r, line, opacity], i) => {
        const [a, b, c, d] = (Array.isArray(r) ? r : [r, r, r, r]).map((v) => v * k);
        return <View key={i} style={{ position: 'absolute', left: x * k, top: y * k, width: w * k, height: h * k, backgroundColor: fill, borderTopLeftRadius: a, borderTopRightRadius: b, borderBottomRightRadius: c, borderBottomLeftRadius: d, ...(line && { borderWidth: Math.max(1, line * k), borderColor: won ? color : C.muted }), ...(opacity && { opacity }) }} />;
      })}
    </View>
  );
}

export const story = StyleSheet.create({
  paper: { backgroundColor: PAPER.sheet, borderRadius: 4, padding: 14, gap: 8, borderRightWidth: 5, borderBottomWidth: 5, borderColor: PAPER.edge },
  ink: { color: PAPER.ink }, soft: { color: PAPER.soft, fontSize: 12 },
  cell: { color: PAPER.ink, fontSize: 12 },
});
