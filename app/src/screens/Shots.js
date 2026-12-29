import { View } from 'react-native';
import { useLoad } from '../context';
import { C } from '../theme';
import { Card, Empty, Muted, Row, T, Waiting } from '../ui';
import { aimText, GoalMap, Legend, ShotSpots } from './StoryParts';

// Where a player shoots from and where the ball goes. For a goalkeeper, the shots he has faced.
export default function Shots({ playerId }) {
  const record = useLoad(`/players/${playerId}/shots`);
  if (!record.data) return <Waiting {...record} />;
  const r = record.data;
  if (!r.total) return <Empty>{r.keeper ? 'Nobody has tested him in an official match yet.' : 'He has not taken a shot in an official match yet.'}</Empty>;
  const figures = r.keeper ? [['Faced', r.total], ['Saved', `${Math.round(r.saved / r.total * 100)}%`], ['Pens saved', `${r.penalties.saved}/${r.penalties.taken}`]]
    : [['Goals', r.goals], ['Expected', r.chances.toFixed(1)], ['Shots', r.total], ['Penalties', `${r.penalties.goals}/${r.penalties.taken}`]];
  return (
    <>
      <Card style={{ alignItems: 'center' }}>
        <Row style={{ alignSelf: 'stretch', justifyContent: 'space-around' }}>{figures.map(([name, value]) => <View key={name} style={{ alignItems: 'center' }}><Muted>{name}</Muted><T style={{ fontSize: 24, fontWeight: '900', color: C.lime }}>{value}</T></View>)}</Row>
        <GoalMap shots={r.shots} width={290} />
        <Legend keeper={r.keeper} />
        <T style={{ fontWeight: '600' }}>{aimText(r)}</T>
      </Card>
      <Card style={{ alignItems: 'center' }}>
        <T style={{ fontWeight: '700' }}>{r.keeper ? 'Where the shots came from' : 'Where he shoots from'}</T>
        <ShotSpots shots={r.shots} width={290} />
      </Card>
      <Muted>His last {r.total} {r.keeper ? 'shots on target' : 'shots'} in official matches. For older matches only the place he shot from is known.</Muted>
    </>
  );
}
