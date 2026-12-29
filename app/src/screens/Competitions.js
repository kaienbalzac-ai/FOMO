import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useApp, useLoad } from '../context';
import { short, when } from '../format';
import { C } from '../theme';
import { SavedReport } from './MatchReport';
import WorldCup from './WorldCup';
import WorldMatches from './WorldMatches';
import { Button, Card, Empty, Muted, Row, Screen, T, Tabs, Title, Waiting } from '../ui';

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
        <Text style={{ flex: 1, fontSize: 12 }} numberOfLines={2}>{cells[1]}</Text>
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

export function Tie({ tie, showDivision, onOpenLive, from = 'competitions', tab = 'watch' }) {
  const [open, setOpen] = useState(false);
  const { go } = useApp();
  const name = (side) => `${side.name}${showDivision && side.division ? ` (${side.division.replace('DIV_', '').toLowerCase()})` : ''}`;
  const { score, penalties: p } = tie;
  const result = !score ? 'v' : p ? `${score.home} (${p.home}) - ${score.away} (${p.away}) pens` : `${score.home} - ${score.away}`;
  const state = tie.status === 'FINISHED' ? 'Full time' : tie.status === 'LIVE' ? 'Live now' : when(tie.kickoffUtc);
  const openMatch = () => {
    if (tie.status === 'FINISHED') setOpen((value) => !value);
    else {
      if (onOpenLive) onOpenLive(tie.fixtureId);
      else go('live', { fixtureId: tie.fixtureId, back: from, tab });
    }
  };
  return (
    <Pressable accessibilityRole="button" onPress={openMatch}>
      <Card style={(tie.home.isYou || tie.away.isYou) && { borderColor: C.lime }}>
        <Row>
          <View style={{ flex: 1, gap: 4 }}>
            {[tie.home, tie.away].map((side) => <T key={side.clubId} numberOfLines={2} style={side.isYou && { fontWeight: '700' }}>{name(side)}</T>)}
          </View>
          <View style={{ alignItems: 'flex-end', gap: 4 }}>
            <T style={{ fontWeight: '700' }}>{result}</T>
            <Muted style={tie.status === 'LIVE' && { color: C.redSoft }}>{state}</Muted>
          </View>
        </Row>
        {open ? <Button label="WATCH FULL MATCH" kind="quiet" onPress={() => go('replay', { fixtureId: tie.fixtureId, back: from, tab })} /> : null}
      </Card>
    </Pressable>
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
              <T style={[{ flex: 1 }, r.isYou && { fontWeight: '700', color: C.lime }]} numberOfLines={2}>{r.rank}. {r.name}</T>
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

function DivisionMatches() {
  const { go } = useApp();
  const [report, setReport] = useState(null);
  const fixtures = useLoad('/fixtures', 60000);
  const results = useLoad('/results', 60000);
  const rows = (fixtures.data?.fixtures ?? []).filter((fixture) => fixture.competition !== 'FRIENDLY'); // those are under Matches
  const recent = results.data?.results ?? [];

  return (
    <>
      <Muted>FIXTURES</Muted>
      {rows.length ? rows.map((fixture) => (
        <Pressable key={fixture.id} accessibilityRole="button" onPress={() => go('live', { fixtureId: String(fixture.id) })}>
          <Card>
            <Row>
              <View style={{ flex: 1 }}>
                <T style={{ fontWeight: '700' }} numberOfLines={2}>{fixture.home} v {fixture.away}</T>
                <Muted>{fixture.competition.replace(/_/g, ' ')} · {fixture.status === 'LIVE' ? 'Live now' : when(fixture.kickoff_utc)}</Muted>
              </View>
              <T style={{ color: fixture.status === 'LIVE' ? C.redSoft : C.lime }}>{fixture.status === 'LIVE' ? 'LIVE' : '›'}</T>
            </Row>
          </Card>
        </Pressable>
      )) : <Empty>No upcoming or live matches.</Empty>}
      <Muted>RECENT RESULTS</Muted>
      {recent.length ? recent.slice(0, 5).map((result) => (
        <Pressable key={result.fixtureId} accessibilityRole="button" accessibilityLabel={`Report: ${result.home.name} v ${result.away.name}`} onPress={() => setReport(result.fixtureId)}>
        <Card>
          <Row>
            <View style={{ flex: 1 }}>
              <T numberOfLines={2}>{result.home.name} v {result.away.name}</T>
              <Muted>{result.competition.replace(/_/g, ' ')} · {new Date(result.kickoffUtc).toLocaleDateString()}</Muted>
            </View>
            <T style={{ color: result.outcome === 'W' ? C.lime : result.outcome === 'L' ? C.redSoft : C.muted, fontWeight: '700' }}>
              {result.score.home} - {result.score.away} · {result.outcome} ›
            </T>
          </Row>
        </Card>
        </Pressable>
      )) : <Empty>No completed match results yet.</Empty>}
      {report ? <SavedReport fixtureId={report} onClose={() => setReport(null)} /> : null}
    </>
  );
}

function Division({ data }) {
  return (
    <>
      <Table data={data} />
      <DivisionMatches />
    </>
  );
}

const VIEWS = { league: ['/league', Division], cup: ['/cup', Cup], ulc: ['/ulc', Ulc] };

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
      <Tabs value={tab} onChange={setTab} items={[['league', 'DIVISION'], ['cup', 'LOC'], ['ulc', 'ULC'], ['world', 'WORLD'], ['watch', 'WATCH']]} />
      {tab === 'watch' ? <WorldMatches /> : tab === 'world' ? <WorldCup /> : <Panel key={tab} tab={tab} />}
    </Screen>
  );
}
