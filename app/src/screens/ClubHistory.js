import { ScrollView, View } from 'react-native';
import { useLoad } from '../context';
import { place } from '../inbox';
import { C } from '../theme';
import { Card, Empty, Muted, Row, Screen, T, Title, Waiting } from '../ui';
import Face from './Face';
import { Trophy } from './StoryParts';

const KINDS = [['league', 'LEAGUE'], ['cup', 'LOC CUP'], ['ulc', 'ULC']];
const COLUMN = 58;

export default function ClubHistory() {
  const history = useLoad('/club/history');
  const rivals = useLoad('/club/rivals');
  if (!history.data) return <Screen><Waiting {...history} /></Screen>;
  const { seasons, totals, awards } = history.data;
  const none = !totals.league && !totals.cup && !totals.ulc;
  return (
    <Screen>
      <Title>Trophy room</Title>
      <Card>
        <Row style={{ justifyContent: 'space-around' }}>
          {KINDS.map(([id, name]) => (
            <View key={id} style={{ alignItems: 'center', gap: 6 }}>
              <Trophy kind={id} size={72} won={totals[id] > 0} />
              <T style={{ fontSize: 22, fontWeight: '800', color: totals[id] ? C.lime : C.muted }}>{totals[id]}</T><Muted>{name}</Muted>
            </View>
          ))}
        </Row>
        {none ? <Muted style={{ textAlign: 'center' }}>Your shelf is still empty. Win a competition to light up a trophy.</Muted> : null}
      </Card>
      <Muted>SEASON BY SEASON</Muted>
      {seasons.length ? (
        <Row style={{ alignItems: 'flex-start', gap: 0 }}>
          <View style={{ width: 76 }}>
            <View style={{ height: 30 }} />
            {KINDS.map(([id, name]) => <View key={id} style={{ height: 58, justifyContent: 'center' }}><View style={{ backgroundColor: '#E7E5F0', borderRadius: 7, paddingVertical: 7, marginRight: 6 }}><T style={{ color: '#1F1B3A', fontSize: 10, fontWeight: '800', textAlign: 'center' }}>{name}</T></View></View>)}
            <View style={{ height: 46, justifyContent: 'center' }}><Muted>Finished</Muted></View>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flex: 1 }}>
            {seasons.map((s) => (
              <View key={s.label} style={{ width: COLUMN, borderLeftWidth: 1, borderLeftColor: C.border }}>
                <View style={{ height: 30, alignItems: 'center', justifyContent: 'center' }}><Muted style={{ fontSize: 11 }}>{s.short}</Muted></View>
                {KINDS.map(([id]) => <View key={id} style={{ height: 58, alignItems: 'center', justifyContent: 'center', borderTopWidth: 1, borderTopColor: C.border }}>{s[id] ? <Trophy kind={id} size={42} /> : null}</View>)}
                <View style={{ height: 46, alignItems: 'center', justifyContent: 'center', borderTopWidth: 1, borderTopColor: C.border }}>
                  <T style={{ fontSize: 12, fontWeight: '700', color: s.finished ? C.white : C.muted }}>{s.finished ? place(s.rank) : 'Now'}</T>
                  <Muted style={{ fontSize: 9 }}>{s.division}{s.promoted ? ' ▲' : ''}</Muted>
                </View>
              </View>
            ))}
          </ScrollView>
        </Row>
      ) : <Empty>Your first season has not started yet.</Empty>}
      <Muted>RIVALS</Muted>
      {rivals.data?.rivals.length ? rivals.data.rivals.map((r) => (
        <Card key={r.clubId} style={[{ padding: 10 }, r.derby && { borderColor: '#FACC15' }]}><Row><View style={{ flex: 1, gap: 2 }}><T style={{ fontWeight: '700' }}>{r.derby ? '🔥 ' : ''}{r.name}</T><Muted>{r.played} {r.played === 1 ? 'match' : 'matches'} · goals {r.goalsFor}-{r.goalsAgainst}</Muted></View><T style={{ fontWeight: '800', color: r.won > r.lost ? C.lime : r.won < r.lost ? C.redSoft : C.white }}>{r.won}W {r.drawn}D {r.lost}L</T></Row></Card>
      )) : <Empty>Play another real manager to start a rivalry. After {rivals.data?.derbyAfter ?? 3} matches it is a derby.</Empty>}
      <Muted>AWARDS WON BY YOUR PLAYERS</Muted>
      {awards.length ? awards.map((a, i) => (
        <Card key={i} style={{ padding: 10 }}><Row><Face id={a.playerId} size={40} /><View style={{ flex: 1 }}><T style={{ fontWeight: '700' }}>{a.player}</T><Muted>{a.award}</Muted></View><Muted>{a.season}</Muted></Row></Card>
      )) : <Empty>No awards yet. They are given when a season ends.</Empty>}
    </Screen>
  );
}
