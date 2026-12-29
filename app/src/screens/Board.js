import { View } from 'react-native';
import { useLoad } from '../context';
import { num } from '../format';
import { confidenceWord, goalText, place } from '../inbox';
import { C } from '../theme';
import { Card, Empty, Muted, Row, Screen, T, Title, Waiting } from '../ui';
import { Meter } from './MatchPrep';

const YELLOW = '#FACC15';
const where = (g) => (g.goal === 'LEAGUE_RANK' ? (g.value === null ? 'No matches played yet' : `You are ${place(g.value)} now`) : `${Math.min(g.value, g.target)} of ${g.target}`);

export default function Board() {
  const state = useLoad('/board', 60000);
  if (!state.data) return <Screen><Waiting {...state} /></Screen>;
  const { confidence, season, goals, last } = state.data;
  const color = confidence >= 40 ? C.lime : YELLOW;
  return (
    <Screen>
      <Title>The Board</Title>
      <Card>
        <Row style={{ justifyContent: 'space-between' }}><T style={{ fontWeight: '700' }}>{confidenceWord(confidence)}</T><T style={{ fontWeight: '800', fontSize: 20, color }}>{confidence}%</T></Row>
        <Meter value={confidence} color={color} />
        <Muted>Meet the goals and the board trusts you more. More trust means bigger bonuses next season.</Muted>
      </Card>
      {goals.length ? (
        <>
          <Muted>GOALS FOR {season.year} · SEASON {season.number}</Muted>
          {goals.map((g) => (
            <Card key={g.goal} style={{ gap: 8 }}>
              <Row><T style={{ flex: 1, fontWeight: '700' }}>{goalText(g)}</T><T style={{ color: C.lime, fontWeight: '700' }}>{num(g.rewardCr)} CR</T></Row>
              {g.goal === 'LEAGUE_RANK' ? null : <Meter value={Math.min(100, g.value / g.target * 100)} color={g.onTrack ? C.lime : C.violetSoft} />}
              <Row style={{ justifyContent: 'space-between' }}><Muted>{where(g)}</Muted><T style={{ fontSize: 12, fontWeight: '700', color: g.onTrack ? C.lime : YELLOW }}>{g.onTrack ? (g.goal === 'LEAGUE_RANK' ? '✓ ON TRACK' : '✓ DONE') : 'NOT YET'}</T></Row>
            </Card>
          ))}
          <Muted>Bonuses are paid when the season ends.</Muted>
        </>
      ) : <Empty>The board will set your goals when the next season starts.</Empty>}
      {last ? (
        <Card>
          <T style={{ fontWeight: '700' }}>Last time · {last.year} Season {last.number}</T>
          {last.goals.map((g) => <Row key={g.goal}><T style={{ width: 18, color: g.status === 'MET' ? C.lime : C.redSoft }}>{g.status === 'MET' ? '✓' : '✗'}</T><T style={{ flex: 1, fontSize: 13 }}>{goalText(g)}</T></Row>)}
        </Card>
      ) : null}
    </Screen>
  );
}
