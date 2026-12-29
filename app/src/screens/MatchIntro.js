import { View } from 'react-native';
import { useLoad } from '../context';
import { splitName } from '../story';
import { C } from '../theme';
import { Card, Muted, Row, T } from '../ui';
import { aimText, Badge, GOLD, GoalMap, Legend, StoryCard } from './StoryParts';

function Side({ clubId, active }) {
  const { data } = useLoad(`/clubs/${clubId}/card`);
  return (
    <View style={{ flex: 1, alignItems: 'center', gap: 8, padding: 6, borderRadius: 14, borderWidth: 1, borderStyle: 'dashed', borderColor: active ? C.lime : C.line }}>
      {data ? (
        <>
          <Badge name={data.name} logo={data.logoData} size={42} />
          <StoryCard width={118} id={`coach-${clubId}`} name={data.manager.name} photo={data.manager.photo} top={data.division.toUpperCase()} foot={data.manager.bot ? 'COACH' : 'MANAGER'} footColor={GOLD} />
          <Row style={{ gap: 4, justifyContent: 'center' }}>
            {data.top.map((p) => <StoryCard key={p.id} width={46} id={p.id} name={splitName(p.name)[1]} top={p.position} />)}
          </Row>
        </>
      ) : <Muted>…</Muted>}
    </View>
  );
}

// Both managers and their three best players, left and right, while the teams walk out
export function MatchIntro({ songs, active }) {
  return <Row style={{ alignItems: 'stretch', gap: 8 }}><Side clubId={songs.home.clubId} active={active === 'home'} /><Side clubId={songs.away.clubId} active={active === 'away'} /></Row>;
}

// Shown between the whistle and the kick: where the taker usually puts it, and how good the keeper is
export function PenaltyCard({ penalty }) {
  const taker = useLoad(`/players/${penalty.takerId}/shots`), keeper = useLoad(`/players/${penalty.keeperId ?? penalty.takerId}/shots`);
  if (!taker.data) return <Card style={{ borderColor: GOLD }}><Muted>PENALTY</Muted></Card>;
  const t = taker.data, k = keeper.data;
  return (
    <Card style={{ borderColor: GOLD, alignItems: 'center' }}>
      <T style={{ fontWeight: '800', color: GOLD }}>PENALTY · {t.player}</T>
      <GoalMap shots={t.shots} width={290} />
      <Legend />
      <T style={{ fontSize: 13, fontWeight: '600', textAlign: 'center' }}>{aimText(t)}</T>
      <Muted style={{ textAlign: 'center' }}>Penalties: {t.penalties.goals} of {t.penalties.taken} scored{k?.keeper ? ` · ${splitName(k.player)[1]} saved ${k.penalties.saved} of ${k.penalties.taken}` : ''}</Muted>
    </Card>
  );
}

