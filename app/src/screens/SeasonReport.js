import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useLoad } from '../context';
import { num, when } from '../format';
import { money, profitBlocks, splitName } from '../story';
import { C } from '../theme';
import { Card, Empty, Muted, Row, T, Waiting } from '../ui';
import { Badge, GOLD, PAPER, story } from './StoryParts';

// Each square is the same amount of money: gold is what the player cost, lime is profit, red is a loss
function Profit({ sales }) {
  const { unit, blocks } = profitBlocks(sales);
  const spent = sales.reduce((t, s) => t + (s.costCr ?? 0), 0), got = sales.reduce((t, s) => t + s.feeCr, 0);
  return (
    <Card>
      <T style={{ fontWeight: '700' }}>Bought and sold</T>
      <Row style={{ flexWrap: 'wrap', alignItems: 'flex-end', gap: 14 }}>
        {sales.map((s, i) => (
          <View key={i} style={{ width: 82, alignItems: 'center', gap: 5 }}>
            <T style={{ fontSize: 13, fontWeight: '800' }}>{money(s.feeCr)}</T>
            <View style={{ width: 78, flexDirection: 'row', flexWrap: 'wrap-reverse', gap: 2 }}>
              {[...Array(blocks[i].gold).fill(GOLD), ...Array(blocks[i].lime).fill('#7FBF3A'), ...Array(blocks[i].red).fill(C.red)].map((color, n) => <View key={n} style={{ width: 11, height: 11, borderRadius: 2, backgroundColor: color }} />)}
            </View>
            <T style={{ fontSize: 12, fontWeight: '700' }} numberOfLines={1}>{splitName(s.player)[1]}</T>
            <T style={{ fontSize: 10, color: GOLD }}>{s.costCr === null ? 'from the start' : s.costCr ? `cost ${money(s.costCr)}` : 'signed free'}</T>
          </View>
        ))}
      </Row>
      <Muted>One square is about {money(Math.round(unit))}. <T style={{ fontSize: 12, color: got >= spent ? C.lime : C.redSoft }}>{got >= spent ? 'Profit' : 'Loss'} on these players: {money(Math.abs(got - spent))}{spent > 0 ? ` (${(got / spent).toFixed(1)} times what you paid)` : ''}.</T></Muted>
    </Card>
  );
}

function Receipt({ club, season }) {
  return (
    <View style={story.paper}>
      <Row style={{ alignItems: 'flex-start' }}>
        <Badge name={club} size={38} />
        <View style={{ flex: 1 }}><T style={[story.ink, { fontSize: 17, fontWeight: '900' }]}>{club.toUpperCase()}</T><T style={story.soft}>Players sold · {season.label}</T></View>
      </Row>
      <View style={{ borderWidth: 1, borderColor: PAPER.soft }}>
        {season.sales.map((s, i) => (
          <Row key={i} style={{ paddingVertical: 7, paddingHorizontal: 8, borderTopWidth: i ? 1 : 0, borderTopColor: PAPER.line, backgroundColor: s.jackpot ? PAPER.mark : 'transparent' }}>
            <View style={{ flex: 1 }}><T style={[story.cell, { fontWeight: '800' }]}>{s.player}{s.jackpot ? ' ★' : ''}</T><T style={story.soft}>to {s.buyer}</T><T style={[story.soft, { fontSize: 10 }]}>{when(s.atUtc)}</T></View>
            <T style={[story.cell, { fontWeight: '700' }]}>{num(s.feeCr)} CR</T>
          </Row>
        ))}
        <Row style={{ justifyContent: 'space-between', padding: 8, borderTopWidth: 1, borderTopColor: PAPER.soft }}><T style={[story.ink, { fontWeight: '800' }]}>Total</T><T style={[story.ink, { fontWeight: '900' }]}>{num(season.sales.reduce((t, s) => t + s.feeCr, 0))} CR</T></Row>
      </View>
      <T style={[story.soft, { fontStyle: 'italic' }]}>Players who have been sold cannot be returned.</T>
    </View>
  );
}

export default function SeasonReport({ label }) {
  const report = useLoad('/finance/seasons');
  const [at, setAt] = useState(0);
  if (!report.data) return <Waiting {...report} />;
  const { club, seasons } = report.data;
  if (!seasons.length) return <Empty>Your first report appears after your first income or payment.</Empty>;
  const season = seasons[Math.min(at, seasons.length - 1)], loss = season.netCr < 0;
  return (
    <>
      <View style={story.paper}>
        <Row style={{ borderBottomWidth: 2, borderBottomColor: PAPER.ink, paddingBottom: 8 }}><Badge name={club} size={34} /><T style={[story.ink, { flex: 1, fontWeight: '800' }]}>{club}</T></Row>
        <T style={[story.ink, { fontSize: 22, fontWeight: '900' }]}>{loss ? 'Club loss report' : 'Club profit report'}</T>
        <T style={story.soft}>Tap a season to see its details.</T>
        {[...seasons].reverse().map((s) => (
          <Pressable key={s.label} accessibilityRole="button" onPress={() => setAt(seasons.indexOf(s))}>
            <Row style={{ minHeight: 40, paddingHorizontal: 6, borderBottomWidth: 1, borderBottomColor: PAPER.line, backgroundColor: s === season ? PAPER.mark : 'transparent' }}>
              <T style={[story.cell, { flex: 1, fontWeight: '800' }]}>{s.label}{s.finished ? '' : ' · so far'}</T>
              <T style={[story.cell, { fontWeight: '900', fontSize: 14 }, s.netCr < 0 && { color: PAPER.red }]}>{s.netCr < 0 ? '−' : '+'}{num(Math.abs(s.netCr))} CR</T>
            </Row>
          </Pressable>
        ))}
        <T style={[story.ink, { fontWeight: '800', marginTop: 4 }]}>{season.label}</T>
        {season.lines.map((x, i) => <Row key={i} style={{ justifyContent: 'space-between' }}><T style={[story.cell, { flex: 1 }]}>{label(x.reason)}</T><T style={[story.cell, x.amountCr < 0 && { color: PAPER.red }]}>{x.amountCr < 0 ? '−' : '+'}{num(Math.abs(x.amountCr))}</T></Row>)}
        <Row style={{ justifyContent: 'space-between', borderTopWidth: 2, borderTopColor: PAPER.ink, paddingTop: 6 }}><T style={[story.ink, { fontWeight: '900' }]}>{loss ? 'Loss' : 'Profit'}</T><T style={[story.ink, { fontWeight: '900' }, loss && { color: PAPER.red }]}>{num(Math.abs(season.netCr))} CR</T></Row>
        <T style={story.soft}>The money you started the club with is not counted.</T>
      </View>
      {season.sales.length ? <><Receipt club={club} season={season} /><Profit sales={season.sales} /></>
        : <Empty>You have not sold a player this season. Open a player, tap ⋮ and choose SELL.</Empty>}
    </>
  );
}
