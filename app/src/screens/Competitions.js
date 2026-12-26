import { useState } from 'react';
import { View } from 'react-native';
import { useLoad } from '../context';
import { short, when } from '../format';
import { C } from '../theme';
import { Card, Empty, Muted, Row, Screen, T, Tabs, Title, Waiting } from '../ui';

const ZONE = { PROMOTION: ['UP', C.lime], PLAYOFF: ['PO', C.violetSoft], RELEGATION: ['DN', C.redSoft], ULC: ['ULC', C.lime] };
const num = { width: 22, textAlign: 'right', fontSize: 12 };
const ROUND = { FINAL: 'F', SF: 'SF', QF: 'QF', R16: 'R16' };

function Table({ data }) {
  if (!data.league) return <Empty>Your league starts with the next season.</Empty>;
  const { league, table } = data;
  const Line = ({ head, cells, zone, you }) => {
    const Text = head ? Muted : T;
    return (
      <Row style={{ gap: 4, paddingVertical: 8, paddingHorizontal: 6, backgroundColor: you ? '#3B1D75' : 'transparent', borderBottomWidth: 1, borderBottomColor: C.border }}>
        <Text style={{ width: 18, fontSize: 12, color: zone ? zone[1] : C.muted }}>{cells[0]}</Text>
        <Text style={{ flex: 1, fontSize: 12 }} numberOfLines={1}>{cells[1]}</Text>
        <Text style={{ width: 28, fontSize: 10, color: zone ? zone[1] : C.muted }}>{zone ? zone[0] : head ? 'ZONE' : ''}</Text>
        {cells.slice(2).map((v, i) => <Text key={i} style={[num, i === 5 && { width: 28, fontWeight: '700' }, i === 4 && { width: 30 }]}>{v}</Text>)}
      </Row>
    );
  };
  return (
    <>
      <Muted>{league.divisionName} · Group {league.group} · {league.continent.replace('_', ' ')}</Muted>
      <View>
        <Line head cells={['#', 'CLUB', 'P', 'W', 'D', 'L', 'GD', 'PTS']} />
        {table.map((r) => (
          <Line key={r.clubId} you={r.isYou} zone={ZONE[r.zone]}
            cells={[r.rank, r.name, r.played, r.wins, r.draws, r.losses, r.goalDifference > 0 ? `+${r.goalDifference}` : r.goalDifference, r.points]} />
        ))}
      </View>
      <Muted>UP promotion · PO playoff on day 27 · DN relegation{table.some((r) => r.zone === 'ULC') ? ' · ULC qualification' : ''}</Muted>
    </>
  );
}

function Tie({ tie, showDivision }) {
  const name = (side) => `${side.name}${showDivision && side.division ? ` (${side.division.replace('DIV_', '').toLowerCase()})` : ''}`;
  const { score, penalties: p } = tie;
  const result = !score ? 'v' : p ? `${score.home} (${p.home}) - ${score.away} (${p.away}) pens` : `${score.home} - ${score.away}`;
  const state = tie.status === 'FINISHED' ? 'Full time' : tie.status === 'LIVE' ? 'Live now' : when(tie.kickoffUtc);
  return (
    <Card style={(tie.home.isYou || tie.away.isYou) && { borderColor: C.lime }}>
      <Row>
        <View style={{ flex: 1, gap: 4 }}>
          {[tie.home, tie.away].map((side) => <T key={side.clubId} numberOfLines={1} style={side.isYou && { fontWeight: '700' }}>{name(side)}</T>)}
        </View>
        <View style={{ alignItems: 'flex-end', gap: 4 }}>
          <T style={{ fontWeight: '700' }}>{result}</T>
          <Muted style={tie.status === 'LIVE' && { color: C.redSoft }}>{state}</Muted>
        </View>
      </Row>
    </Card>
  );
}

// One round at a time, so it fits a phone
function Cup({ data }) {
  const [picked, setPicked] = useState(null);
  const { rounds, totalRounds, prizesCr } = data;
  if (!rounds.length) return <Empty>The cup is drawn when the season starts.</Empty>;
  const current = picked ?? rounds.length;
  const labels = Array.from({ length: totalRounds }, (_, i) => {
    const name = ['FINAL', 'SF', 'QF'][totalRounds - i - 1] ?? `R${i + 1}`;
    return [i + 1, ROUND[name] ?? name];
  });
  const round = rounds.find((r) => r.round === current);
  return (
    <>
      <Muted>Lower division hosts · level matches go to extra time</Muted>
      <Tabs small value={current} onChange={setPicked} items={labels} />
      {round ? round.ties.map((t) => <Tie key={t.fixtureId} tie={t} showDivision />) : <Empty>Drawn after the previous round.</Empty>}
      <Muted>Winner {short(prizesCr.winner)} CR · Runner-up {short(prizesCr.runnerUp)} · Semi-finalists {short(prizesCr.semiFinal)}</Muted>
    </>
  );
}

function Ulc({ data }) {
  const [view, setView] = useState(null);
  if (!data.held) return <Empty>No ULC this season. The top four human managers of each continent's Apex division qualify for the next one.</Empty>;
  const current = view ?? (data.knockout.length ? 'knockout' : 'groups');
  return (
    <>
      <Tabs small value={current} onChange={setView} items={[['groups', 'Groups'], ['knockout', 'Knockout']]} />
      {current === 'groups' ? (data.groups.length ? data.groups.map((g) => (
        <Card key={g.group}>
          <T style={{ fontWeight: '700', color: C.violetSoft }}>GROUP {g.group}</T>
          {g.table.map((r) => (
            <Row key={r.clubId}>
              <T style={[{ flex: 1 }, r.isYou && { fontWeight: '700', color: C.lime }]} numberOfLines={1}>{r.rank}. {r.name}</T>
              <Muted>{r.played} played · GD {r.goalDifference}</Muted>
              <T style={{ width: 46, textAlign: 'right', fontWeight: '700' }}>{r.points} pts</T>
            </Row>
          ))}
        </Card>
      )) : <Empty>This season has no group stage.</Empty>)
        : data.knockout.length ? data.knockout.map((k) => (
          <View key={k.stage} style={{ gap: 8 }}>
            <Muted>{k.stage}</Muted>
            {k.ties.map((t) => <Tie key={t.fixtureId} tie={t} />)}
          </View>
        )) : <Empty>The knockout starts after the groups.</Empty>}
      <Muted>Winner {short(data.prizesCr.winner)} CR · Runner-up {short(data.prizesCr.runnerUp)}</Muted>
    </>
  );
}

const VIEWS = { league: ['/league', Table], cup: ['/cup', Cup], ulc: ['/ulc', Ulc] };

function Panel({ tab }) {
  const [path, View_] = VIEWS[tab];
  const state = useLoad(path, 60000);
  return state.data ? <View_ data={state.data} /> : <Waiting {...state} />;
}

export default function Competitions({ initial = 'league' }) {
  const [tab, setTab] = useState(initial);
  return (
    <Screen>
      <Title>Competitions</Title>
      <Tabs value={tab} onChange={setTab} items={[['league', 'LEAGUE'], ['cup', 'LOC CUP'], ['ulc', 'ULC']]} />
      <Panel key={tab} tab={tab} />
    </Screen>
  );
}
