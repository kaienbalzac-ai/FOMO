import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useLoad } from '../context';
import { place } from '../inbox';
import { C } from '../theme';
import { Card, Empty, Muted, Row, Screen, T, Tabs, Waiting } from '../ui';
import Face from './Face';
import { GOLD, Trophy } from './StoryParts';

const KINDS = [['league', 'LEAGUE'], ['cup', 'LOC CUP'], ['ulc', 'ULC']];
const COLUMN = 58;

// A lamp in the ceiling and its cone of light
const Lamp = ({ width, height, color, on }) => (
  <View pointerEvents="none" style={{ position: 'absolute', top: 0, alignSelf: 'center', alignItems: 'center' }}>
    <View style={{ width: 22, height: 5, borderBottomLeftRadius: 8, borderBottomRightRadius: 8, backgroundColor: on ? color : C.line }} />
    {on ? [1, 0.6].map((k) => <View key={k} style={{ position: 'absolute', top: 5, width: 0, height: 0, borderLeftWidth: width / 2 * k, borderRightWidth: width / 2 * k, borderBottomWidth: height, borderLeftColor: 'transparent', borderRightColor: 'transparent', borderBottomColor: color, opacity: 0.1 }} />) : null}
  </View>
);

function Pedestal({ kind, name, count, size, base, color }) {
  const won = count > 0;
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'flex-end' }} accessibilityLabel={`${name}, won ${count} times`}>
      <Lamp width={size * 1.5} height={208 - base} color={color} on={won} />
      {count > 1 ? <View style={s.times}><T style={{ fontSize: 12, fontWeight: '900', color: C.black }}>×{count}</T></View> : null}
      <Trophy kind={kind} size={size} won={won} color={color} />
      <View style={[s.top, { marginTop: -size * 0.11, borderColor: won ? color : C.line }]} />
      <View style={[s.block, { height: base, borderColor: won ? color : C.line }]}>
        <View style={[s.plaque, { backgroundColor: won ? color : C.line }]}><T style={{ fontSize: 10, fontWeight: '900', color: won ? C.black : C.muted }}>{name}</T></View>
        <T style={{ fontSize: 10, color: won ? C.white : C.muted, textAlign: 'center' }}>{won ? (count === 1 ? 'Won once' : `Won ${count} times`) : 'Not won yet'}</T>
      </View>
    </View>
  );
}

function Cabinet({ data }) {
  const { totals, awards } = data, all = totals.league + totals.cup + totals.ulc + totals.daily + totals.invite;
  return (
    <>
      <View style={s.hall}>
        <View style={s.sign}><T style={{ fontSize: 11, letterSpacing: 2, color: GOLD, fontWeight: '800' }}>HALL OF HONOUR</T><T style={{ fontSize: 17, fontWeight: '900', textAlign: 'center' }} numberOfLines={2}>{data.club}</T><Muted>{all ? `${all} ${all === 1 ? 'trophy' : 'trophies'}` : 'The first one is always the sweetest'}</Muted></View>
        <View style={{ height: 226, flexDirection: 'row', paddingHorizontal: 8 }}>
          <Pedestal kind="league" name="LEAGUE" count={totals.league} size={86} base={56} color="#D8DEE9" />
          <Pedestal kind="ulc" name="ULC" count={totals.ulc} size={112} base={78} color={GOLD} />
          <Pedestal kind="cup" name="LOC CUP" count={totals.cup} size={86} base={56} color="#F59E5B" />
        </View>
        <View style={s.floor} />
        <View style={s.shelf}>
          {[['daily', 'DAILY CUPS', totals.daily, C.lime], ['invite', 'INVITATIONALS', totals.invite, GOLD]].map(([kind, name, count, color]) => (
            <Row key={kind} style={{ flex: 1, gap: 6 }}><Trophy kind={kind} size={46} won={count > 0} color={color} /><View><T style={{ fontSize: 18, fontWeight: '900', color: count ? color : C.muted }}>{count}</T><Muted style={{ fontSize: 9 }}>{name}</Muted></View></Row>
          ))}
          <View style={{ alignItems: 'center', justifyContent: 'center' }}><T style={{ fontSize: 18 }}>🥈🥉</T><Muted style={{ fontSize: 9 }}>{totals.medals} MEDALS</Muted></View>
        </View>
        <View style={s.glass} />
      </View>
      <Muted>AWARDS WON BY YOUR PLAYERS</Muted>
      {awards.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <Row style={{ gap: 8, alignItems: 'stretch' }}>{awards.map((a, i) => <View key={i} style={s.award}><Face id={a.playerId} size={52} /><T style={{ fontWeight: '800', fontSize: 12, textAlign: 'center' }} numberOfLines={2}>{a.player}</T><T style={{ fontSize: 11, color: GOLD, textAlign: 'center' }}>{a.award}</T><Muted style={{ fontSize: 10 }}>{a.season}</Muted></View>)}</Row>
        </ScrollView>
      ) : <Empty>No awards yet. They are given when a season ends.</Empty>}
    </>
  );
}

export default function ClubHistory() {
  const history = useLoad('/club/history');
  const rivals = useLoad('/club/rivals');
  const [tab, setTab] = useState('CABINET');
  if (!history.data) return <Screen><Waiting {...history} /></Screen>;
  const { seasons } = history.data;
  return (
    <Screen>
      <Tabs small value={tab} onChange={setTab} items={['CABINET', 'SEASONS', 'RIVALS'].map((x) => [x, x])} />
      {tab === 'CABINET' ? <Cabinet data={history.data} /> : null}
      {tab !== 'SEASONS' ? null : seasons.length ? (
        <Row style={{ alignItems: 'flex-start', gap: 0 }}>
          <View style={{ width: 76 }}>
            <View style={{ height: 30 }} />
            {KINDS.map(([id, name]) => <View key={id} style={{ height: 58, justifyContent: 'center' }}><View style={{ backgroundColor: '#E7E5F0', borderRadius: 7, paddingVertical: 7, marginRight: 6 }}><T style={{ color: '#1F1B3A', fontSize: 10, fontWeight: '800', textAlign: 'center' }}>{name}</T></View></View>)}
            <View style={{ height: 46, justifyContent: 'center' }}><Muted>Finished</Muted></View>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flex: 1 }}>
            {seasons.map((x) => (
              <View key={x.label} style={{ width: COLUMN, borderLeftWidth: 1, borderLeftColor: C.border }}>
                <View style={{ height: 30, alignItems: 'center', justifyContent: 'center' }}><Muted style={{ fontSize: 11 }}>{x.short}</Muted></View>
                {KINDS.map(([id]) => <View key={id} style={{ height: 58, alignItems: 'center', justifyContent: 'center', borderTopWidth: 1, borderTopColor: C.border }}>{x[id] ? <Trophy kind={id} size={42} /> : null}</View>)}
                <View style={{ height: 46, alignItems: 'center', justifyContent: 'center', borderTopWidth: 1, borderTopColor: C.border }}>
                  <T style={{ fontSize: 12, fontWeight: '700', color: x.finished ? C.white : C.muted }}>{x.finished ? place(x.rank) : 'Now'}</T>
                  <Muted style={{ fontSize: 9 }}>{x.division}{x.promoted ? ' ▲' : ''}</Muted>
                </View>
              </View>
            ))}
          </ScrollView>
        </Row>
      ) : <Empty>Your first season has not started yet.</Empty>}
      {tab !== 'RIVALS' ? null : rivals.data?.rivals.length ? rivals.data.rivals.map((r) => (
        <Card key={r.clubId} style={[{ padding: 10 }, r.derby && { borderColor: '#FACC15' }]}><Row><View style={{ flex: 1, gap: 2 }}><T style={{ fontWeight: '700' }}>{r.derby ? '🔥 ' : ''}{r.name}</T><Muted>{r.played} {r.played === 1 ? 'match' : 'matches'} · goals {r.goalsFor}-{r.goalsAgainst}</Muted></View><T style={{ fontWeight: '800', color: r.won > r.lost ? C.lime : r.won < r.lost ? C.redSoft : C.white }}>{r.won}W {r.drawn}D {r.lost}L</T></Row></Card>
      )) : <Empty>Play another real manager to start a rivalry. After {rivals.data?.derbyAfter ?? 3} matches it is a derby.</Empty>}
    </Screen>
  );
}

const s = StyleSheet.create({
  hall: { borderRadius: 20, borderWidth: 2, borderColor: '#4A3B12', backgroundColor: '#0D0B16', overflow: 'hidden' },
  sign: { alignItems: 'center', gap: 2, paddingTop: 14, paddingHorizontal: 16, paddingBottom: 6 },
  top: { width: '86%', height: 7, borderRadius: 3, borderWidth: 1, backgroundColor: '#2A2438' },
  block: { width: '76%', borderWidth: 1, borderTopWidth: 0, backgroundColor: '#191426', alignItems: 'center', justifyContent: 'center', gap: 5 },
  plaque: { borderRadius: 3, paddingHorizontal: 7, paddingVertical: 2 },
  times: { borderRadius: 8, paddingHorizontal: 7, backgroundColor: GOLD, marginBottom: -4, zIndex: 2 },
  floor: { height: 10, backgroundColor: '#2A2438', borderTopWidth: 1, borderTopColor: '#4A3B12' },
  shelf: { flexDirection: 'row', alignItems: 'center', gap: 6, padding: 12, backgroundColor: '#15111F' },
  glass: { position: 'absolute', top: -60, bottom: -60, left: '18%', width: 34, backgroundColor: '#FFFFFF', opacity: 0.025, transform: [{ rotateZ: '18deg' }], pointerEvents: 'none' },
  award: { width: 116, alignItems: 'center', gap: 4, padding: 10, borderRadius: 14, borderWidth: 1, borderColor: '#4A3B12', backgroundColor: C.charcoal },
});
