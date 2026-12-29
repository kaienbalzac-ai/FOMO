import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useApp, useLoad } from '../context';
import { when } from '../format';
import { C } from '../theme';
import { Card, Empty, Muted, Row, T, Waiting } from '../ui';

const words = (id) => id.replace(/_/g, ' ');
function Chips({ items, value, onChange }) {
  return (
    <Row style={{ flexWrap: 'wrap', gap: 6 }}>
      {items.map(([id, text]) => (
        <Pressable key={id} accessibilityRole="button" accessibilityState={{ selected: id === value }} onPress={() => onChange(id)}
          style={{ minHeight: 40, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, justifyContent: 'center', borderColor: id === value ? C.lime : C.border, backgroundColor: id === value ? C.violet : C.charcoal }}>
          <T style={{ fontSize: 12, fontWeight: '600' }}>{text}</T>
        </Pressable>
      ))}
    </Row>
  );
}

function Match({ m, finals, onOpen }) {
  const live = m.status === 'LIVE', can = live || m.replay;
  const place = [m.group ? `Group ${m.group}` : null, m.stage && m.stage !== 'GROUP' ? m.stage : null, finals ? `${words(m.competition)}${m.competition === 'LOC_CUP' ? ` · ${words(m.continent)}` : ''} ${m.season ? ` · ${m.season.year} Season ${m.season.number}` : ` · ${when(m.kickoffUtc)}`}` : null].filter(Boolean).join(' · ');
  return (
    <Pressable accessibilityRole="button" disabled={!can} onPress={onOpen}>
      <Card style={live && { borderColor: C.red }}>
        <Row>
          <View style={{ flex: 1, gap: 3 }}><T numberOfLines={2} style={{ fontWeight: '600' }}>{m.home} v {m.away}</T><Muted>{place ? `${place} · ` : ''}{when(m.kickoffUtc)}</Muted></View>
          <View style={{ alignItems: 'flex-end', gap: 3 }}>
            {m.score ? <T style={{ fontWeight: '700' }}>{m.score.home} - {m.score.away}{m.penalties ? ` (${m.penalties.home}-${m.penalties.away})` : ''}</T> : null}
            <T style={{ fontSize: 12, fontWeight: '700', color: live ? C.redSoft : C.lime }}>{live ? 'WATCH LIVE ›' : m.replay ? 'REPLAY ›' : ''}</T>
          </View>
        </Row>
      </Card>
    </Pressable>
  );
}

// Every league and cup in the world: follow a match live, or watch it again
export default function WorldMatches() {
  const { go } = useApp();
  const [pick, setPick] = useState({ continent: null, what: null });
  const query = Object.entries(pick).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join('&');
  const state = useLoad(`/world/matches${query ? `?${query}` : ''}`, 15000);
  const d = state.data;
  if (!d) return <Waiting {...state} />;
  const finals = d.what === 'FINALS', outside = ['WORLD_CUP', 'QUICK'].includes(d.what), world = finals || outside || d.what === 'ULC';
  const section = (title, list, empty) => (list.length || empty ? (
    <View style={{ gap: 8 }}><Muted>{title}</Muted>{list.length ? list.map((m) => <Match key={m.fixtureId} m={m} finals={finals} onOpen={() => go(m.status === 'LIVE' ? 'live' : 'replay', { fixtureId: m.fixtureId, back: 'competitions', tab: 'watch' })} />) : <Empty>{empty}</Empty>}</View>
  ) : null);
  return (
    <>
      <Chips value={d.what} onChange={(what) => setPick({ ...pick, what })} items={[...d.options.divisions.map((x) => [x.id, x.name]), ['LOC_CUP', 'LOC Cup'], ['ULC', 'ULC'], ['WORLD_CUP', 'World Cup'], ['QUICK', 'Daily cups'], ['FINALS', 'All finals']]} />
      {world ? null : <Chips value={d.continent} onChange={(continent) => setPick({ ...pick, continent })} items={d.options.continents.map((id) => [id, words(id)])} />}
      {section('LIVE NOW', d.live, finals ? null : 'Nothing is being played here right now.')}
      {section(finals ? 'FINALS' : outside ? 'PLAYED' : 'PLAYED THIS SEASON', d.finished, finals ? 'The first finals come at the end of the season.' : 'No matches played yet.')}
      {section('NEXT', d.next)}
      <Muted>{finals ? 'Finals are kept for ever.' : 'Full replays are here until the next season starts.'}</Muted>
    </>
  );
}
