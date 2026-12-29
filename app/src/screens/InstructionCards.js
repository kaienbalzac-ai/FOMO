import { Pressable, StyleSheet, View } from 'react-native';
import { C } from '../theme';
import { Muted, Row, T } from '../ui';
import { Arrow, Dot, MiniPitch, Zone } from './TacticVisuals';

const YELLOW = '#FACC15';
const HIM = C.lime, MATE = C.white, FOE = C.violetSoft;
// What each order looks like on the pitch, attacking upwards, and what it gives and costs
const ART = {
  DRIBBLE_MORE: ['Takes players on', 'Passes less', (z) => <><Dot at={[36, 58]} color={FOE} /><Dot at={[58, 38]} color={FOE} /><Arrow size={z} from={[30, 82]} to={[62, 18]} color={HIM} /><Dot at={[30, 82]} color={HIM} /></>],
  STAY_WIDER: ['Stretches their defence', 'Far from goal', (z) => <><Zone left={2} top={8} width={22} height={84} color={HIM} /><Arrow size={z} from={[42, 60]} to={[14, 42]} color={HIM} /><Dot at={[42, 60]} color={HIM} /></>],
  HOLD_UP_BALL: ['Waits for team-mates', 'Slows the attack', (z) => <><Arrow size={z} from={[22, 86]} to={[34, 48]} color={MATE} /><Arrow size={z} from={[78, 86]} to={[66, 48]} color={MATE} /><Dot at={[50, 30]} color={HIM} size={18} /><Dot at={[50, 14]} color={FOE} /></>],
  SHOOT_MORE: ['More shots, from further out', 'Fewer passes near goal', (z) => <><Arrow size={z} from={[50, 58]} to={[50, 8]} color={YELLOW} /><Dot at={[50, 58]} color={HIM} /></>],
  PASS_SHORTER: ['Safer passes', 'Slower attacks', (z) => <><Arrow size={z} from={[44, 66]} to={[26, 50]} color={HIM} width={5} /><Arrow size={z} from={[44, 66]} to={[66, 54]} color={HIM} width={5} /><Dot at={[44, 66]} color={HIM} /><Dot at={[22, 46]} color={MATE} /><Dot at={[70, 51]} color={MATE} /></>],
  GET_FORWARD: ['Joins every attack', 'Leaves space behind, tires faster', (z) => <><Zone left={34} top={62} width={32} height={30} color={C.red} /><Arrow size={z} from={[50, 76]} to={[50, 18]} color={HIM} /><Dot at={[50, 76]} color={HIM} /></>],
  HOLD_POSITION: ['Protects the space, saves energy', 'Attacks less', () => <><Zone left={26} top={48} width={48} height={34} color={HIM} /><Dot at={[50, 66]} color={HIM} size={18} /></>],
  TIGHT_MARKING: ['His man gets no room', 'Can be pulled out of place', () => <><Zone left={36} top={36} width={28} height={30} color={HIM} /><Dot at={[46, 52]} color={HIM} /><Dot at={[55, 48]} color={FOE} /></>],
  CLOSE_DOWN_MORE: ['Reaches the ball sooner', 'Tires faster', (z) => <><Arrow size={z} from={[30, 78]} to={[56, 36]} color={HIM} /><Dot at={[30, 78]} color={HIM} /><Dot at={[62, 28]} color={FOE} /></>],
  TACKLE_HARDER: ['Wins more tackles', 'More fouls and cards', (z) => <><Arrow size={z} from={[36, 72]} to={[50, 46]} color={C.red} width={10} /><Dot at={[36, 72]} color={HIM} /><Dot at={[55, 38]} color={FOE} /></>],
  EASE_OFF_TACKLES: ['Far fewer fouls', 'Wins the ball less', () => <><Zone left={38} top={24} width={32} height={28} color={FOE} /><Dot at={[42, 70]} color={HIM} /><Dot at={[54, 38]} color={FOE} /></>],
};
export const DRAWN = Object.keys(ART);
const LOCK = { ENFORCED_BY_ROLE: 'His role already does this', CONFLICTS_WITH_TEAM_INSTRUCTION: 'Your team orders say the opposite' };

function InstructionCard({ item, onPress }) {
  const [good, bad, draw] = ART[item.id];
  const on = item.active || item.locked === 'ENFORCED_BY_ROLE';
  return (
    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: on, disabled: !!item.locked || !onPress }} accessibilityLabel={item.name}
      disabled={!!item.locked || !onPress} onPress={onPress} style={[s.card, on && s.on, item.locked === 'CONFLICTS_WITH_TEAM_INSTRUCTION' && { opacity: 0.45 }]}>
      <MiniPitch half label={item.name}>{draw}</MiniPitch>
      <Row style={{ justifyContent: 'space-between' }}><T style={{ flex: 1, fontWeight: '700', fontSize: 13 }}>{item.name}</T><T style={{ color: C.lime, fontWeight: '800' }}>{on ? '✓' : ''}</T></Row>
      {item.locked ? <Muted style={{ fontSize: 11 }}>🔒 {LOCK[item.locked]}</Muted>
        : <><T style={{ fontSize: 11, color: C.lime }}>▲ {good}</T><T style={{ fontSize: 11, color: YELLOW }}>▼ {bad}</T></>}
    </Pressable>
  );
}

export default function InstructionCards({ items, onToggle }) {
  return [['IP', 'WITH THE BALL'], ['OOP', 'WITHOUT THE BALL']].map(([phase, title]) => (
    <View key={phase} style={{ gap: 8 }}>
      <T style={{ fontWeight: '700' }}>{title}</T>
      <View style={s.grid}>
        {items.filter((item) => item.phase === phase && ART[item.id]).map((item) => <InstructionCard key={item.id} item={item} onPress={onToggle ? () => onToggle(item.id) : null} />)}
      </View>
    </View>
  ));
}

const s = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 8 },
  card: { width: '48.5%', padding: 8, gap: 4, borderRadius: 12, borderWidth: 2, borderColor: C.border, backgroundColor: C.charcoal },
  on: { borderColor: C.lime, backgroundColor: '#1E2A0B' },
});
