import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useLoad } from '../context';
import { shortClub, splitName } from '../story';
import { C } from '../theme';
import { Card, Empty, Muted, Row, Screen, T, Waiting } from '../ui';
import Face from './Face';
import { GOLD, StoryCard } from './StoryParts';

const OTHERS = [['TOP_SCORER', 'Top Scorer', (p) => `${p.goals} goal${p.goals === 1 ? '' : 's'}`], ['YOUNG_PLAYER', 'Young Player', (p) => `${p.rating.toFixed(1)} average`], ['KEEPER', 'Goalkeeper', (p) => `${p.rating.toFixed(1)} average`]];

// The golden ball on its stand
function Ball({ size = 56 }) {
  const k = size / 56, patch = (x, y, r = 0) => <View key={`${x}${y}`} style={{ position: 'absolute', left: x * k, top: y * k, width: 11 * k, height: 11 * k, borderRadius: 3 * k, backgroundColor: '#B98F1E', transform: [{ rotate: `${r}deg` }] }} />;
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: GOLD, overflow: 'hidden', borderWidth: 1, borderColor: '#B98F1E' }}>
      {patch(22, 21, 45)}{patch(2, 14, 20)}{patch(41, 14, 70)}{patch(9, 40, 10)}{patch(35, 40, 30)}{patch(21, -4, 0)}
    </View>
  );
}

function Seat({ p, on, onPress }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${p.place}. ${p.player}`} onPress={onPress} style={s.seat}>
      <View style={[s.chair, p.place <= 3 && { borderColor: GOLD }, on && { backgroundColor: C.violet }]}>
        {p.place <= 3 || on ? <Face id={p.playerId ?? p.player} size={36} /> : <T style={{ fontSize: 11, fontWeight: '800' }}>{shortClub(p.club)}</T>}
      </View>
      <View style={s.edge} />
      <T style={{ fontSize: 9, color: p.place <= 3 ? GOLD : '#CFCBDD' }} numberOfLines={1}>{p.place}. {splitName(p.player)[1]}</T>
    </Pressable>
  );
}

function Night({ night }) {
  const list = night.awards.GOLDEN_BALL;
  const [open, setOpen] = useState(null);
  const chosen = list.find((p) => p.place === open) ?? list[0];
  const rowsOf4 = Array.from({ length: Math.ceil(list.length / 4) }, (_, i) => list.slice(i * 4, i * 4 + 4));
  return (
    <>
      <View style={s.hall}>
        <View style={s.stage}>
          {[0, 1, 2, 3, 4, 5, 6].map((i) => <View key={i} style={{ position: 'absolute', top: 0, bottom: 0, left: `${(i + 1) * 12.5}%`, width: 1, backgroundColor: '#C9C6D6' }} />)}
          {[0, 1, 2, 3].map((i) => [<View key={`l${i}`} style={[s.curtain, { left: i * 13, height: 78 - i * 13, backgroundColor: i % 2 ? '#B73A3A' : '#D65151' }]} />, <View key={`r${i}`} style={[s.curtain, { right: i * 13, height: 78 - i * 13, backgroundColor: i % 2 ? '#B73A3A' : '#D65151' }]} />])}
          <View style={s.sign}><T style={{ color: GOLD, fontSize: 12, fontWeight: '800', letterSpacing: 1 }}>FOMO GOLDEN BALL</T><T style={{ color: GOLD, fontSize: 10 }}>{night.season}{night.final ? '' : ' · the race so far'}</T></View>
          <View style={s.stand}><Ball /></View>
        </View>
        <View style={{ height: 8, backgroundColor: '#A9A5C0' }} />
        <View style={{ paddingVertical: 14, gap: 10 }}>
          {rowsOf4.map((line, i) => (
            <Row key={i} style={{ justifyContent: 'center', gap: 6 }}>
              {[0, 1].map((n) => line[n] ? <Seat key={n} p={line[n]} on={chosen === line[n]} onPress={() => setOpen(line[n].place)} /> : <View key={n} style={s.seat} />)}
              <View style={{ width: 20 }} />
              {[2, 3].map((n) => line[n] ? <Seat key={n} p={line[n]} on={chosen === line[n]} onPress={() => setOpen(line[n].place)} /> : <View key={n} style={s.seat} />)}
            </Row>
          ))}
        </View>
      </View>
      <View style={{ alignItems: 'center' }}>
        <StoryCard width={220} id={chosen.playerId ?? chosen.player} name={chosen.player} mark={chosen.position} top={chosen.division ?? 'World'} topRight={`#${chosen.place}`} badges={[{ name: chosen.club }]}
          note={`${chosen.club} · ${chosen.apps} matches`} foot={`${chosen.goals} G · ${chosen.assists} A · ${chosen.rating.toFixed(1)}`} footColor={chosen.place === 1 ? GOLD : undefined} />
      </View>
      {OTHERS.map(([id, title, line]) => night.awards[id].length ? (
        <Card key={id}>
          <T style={{ fontWeight: '700' }}>{title}</T>
          {night.awards[id].map((p) => (
            <Row key={p.place} style={{ minHeight: 44 }}>
              <T style={{ width: 18, fontWeight: '800', color: p.place === 1 ? GOLD : C.muted }}>{p.place}</T><Face id={p.playerId ?? p.player} size={36} />
              <View style={{ flex: 1 }}><T style={{ fontWeight: p.place === 1 ? '700' : '400' }}>{p.player}</T><Muted>{p.club}</Muted></View>
              <T style={{ fontWeight: '700', color: p.place === 1 ? GOLD : C.white }}>{line(p)}</T>
            </Row>
          ))}
        </Card>
      ) : null)}
      <Muted>{night.final ? 'Chosen from every club in the world when the season ended.' : 'It can still change. The winners are chosen when the season ends.'} The score uses average rating, goals and assists; higher divisions count a little more.</Muted>
    </>
  );
}

export default function Awards() {
  const awards = useLoad('/awards', 60000);
  const [at, setAt] = useState(0);
  if (!awards.data) return <Screen><Waiting {...awards} /></Screen>;
  const { nights } = awards.data;
  if (!nights.length) return <Screen><Empty>The race starts after the first matches of the season.</Empty></Screen>;
  const night = nights[Math.min(at, nights.length - 1)];
  return (
    <Screen>
      {nights.length > 1 ? (
        <Row style={{ flexWrap: 'wrap', gap: 6 }}>
          {nights.map((n, i) => <Pressable key={n.season + n.final} accessibilityRole="tab" accessibilityState={{ selected: i === at }} onPress={() => setAt(i)} style={[s.pick, i === at && { borderColor: C.lime }]}><T style={{ fontSize: 12 }}>{n.season}{n.final ? '' : ' · live'}</T></Pressable>)}
        </Row>
      ) : null}
      <Night key={night.season + night.final} night={night} />
    </Screen>
  );
}

const s = StyleSheet.create({
  hall: { borderRadius: 14, overflow: 'hidden', backgroundColor: '#2A2546' },
  stage: { height: 150, backgroundColor: '#DCDAE4', alignItems: 'center', justifyContent: 'space-between', overflow: 'hidden' },
  curtain: { position: 'absolute', top: 0, width: 15, borderBottomLeftRadius: 8, borderBottomRightRadius: 8 },
  sign: { backgroundColor: '#14121F', paddingHorizontal: 14, paddingVertical: 6, alignItems: 'center' },
  stand: { width: 82, height: 82, borderRadius: 41, backgroundColor: '#F4F3F8', alignItems: 'center', justifyContent: 'center', marginBottom: 8, borderBottomWidth: 3, borderBottomColor: '#B9B6C9' },
  seat: { width: 66, alignItems: 'center' },
  chair: { width: 46, height: 44, borderRadius: 10, borderWidth: 2, borderColor: '#75718F', backgroundColor: '#75718F', alignItems: 'center', justifyContent: 'center' },
  edge: { width: 50, height: 5, borderRadius: 2, backgroundColor: '#5C5876', marginTop: 2, marginBottom: 2 },
  pick: { minHeight: 36, paddingHorizontal: 10, borderRadius: 18, borderWidth: 1, borderColor: C.border, justifyContent: 'center' },
});
