import { useState } from 'react';
import { Modal, ScrollView, StyleSheet, Pressable, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useApp, useLoad } from '../context';
import { headline, momentumBars, playerOfTheMatch, ratingColor, ratingsList, statLines, storyLines } from '../matchReport';
import { C } from '../theme';
import { Button, Card, Muted, Row, T, Tabs, Waiting } from '../ui';
import Highlights from './Highlights';

const HOME = C.lime, AWAY = C.violetSoft;
const heading = { fontWeight: '700', fontSize: 13 };

export function Stats({ hub }) {
  return (
    <Card style={{ gap: 5, padding: 10 }}>
      {statLines(hub).map((line) => (
        <View key={line.label} style={{ gap: 2 }}>
          <Row>
            <T style={[s.number, { color: HOME }]}>{line.home}</T>
            <Muted style={{ flex: 1, textAlign: 'center' }}>{line.label}</Muted>
            <T style={[s.number, { color: AWAY, textAlign: 'right' }]}>{line.away}</T>
          </Row>
          <View style={s.bar}>
            <View style={{ width: `${line.share}%`, backgroundColor: HOME }} />
            <View style={{ flex: 1, backgroundColor: AWAY }} />
          </View>
        </View>
      ))}
    </Card>
  );
}

export function Momentum({ hub }) {
  const bars = momentumBars(hub);
  if (!bars.length) return null;
  return (
    <Card>
      <T style={heading}>Who was on top</T>
      <View style={s.momentum} accessibilityLabel="Match momentum in five-minute steps">
        <View style={s.zero} />
        {bars.map((b) => (
          <View key={b.minute} style={{ flex: 1, height: '100%' }}>
            <View style={{
              position: 'absolute', left: 1, right: 1, height: `${Math.abs(b.value) / 2}%`, borderRadius: 2,
              backgroundColor: b.value >= 0 ? HOME : AWAY, ...(b.value >= 0 ? { bottom: '50%' } : { top: '50%' }),
            }} />
          </View>
        ))}
      </View>
      <Row style={{ justifyContent: 'space-between' }}>
        <Muted>{bars[0].minute}'</Muted><Muted>Taller bar: more pressure</Muted><Muted>{bars.at(-1).minute + 5}'</Muted>
      </Row>
    </Card>
  );
}

export function Shots({ hub }) {
  const COLORS = { GOAL: '#FACC15', SAVED: C.white, BLOCKED: C.muted, POST: '#FB923C', MISS: C.muted };
  return (
    <Card>
      <T style={heading}>Shot map</T>
      <View style={s.pitch} accessibilityLabel="Where the shots were taken">
        <View style={{ position: 'absolute', left: '50%', top: 0, bottom: 0, width: 1, backgroundColor: '#2C5140' }} />
        {hub.shots.map((x, i) => {
          // Shots are saved attacking to the right; the away side is turned round to face left
          const [px, py] = x.side === 'home' ? [x.x, x.y] : [105 - x.x, 68 - x.y];
          const size = 7 + x.quality * 16;
          return (
            <View key={i} style={{
              position: 'absolute', left: `${px / 105 * 100}%`, top: `${py / 68 * 100}%`, width: size, height: size, marginLeft: -size / 2, marginTop: -size / 2,
              borderRadius: size, borderWidth: 2, borderColor: x.side === 'home' ? HOME : AWAY, backgroundColor: x.result === 'GOAL' ? COLORS.GOAL : x.result === 'SAVED' ? 'rgba(255,255,255,0.5)' : 'transparent',
            }} />
          );
        })}
      </View>
      <Muted>Gold: goal · White: saved · Empty: missed or blocked. Bigger circles were better chances.</Muted>
    </Card>
  );
}

export function Ratings({ hub, lineups, clubs, yourSide }) {
  const [side, setSide] = useState(yourSide ?? 'home');
  const best = playerOfTheMatch(hub, lineups);
  return (
    <>
      <Tabs small value={side} onChange={setSide} items={[['home', 'HOME'], ['away', 'AWAY']]} />
      <Muted>{clubs[side]}</Muted>
      <Card style={{ gap: 0 }}>
        {ratingsList(hub, lineups, side).map((p) => (
          <Row key={p.playerId} style={s.player}>
            <T style={{ width: 28, fontSize: 12, fontWeight: '700' }}>{p.position}</T>
            <View style={{ flex: 1 }}>
              <T numberOfLines={1}>{p.playerId === best?.playerId ? '★ ' : ''}{p.name}</T>
              <Muted>{[
                p.goals ? `${p.goals} goal${p.goals > 1 ? 's' : ''}` : null, p.assists ? `${p.assists} assist${p.assists > 1 ? 's' : ''}` : null,
                p.saves ? `${p.saves} save${p.saves > 1 ? 's' : ''}` : null, p.tackles ? `${p.tackles} tackle${p.tackles > 1 ? 's' : ''}` : null,
                p.yellows ? '🟨' : null, p.reds ? '🟥' : null, typeof p.energy === 'number' ? `energy ${p.energy}%` : null, `${Math.round(p.minutesPlayed)} min`].filter(Boolean).join(' · ')}</Muted>
            </View>
            <T style={{ fontWeight: '800', fontSize: 16, color: ratingColor(p.rating) }}>{p.rating.toFixed(1)}</T>
          </Row>
        ))}
      </Card>
      <Muted>Everyone starts at 6.5. Goals, assists, tackles, saves and good passes raise it; losing the ball, fouls and cards lower it.</Muted>
    </>
  );
}

function Story({ hub, lineups }) {
  const lines = storyLines(hub, lineups);
  if (!lines.length) return <Muted>No goals, cards or substitutions.</Muted>;
  return (
    <Card style={{ gap: 0 }}>
      {lines.map((x) => (
        <View key={x.seq} style={[s.player, { flexDirection: x.side === 'home' ? 'row' : 'row-reverse', gap: 8 }]}>
          <T style={{ width: 34, color: C.muted, textAlign: 'center' }}>{x.minute}'</T>
          <T>{x.icon}</T>
          <View style={{ flex: 1 }}>
            <T style={{ textAlign: x.side === 'home' ? 'left' : 'right' }} numberOfLines={1}>{x.name}</T>
            {x.extra ? <Muted style={{ textAlign: x.side === 'home' ? 'left' : 'right' }}>{x.extra}</Muted> : null}
          </View>
        </View>
      ))}
    </Card>
  );
}

// Used under the pitch at full time and in the saved report
export function MatchReport({ hub, lineups, clubs, score, yourSide, maps = null }) {
  const [tab, setTab] = useState('STATS');
  if (!hub?.teamStats) return <Card><Muted>This match was played before reports were recorded.</Muted></Card>;
  const best = playerOfTheMatch(hub, lineups);
  return (
    <>
      <Card style={{ borderColor: C.violet }}>
        <T style={{ fontWeight: '600' }}>{headline(score, hub, clubs)}</T>
        {best ? <Row><T style={{ color: HOME }}>★</T><T style={{ flex: 1 }}>{best.name}</T><Muted>Player of the match</Muted><T style={{ fontWeight: '800' }}>{best.rating.toFixed(1)}</T></Row> : null}
      </Card>
      <Tabs small value={tab} onChange={setTab} items={[['STATS', 'STATS'], ['RATINGS', 'RATINGS'], ['EVENTS', 'EVENTS'], ['FLOW', 'FLOW'], ...(maps ? [['MAPS', 'MAPS']] : [])]} />
      {tab === 'STATS' ? <Stats hub={hub} /> : null}
      {tab === 'FLOW' ? <><Momentum hub={hub} /><Shots hub={hub} /></> : null}
      {tab === 'MAPS' ? maps : null}
      {tab === 'RATINGS' ? <Ratings hub={hub} lineups={lineups} clubs={clubs} yourSide={yourSide} /> : null}
      {tab === 'EVENTS' ? <Story hub={hub} lineups={lineups} /> : null}
    </>
  );
}

export function SavedReport({ fixtureId, onClose, backLabel = '‹ Results' }) {
  const { go } = useApp();
  const [watching, setWatching] = useState(false);
  const state = useLoad(`/matches/${fixtureId}/report`);
  const r = state.data;
  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={{ flex: 1, backgroundColor: C.black }}>
        <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }}>
          <Pressable accessibilityRole="button" onPress={onClose} style={{ minHeight: 44, justifyContent: 'center' }}><T style={{ color: C.lime, fontWeight: '700' }}>{backLabel}</T></Pressable>
          {!r ? <Waiting {...state} /> : (
            <>
              <Row>
                <T style={s.club} numberOfLines={2}>{r.clubs.home}</T>
                <T style={{ fontSize: 34, fontWeight: '700' }}>{r.score.home} - {r.score.away}</T>
                <T style={[s.club, { textAlign: 'right' }]} numberOfLines={2}>{r.clubs.away}</T>
              </Row>
              {r.penalties ? <Muted style={{ textAlign: 'center' }}>Penalties {r.penalties.home} - {r.penalties.away}</Muted> : null}
              {r.hasHighlights || r.replay ? <Row>
              {r.hasHighlights ? <View style={{ flex: 1 }}><Button label="HIGHLIGHTS" onPress={() => setWatching(true)} /></View> : null}
              {r.replay ? <View style={{ flex: 1 }}><Button label="FULL MATCH" kind="quiet" onPress={() => { onClose(); go('replay', { fixtureId: String(fixtureId), back: 'matches', tab: 'friendly' }); }} /></View> : null}
              </Row> : null}
              {watching ? <Highlights fixtureId={fixtureId} onClose={() => setWatching(false)} /> : null}
              <MatchReport hub={r.dataHub} lineups={r.lineups} clubs={r.clubs} score={r.score} yourSide={r.yourSide} />
            </>
          )}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

const s = StyleSheet.create({
  number: { width: 52, fontWeight: '700', fontSize: 14 },
  bar: { flexDirection: 'row', height: 4, borderRadius: 2, overflow: 'hidden', gap: 2 },
  momentum: { height: 90, flexDirection: 'row' },
  zero: { position: 'absolute', left: 0, right: 0, top: '50%', height: 1, backgroundColor: C.line },
  pitch: { width: '100%', aspectRatio: 105 / 68, backgroundColor: '#10251B', borderWidth: 1, borderColor: '#2C5140', overflow: 'hidden' },
  player: { minHeight: 40, alignItems: 'center', borderBottomWidth: 1, borderBottomColor: C.border },
  club: { flex: 1, fontSize: 13, fontWeight: '600' },
});
