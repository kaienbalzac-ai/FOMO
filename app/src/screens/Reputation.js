import { View } from 'react-native';
import { useApp, useLoad } from '../context';
import { num } from '../format';
import { C } from '../theme';
import { Button, Card, Muted, Row, Screen, T, Title, Waiting } from '../ui';
import { Meter } from './MatchPrep';

const range = ([low, high]) => `${num(low)} – ${num(high)} CR`;
const Line = ({ name, value, color }) => <Row style={{ justifyContent: 'space-between' }}><Muted style={{ flex: 1 }}>{name}</Muted><T style={{ fontWeight: '700', color: color ?? C.white }}>{value}</T></Row>;
const PARTS = [['stadium', 'Stadium', 'Upgrade your stands.'], ['division', 'Division', 'Win promotion.'], ['results', 'Results', 'Win matches, derbies and trophies.']];

// How big the club is, why, and what that is worth
export default function Reputation() {
  const { go } = useApp();
  const state = useLoad('/club/reputation');
  const d = state.data;
  if (!d) return <Screen><Waiting {...state} /></Screen>;
  return (
    <Screen>
      <Card style={{ borderColor: C.violet, gap: 10 }}>
        <Row>
          <View style={{ flex: 1, gap: 2 }}><Muted>REPUTATION</Muted><Title>{d.rank}</Title></View>
          <T style={{ fontSize: 40, fontWeight: '900', color: C.lime }}>{d.reputation}</T>
        </Row>
        <Meter value={d.reputation} />
        <Muted>{d.next ? `${d.next.at - d.reputation} more to become ${d.next.name}.` : 'Nobody is better known than you.'}</Muted>
        {PARTS.map(([id, name, help]) => (
          <View key={id} style={{ gap: 4 }}>
            <Line name={`${name} · ${help}`} value={`${d.parts[id]}/${d.most[id]}`} />
            <Meter value={d.parts[id] / d.most[id] * 100} color={C.violet} />
          </View>
        ))}
      </Card>
      <Card>
        <T style={{ fontWeight: '700' }}>Fans</T>
        <Line name="Supporters" value={num(d.fans)} color={C.lime} />
        <Line name="New fans for a win" value={`about ${num(d.fansPerWin)}`} />
        <Muted>A better reputation brings more fans after every match, even after a defeat. A win in a derby brings twice as many.</Muted>
      </Card>
      <Card>
        <T style={{ fontWeight: '700' }}>What a match brings</T>
        <Line name={`Tickets at home · ${d.fillPct}% full`} value={range(d.homeMatch.ticketsCr)} />
        <Line name="Jerseys at home" value={range(d.homeMatch.jerseysCr)} />
        <Line name="Jerseys away" value={range(d.awayMatch.jerseysCr)} />
        <Line name={`Sponsors · ${d.slots.used} of ${d.slots.open} places`} value={`${num(d.sponsorsCr)} CR`} />
        <Muted>These are estimates: the crowd is a little different every time. League, LOC and ULC matches pay. Friendlies pay no CR.</Muted>
        <Button label="SPONSORS" kind="quiet" onPress={() => go('sponsorship')} />
      </Card>
      <Card style={{ gap: 0 }}>
        <T style={{ fontWeight: '700', marginBottom: 6 }}>If every stand were at…</T>
        {d.levels.map((l) => (
          <View key={l.level} style={{ paddingVertical: 9, borderTopWidth: 1, borderTopColor: C.border, gap: 3 }}>
            <Row style={{ justifyContent: 'space-between' }}><T style={{ fontWeight: '700' }}>Level {l.level} · {num(l.capacity)} seats</T><T style={{ fontWeight: '800', color: l.fillPct >= 70 ? C.lime : l.fillPct >= 45 ? '#FACC15' : C.redSoft }}>{l.fillPct}% full</T></Row>
            <Muted>Tickets {range(l.ticketsCr)}</Muted><Muted>Jerseys {range(l.jerseysCr)}</Muted>
          </View>
        ))}
        <Muted style={{ marginTop: 6 }}>A big stadium without a big name stays half empty. Grow both together: then 70 to 100% of the seats are taken.</Muted>
        <View style={{ marginTop: 8 }}><Button label="STADIUM" kind="quiet" onPress={() => go('stadium')} /></View>
      </Card>
    </Screen>
  );
}
