import { useLoad } from '../context';
import { splitName } from '../story';
import { Card, Muted, T } from '../ui';
import { aimText, GOLD, GoalMap, Legend } from './StoryParts';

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

