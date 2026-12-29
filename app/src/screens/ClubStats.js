import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useLoad } from '../context';
import { METRIC, MIN_MATCHES, RADAR, findings, leaders, radarPoints, standing } from '../clubStats';
import { C } from '../theme';
import { Card, Empty, Muted, Row, Screen, T, Tabs, Title, Waiting } from '../ui';
import Face from './Face';

const YELLOW = '#FACC15';
const heading = { fontWeight: '700', fontSize: 14 };

function Outline({ values, size, color, width }) {
  const points = radarPoints(values, size / 2);
  return points.map(([x1, y1], i) => {
    const [x2, y2] = points[(i + 1) % points.length];
    const length = Math.hypot(x2 - x1, y2 - y1);
    return <View key={i} style={{ position: 'absolute', left: (x1 + x2 - length) / 2, top: (y1 + y2 - width) / 2, width: length, height: width, borderRadius: width, backgroundColor: color, transform: [{ rotateZ: `${Math.atan2(y2 - y1, x2 - x1) * 180 / Math.PI}deg` }] }} />;
  });
}

// The outer ring is the best club in the league, the dashed middle ring is the average place
function Radar({ metrics }) {
  const [size, setSize] = useState(0);
  const values = RADAR.map(([id]) => standing(metrics.find((m) => m.id === id)));
  const corners = radarPoints(RADAR.map(() => 100), size / 2);
  const dots = radarPoints(values, size / 2);
  return (
    <View style={{ paddingHorizontal: 44, paddingVertical: 26 }} accessibilityLabel={`League comparison. ${RADAR.map(([, name], i) => `${name} ${values[i]} of 100`).join(', ')}`}>
      <View onLayout={(e) => setSize(e.nativeEvent.layout.width)} style={{ width: '100%', aspectRatio: 1 }}>
        {size ? (
          <>
            {[25, 75, 100].map((ring) => <Outline key={ring} values={RADAR.map(() => ring)} size={size} color={C.border} width={1} />)}
            <Outline values={RADAR.map(() => 50)} size={size} color={C.violetSoft} width={2} />
            <Outline values={values.map((v) => Math.max(v, 3))} size={size} color={C.lime} width={3} />
            {dots.map(([x, y], i) => <View key={i} style={[s.dot, { left: x - 5, top: y - 5 }]} />)}
            {corners.map(([x, y], i) => (
              <View key={RADAR[i][0]} style={[s.corner, { left: x + (x > size * 0.6 ? 6 : x < size * 0.4 ? -66 : -30), top: y + (y < 5 ? -20 : y > size - 5 ? 4 : -8) }]}>
                <T style={{ fontSize: 11, fontWeight: '700', textAlign: x > size * 0.6 ? 'left' : x < size * 0.4 ? 'right' : 'center' }}>{RADAR[i][1]}</T>
              </View>
            ))}
          </>
        ) : null}
      </View>
    </View>
  );
}

function Line({ m }) {
  const top = Math.max(m.value, m.average, m.best) * 1.05 || 1;
  const score = standing(m);
  const color = score >= 60 ? C.lime : score <= 40 ? YELLOW : C.white;
  const unit = METRIC[m.id].per === '%' ? '%' : '';
  return (
    <View style={{ gap: 5 }}>
      <Row>
        <T style={{ flex: 1, fontSize: 13 }}>{METRIC[m.id].name}{m.lessIsBetter ? <T style={{ fontSize: 11, color: C.muted }}>  less is better</T> : null}</T>
        <T style={{ fontWeight: '800', color }}>{m.value}{unit}</T>
        <T style={{ width: 58, textAlign: 'right', fontSize: 12, color: C.muted }}>{m.rank} of {m.of}</T>
      </Row>
      <View style={s.track}>
        <View style={{ height: 8, borderRadius: 4, width: `${m.value / top * 100}%`, backgroundColor: color }} />
        <View style={[s.average, { left: `${m.average / top * 100}%` }]} />
      </View>
    </View>
  );
}

export default function ClubStats() {
  const state = useLoad('/club/stats', 60000);
  const [tab, setTab] = useState('league');
  const data = state.data;
  if (!data) return <Screen><Waiting {...state} /></Screen>;
  if (!data.league) return <Screen><Title>Club Stats</Title><Empty>Your numbers appear after your next league match.</Empty></Screen>;
  const list = findings(data.metrics);
  return (
    <Screen>
      <Title>Club Stats</Title>
      <Muted>{data.league.division} · {data.league.season} · {data.played} {data.played === 1 ? 'match' : 'matches'}</Muted>
      <Tabs small value={tab} onChange={setTab} items={[['league', 'V LEAGUE'], ['players', 'PLAYERS']]} />
      {tab === 'league' ? (
        <>
          <Card>
            <T style={heading}>How you compare</T>
            <Radar metrics={data.metrics} />
            <Row style={{ justifyContent: 'center', gap: 16 }}>
              <Row style={{ gap: 6 }}><View style={[s.key, { backgroundColor: C.lime }]} /><Muted>You</Muted></Row>
              <Row style={{ gap: 6 }}><View style={[s.key, { backgroundColor: C.violetSoft }]} /><Muted>Middle of the league</Muted></Row>
            </Row>
          </Card>
          <Card>
            <T style={heading}>What stands out</T>
            {data.played < MIN_MATCHES ? <Muted>Ready after {MIN_MATCHES} league matches. You have played {data.played}.</Muted> : list.length ? list.map((x) => (
              <Row key={x.id}><T style={{ color: x.good ? C.lime : YELLOW, fontWeight: '800', width: 16 }}>{x.good ? '▲' : '▼'}</T><T style={{ flex: 1 }}>{x.text}</T><Muted>{x.rank} of {x.of}</Muted></Row>
            )) : <Muted>Nothing yet. You are close to the middle in everything.</Muted>}
          </Card>
          <Card style={{ gap: 14 }}>
            <View style={{ gap: 2 }}><T style={heading}>Every number, per match</T><Muted>The white mark is the league average.</Muted></View>
            {data.metrics.map((m) => <Line key={m.id} m={m} />)}
          </Card>
        </>
      ) : leaders(data.squad).map(([name, top]) => (
        <Card key={name}>
          <T style={heading}>{name}</T>
          {top.length ? top.map(([p, value], i) => (
            <Row key={p.id} style={{ minHeight: 36 }}>
              <T style={{ width: 20, color: C.muted }}>{i + 1}</T><Face id={p.id} size={30} /><T style={{ width: 26, fontWeight: '700', fontSize: 12 }}>{p.position}</T>
              <T style={{ flex: 1 }} numberOfLines={1}>{p.name}</T><Muted>{p.apps} {p.apps === 1 ? 'match' : 'matches'}</Muted>
              <T style={{ width: 40, textAlign: 'right', fontWeight: '800', color: C.lime }}>{value}</T>
            </Row>
          )) : <Muted>Nobody yet.</Muted>}
        </Card>
      ))}
      {tab === 'players' ? <Muted>League and cup matches this season.</Muted> : null}
    </Screen>
  );
}

const s = StyleSheet.create({
  dot: { position: 'absolute', width: 10, height: 10, borderRadius: 5, backgroundColor: C.lime, borderWidth: 2, borderColor: C.charcoal },
  corner: { position: 'absolute', width: 60 },
  track: { height: 8, borderRadius: 4, backgroundColor: C.border },
  average: { position: 'absolute', top: -3, width: 3, height: 14, marginLeft: -1, borderRadius: 1, backgroundColor: C.white },
  key: { width: 14, height: 4, borderRadius: 2 },
});
