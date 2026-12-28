import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useApp, useLoad } from '../context';
import { errorText, num } from '../format';
import {
  MAX_SUBS, clockText, cooldownLeft, currentMentality, currentStrategy, latestLine, teamSheet, varText,
} from '../liveState';
import { FIT_COLOR, rankReplacements } from '../lineupHelp';
import { C } from '../theme';
import { useLiveMatch } from '../useLiveMatch';
import { Button, Card, Muted, Row, Screen, T, Tabs, Title, Waiting } from '../ui';

const STRATEGIES = ['DEFENSIVE', 'BALANCED', 'ATTACKING', 'OVERLOAD'];
const MENTALITIES = ['VERY_DEFENSIVE', 'DEFENSIVE', 'BALANCED', 'ATTACKING', 'VERY_ATTACKING'];
const TWEAKS = [
  'BREATHER', 'DISRUPT', 'GK_UP', 'ALL_OUT', 'SWAP_WINGS', 'GO_NARROWER',
  'PLAY_OUT_FROM_BACK', 'PRESS_AGGRESSIVELY', 'SHUT_UP_SHOP',
];
const BOX_FOCUS = [
  ['BOX_NEAR_POST', 'NEAR POST'], ['BOX_FAR_POST', 'FAR POST'],
  ['BOX_CENTRAL', 'CENTRAL'], ['BOX_LATE_RUNS', 'LATE RUNS'],
];
const at = (x, y, size) => ({ position: 'absolute', left: `${(x / 105) * 100}%`, top: `${(y / 68) * 100}%`, width: size, height: size, marginLeft: -size / 2, marginTop: -size / 2, borderRadius: size / 2 });

// Positions arrive 10 times a second. Your side is lime.
function Pitch({ frame, mine, onPick }) {
  return (
    <View style={s.pitch} accessibilityLabel="2D pitch with both teams and the ball">
      <View style={[s.mark, { left: '50%', top: 0, bottom: 0, width: 1 }]} />
      <View style={[s.circle]} />
      <View style={[s.box, { left: 0 }]} /><View style={[s.box, { right: 0 }]} />
      {frame?.players.map((p) => (
        <View key={p.id} style={[at(p.x, p.y, 12), p.side === mine ? { backgroundColor: C.lime } : { backgroundColor: C.violetSoft, borderWidth: 2, borderColor: C.white }]} />
      ))}
      {onPick ? frame?.players.filter((p) => p.side === mine).map((p) => (
        <Pressable key={`tap-${p.id}`} accessibilityRole="button" accessibilityLabel="Replace this player" onPress={() => onPick(p.id)} style={at(p.x, p.y, 34)} />
      )) : null}
      {frame ? <View pointerEvents="none" style={[at(frame.ball.x, frame.ball.y, 8 + Math.min(frame.ball.z, 4)), { backgroundColor: C.white }]} /> : null}
    </View>
  );
}

// Choose who comes off, then the bench is sorted with the best replacement first
function Subs({ state, send, firstOut, onClose }) {
  const squad = useLoad('/squad');
  const [outId, setOutId] = useState(firstOut);
  const [inId, setInId] = useState(null);
  const { pitch, bench, subs } = teamSheet(state, state.side);
  const info = new Map((squad.data?.players ?? []).map((p) => [p.id, p]));
  const full = (p) => ({ ...info.get(p.id), ...p });
  const out = pitch.find((p) => p.id === outId);
  const ranked = out ? rankReplacements(bench.map(full), out.position) : [];
  const vitals = (p) => (p.energy === undefined ? '' : `⚡ ${Math.round(p.energy)}%  ♥ ${Math.round(p.morale)}%`);
  const row = (p, selected, onPress, right) => (
    <Pressable key={p.id} accessibilityRole="button" accessibilityState={{ selected }} onPress={onPress} style={[s.sheetRow, selected && s.sheetRowOn]}>
      <T style={{ width: 28, fontSize: 12, fontWeight: '700' }}>{p.position}</T>
      <View style={{ flex: 1, gap: 2 }}><T numberOfLines={1}>{p.name}</T><Muted>{vitals(p)}</Muted></View>
      {right}
    </Pressable>
  );
  return (
    <Modal transparent visible animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.6)' }}>
        <View style={s.sheet}>
          <Row style={{ justifyContent: 'space-between' }}>
            <T style={{ fontWeight: '700', fontSize: 16 }}>Substitution</T><Muted>{MAX_SUBS - subs} left</Muted>
          </Row>
          {out ? (
            <>
              <Row>
                <T style={{ flex: 1, color: C.redSoft }} numberOfLines={1}>▼ {out.position} {out.name}</T>
                <Pressable accessibilityRole="button" onPress={() => { setOutId(null); setInId(null); }} style={{ minHeight: 44, justifyContent: 'center' }}>
                  <T style={{ color: C.violetSoft }}>Change</T>
                </Pressable>
              </Row>
              <Muted style={{ fontWeight: '700' }}>BENCH · BEST FIRST</Muted>
            </>
          ) : <Muted style={{ fontWeight: '700' }}>WHO COMES OFF?</Muted>}
          <ScrollView style={{ flexShrink: 1 }}>
            {out ? ranked.map(({ player: p, tag, rating }, i) => row(p, p.id === inId, () => setInId(p.id), (
              <View style={{ alignItems: 'flex-end' }}>
                <T style={{ color: FIT_COLOR[tag], fontWeight: '700' }}>{p.ovr === undefined ? '' : rating}</T>
                <T style={{ color: FIT_COLOR[tag], fontSize: 10, fontWeight: '700' }}>{i === 0 ? '★ BEST · ' : ''}{tag}</T>
              </View>
            ))) : pitch.map(full).map((p) => row(p, false, () => setOutId(p.id), <T style={{ fontWeight: '700' }}>{p.ovr ?? ''}</T>))}
            {out && !ranked.length ? <Muted>Nobody on the bench can replace this player.</Muted> : null}
          </ScrollView>
          <Row>
            <View style={{ flex: 1 }}><Button label="CANCEL" kind="quiet" onPress={onClose} /></View>
            <View style={{ flex: 1 }}><Button label="CONFIRM" disabled={!out || !inId} onPress={() => { send({ type: 'SUB', out: outId, in: inId }); onClose(); }} /></View>
          </Row>
        </View>
      </View>
    </Modal>
  );
}

function Controls({ state, send, onSubs }) {
  const strategy = currentStrategy(state);
  const mentality = currentMentality(state);
  const used = teamSheet(state, state.side).subs;
  return (
    <>
      <Muted>STRATEGY</Muted>
      <Row style={{ gap: 4 }}>
        {STRATEGIES.map((x) => (
          <Pressable key={x} accessibilityRole="button" accessibilityState={{ selected: strategy === x }} onPress={() => send({ type: 'STRATEGY', value: x })}
            style={[s.control, strategy === x && s.controlOn]}>
            <T style={s.controlText}>{x}</T>
          </Pressable>
        ))}
      </Row>
      <Muted>DYNAMIC MENTALITY</Muted>
      <Row style={{ flexWrap: 'wrap', gap: 4 }}>
        {MENTALITIES.map((value) => (
          <Pressable key={value} accessibilityRole="button" accessibilityState={{ selected: mentality === value }}
            onPress={() => send({ type: 'MENTALITY', value })}
            style={[s.control, s.mentality, mentality === value && s.controlOn]}>
            <T style={s.controlText}>{value.replaceAll('_', ' ')}</T>
          </Pressable>
        ))}
      </Row>
      <Muted>TOUCHLINE SHOUTS</Muted>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <Row style={{ gap: 4 }}>
          {TWEAKS.map((value) => {
            const left = cooldownLeft(state, value);
            return (
              <Pressable key={value} accessibilityRole="button" accessibilityState={{ disabled: left > 0 }}
                disabled={left > 0} onPress={() => send({ type: 'TWEAK', value })}
                style={[s.touchlineControl, s.tweak, left > 0 && { borderColor: C.border }]}>
                <T style={[s.controlText, left > 0 && { color: C.muted }]}>
                  {value.replaceAll('_', ' ')}{left > 0 ? ` ${left}s` : ''}
                </T>
              </Pressable>
            );
          })}
        </Row>
      </ScrollView>
      <Muted>BOX ATTACK FOCUS</Muted>
      <Row style={{ flexWrap: 'wrap', gap: 4 }}>
        {BOX_FOCUS.map(([value, label]) => {
          const left = cooldownLeft(state, value);
          return (
            <Pressable key={value} accessibilityRole="button" accessibilityState={{ disabled: left > 0 }}
              disabled={left > 0} onPress={() => send({ type: 'TWEAK', value })}
              style={[s.touchlineControl, s.tweak, left > 0 && { borderColor: C.border }]}>
              <T style={[s.controlText, left > 0 && { color: C.muted }]}>{label}{left > 0 ? ` ${left}s` : ''}</T>
            </Pressable>
          );
        })}
      </Row>
      <Button label={`SUBS ${used} / ${MAX_SUBS}`} disabled={used >= MAX_SUBS} reason="No substitutions left." onPress={onSubs} />
    </>
  );
}

function FullTime({ state }) {
  const { go } = useApp();
  const r = state.over.rewards;
  const p = state.over.penalties;
  return (
    <View style={s.result}>
      <Title>Full time</Title>
      {p ? <T>Penalties {p.home} - {p.away}</T> : null}
      {r ? <T>+{num(r.xp)} XP · +{num(Number(r.match_cr) + Number(r.ticket_cr) + Number(r.prize_cr))} CR</T> : null}
      {r && Number(r.ticket_cr) > 0 ? <Muted>Tickets {num(r.ticket_cr)} CR from {num(r.attendance)} fans</Muted> : null}
      <Button label="BACK TO CLUB HUB" onPress={() => go('home')} />
    </View>
  );
}

function DataHub({ state }) {
  const [view, setView] = useState('POSITION');
  const [phase, setPhase] = useState('inPossession');
  const [side, setSide] = useState(state.side ?? 'home');
  const [mapSize, setMapSize] = useState({ width: 0, height: 0 });
  const hub = state.dataHub;
  if (!hub) return null;
  const players = hub.players.filter((player) => player.side === side);
  const nameById = new Map(Object.values(state.lineups ?? {}).flat().map((player) => [player.id, player.name]));
  const playerById = new Map(players.map((player) => [player.playerId, player]));
  const passing = hub.passing.filter((edge) => (
    edge.completed > 0 && playerById.has(edge.fromPlayerId) && playerById.has(edge.toPlayerId)
  )).sort((a, b) => b.completed - a.completed);
  const zones = Array(hub.zoneColumns * hub.zoneRows).fill(0);
  for (const player of players) {
    player[phase].zones.forEach((count, index) => { zones[index] += count; });
  }
  const maxZone = Math.max(1, ...zones);
  const playerPosition = (playerId) => playerById.get(playerId)?.[phase].averagePosition;
  const lines = passing.slice(0, 32).map((edge) => {
    const from = playerPosition(edge.fromPlayerId), to = playerPosition(edge.toPlayerId);
    if (!from || !to || !mapSize.width || !mapSize.height) return null;
    const x1 = from.x / 105 * mapSize.width, y1 = from.y / 68 * mapSize.height;
    const x2 = to.x / 105 * mapSize.width, y2 = to.y / 68 * mapSize.height;
    const length = Math.hypot(x2 - x1, y2 - y1);
    return (
      <View key={`${edge.fromPlayerId}-${edge.toPlayerId}`}
        style={[s.networkLine, {
          left: (x1 + x2 - length) / 2, top: (y1 + y2) / 2,
          width: length, opacity: Math.min(0.8, 0.25 + edge.completed / 20),
          transform: [{ rotateZ: `${Math.atan2(y2 - y1, x2 - x1) * 180 / Math.PI}deg` }],
        }]} />
    );
  });
  const label = (id) => nameById.get(id)?.split(' ').at(-1) ?? '—';
  const losses = hub.losses.filter((loss) => loss.side === side).slice(-8).reverse();
  const keyEvents = hub.keyEvents.slice(-6).reverse();
  return (
    <Card>
      <T style={{ fontWeight: '700' }}>MATCH DATA HUB</T>
      <Tabs small value={view} onChange={setView}
        items={['POSITION', 'ZONES', 'NETWORK', 'LOSSES'].map((item) => [item, item])} />
      <Row>
        {['home', 'away'].map((team) => (
          <Pressable key={team} accessibilityRole="button" accessibilityState={{ selected: side === team }}
            onPress={() => setSide(team)} style={[s.dataToggle, side === team && s.dataToggleOn]}>
            <T style={s.dataToggleText}>{state.clubs[team].toUpperCase()}</T>
          </Pressable>
        ))}
      </Row>
      {(view === 'POSITION' || view === 'ZONES' || view === 'NETWORK') ? (
        <Tabs small value={phase} onChange={setPhase}
          items={[['inPossession', 'IN POSSESSION'], ['outOfPossession', 'OUT OF POSSESSION']]} />
      ) : null}
      {view === 'POSITION' || view === 'NETWORK' ? (
        <View onLayout={(event) => setMapSize(event.nativeEvent.layout)} style={s.dataPitch}>
          <View pointerEvents="none" style={[s.pitchLine, { top: '50%' }]} />
          <View pointerEvents="none" style={[s.pitchCircle]} />
          {view === 'NETWORK' ? <View pointerEvents="none" style={StyleSheet.absoluteFill}>{lines}</View> : null}
          {players.filter((player) => player[phase].averagePosition).map((player) => {
            const { x, y } = player[phase].averagePosition;
            return (
              <View key={player.playerId} style={[s.averageMarker, {
                left: `${x / 105 * 100}%`, top: `${y / 68 * 100}%`,
              }]}>
                <T style={s.averageMarkerText}>{label(player.playerId)}</T>
              </View>
            );
          })}
        </View>
      ) : null}
      {view === 'ZONES' ? (
        <View style={s.zoneGrid}>
          {zones.map((count, index) => (
            <View key={index} style={[s.zoneCell, {
              backgroundColor: count ? `rgba(198,255,52,${0.12 + 0.75 * count / maxZone})` : C.charcoal,
            }]}>
              <T style={s.zoneCount}>{count || ''}</T>
            </View>
          ))}
        </View>
      ) : null}
      {view === 'NETWORK' ? (
        <View style={{ gap: 3 }}>
          {passing.slice(0, 8).map((edge) => (
            <Muted key={`${edge.fromPlayerId}-${edge.toPlayerId}`}>
              {label(edge.fromPlayerId)} → {label(edge.toPlayerId)} · {edge.completed}/{edge.attempted}
            </Muted>
          ))}
          {!passing.length ? <Muted>No completed passing links sampled yet.</Muted> : null}
        </View>
      ) : null}
      {view === 'LOSSES' ? (
        <>
          <T style={{ fontWeight: '600' }}>POSSESSION LOSSES</T>
          {losses.map((loss, index) => (
            <Muted key={`${loss.tick}-${index}`}>{loss.minute}′ · {nameById.get(loss.playerId) ?? 'Player'} · {loss.reason}</Muted>
          ))}
          {!losses.length ? <Muted>No possession losses recorded.</Muted> : null}
          <T style={{ fontWeight: '600', marginTop: 4 }}>KEY MOMENTS</T>
          {keyEvents.map((event) => (
            <Muted key={event.seq}>{event.minute}′ · {event.type.replace(/_/g, ' ')} · {nameById.get(event.playerId) ?? state.clubs[event.side] ?? ''}</Muted>
          ))}
        </>
      ) : null}
      <Muted>Sampled {players.reduce((sum, player) => sum + player.inPossession.samples + player.outOfPossession.samples, 0)} player positions · all coordinates attack left-to-right.</Muted>
    </Card>
  );
}

export default function Live({ fixtureId }) {
  const { token, go } = useApp();
  const { state, send, dispatch } = useLiveMatch(token, fixtureId);
  const [subs, setSubs] = useState(null); // { out } while the substitution sheet is open

  useEffect(() => {
    if (!state.notice) return undefined;
    const timer = setTimeout(() => dispatch({ type: 'NOTICE_SEEN' }), 3000);
    return () => clearTimeout(timer);
  }, [state.notice, dispatch]);

  if (!state.joined) {
    return (
      <Screen>
        {state.notice ? <T>{errorText(state.notice)}</T> : <Waiting />}
      </Screen>
    );
  }
  const review = varText(state);
  const used = state.side ? teamSheet(state, state.side).subs : 0;
  const canSub = !!state.side && !state.over && used < MAX_SUBS;
  return (
    <Screen>
      <Row style={{ justifyContent: 'center' }}>
        <View style={s.badge}><T style={{ fontSize: 12, fontWeight: '600' }}>{state.over ? 'FINISHED' : 'LIVE SIMULATION'}</T></View>
      </Row>
      <Row>
        <T style={[s.club, { textAlign: 'left' }]} numberOfLines={2}>{state.clubs.home}</T>
        <T style={s.score} accessibilityLabel={`Score ${state.score.home} to ${state.score.away}`}>{state.score.home} - {state.score.away}</T>
        <T style={[s.club, { textAlign: 'right' }]} numberOfLines={2}>{state.clubs.away}</T>
      </Row>
      <T style={{ textAlign: 'center', color: C.muted }}>{clockText(state.phase, state.minute)}</T>
      {state.connection === 'LOST' ? <T style={s.banner}>Connection lost. Rejoining; your tactics stay.</T> : null}
      {review ? <T style={s.banner} accessibilityLiveRegion="assertive">{review}</T> : null}
      <Pitch frame={state.frame} mine={state.side ?? 'home'} onPick={canSub ? (out) => setSubs({ out }) : null} />
      {state.side && !state.over ? (
        <Row style={{ justifyContent: 'center' }}>
          {Array.from({ length: MAX_SUBS }, (_, i) => <T key={i} style={{ color: i < MAX_SUBS - used ? C.lime : C.line, fontWeight: '700' }}>⇄</T>)}
          <Muted>{canSub ? 'Tap one of your players to replace him' : 'No substitutions left'}</Muted>
        </Row>
      ) : null}
      {subs && canSub ? <Subs state={state} send={send} firstOut={subs.out} onClose={() => setSubs(null)} /> : null}
      {latestLine(state) ? <T style={s.event}>{latestLine(state)}</T> : null}
      {state.notice ? <T style={{ textAlign: 'center', color: C.redSoft }}>{errorText(state.notice)}</T> : null}
      <DataHub state={state} />
      {state.over ? <FullTime state={state} /> : state.side ? <Controls state={state} send={send} onSubs={() => setSubs({ out: null })} /> : <Muted>You are watching. Only the two managers can change tactics.</Muted>}
    </Screen>
  );
}

const s = StyleSheet.create({
  pitch: { width: '100%', aspectRatio: 105 / 68, backgroundColor: C.charcoal, borderWidth: 1, borderColor: C.line },
  mark: { position: 'absolute', backgroundColor: C.line },
  circle: { position: 'absolute', left: '50%', top: '50%', width: 60, height: 60, marginLeft: -30, marginTop: -30, borderRadius: 30, borderWidth: 1, borderColor: C.line },
  box: { position: 'absolute', top: '20%', height: '60%', width: '15.7%', borderWidth: 1, borderColor: C.line },
  badge: { backgroundColor: C.redDark, borderRadius: 999, paddingVertical: 5, paddingHorizontal: 12 },
  club: { flex: 1, fontSize: 13, fontWeight: '600' },
  score: { fontSize: 40, fontWeight: '700' },
  banner: { borderWidth: 1, borderColor: C.red, borderRadius: 10, backgroundColor: C.charcoal, padding: 10, textAlign: 'center', fontWeight: '600', color: C.redSoft },
  event: { borderWidth: 1, borderColor: C.border, borderRadius: 10, padding: 10, textAlign: 'center', fontSize: 13 },
  control: { flex: 1, minHeight: 48, borderRadius: 8, borderWidth: 2, borderColor: C.border, backgroundColor: C.charcoal, alignItems: 'center', justifyContent: 'center' },
  controlOn: { backgroundColor: C.violet, borderColor: C.lime },
  tweak: { borderRadius: 999, borderColor: C.violet },
  mentality: { minWidth: 90, minHeight: 42 },
  touchlineControl: { minWidth: 92, minHeight: 44, paddingHorizontal: 10, borderRadius: 999, borderWidth: 2, backgroundColor: C.charcoal, alignItems: 'center', justifyContent: 'center' },
  controlText: { fontSize: 10, fontWeight: '600', textAlign: 'center' },
  sheet: { maxHeight: '80%', backgroundColor: C.charcoal, borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 16, gap: 8 },
  sheetRow: { flexDirection: 'row', gap: 8, minHeight: 50, alignItems: 'center', paddingHorizontal: 6, borderRadius: 8, borderBottomWidth: 1, borderBottomColor: C.border },
  sheetRowOn: { backgroundColor: '#2B1B4D' },
  result: { gap: 8 },
  dataPitch: { width: '100%', aspectRatio: 105 / 68, borderWidth: 1, borderColor: C.violet, backgroundColor: '#10251B', overflow: 'hidden' },
  dataToggle: { flex: 1, minHeight: 36, justifyContent: 'center', alignItems: 'center', borderRadius: 8, borderWidth: 1, borderColor: C.border },
  dataToggleOn: { borderColor: C.lime, backgroundColor: C.violet },
  dataToggleText: { fontSize: 10, fontWeight: '600' },
  averageMarker: { position: 'absolute', width: 42, height: 16, marginLeft: -21, marginTop: -8, borderRadius: 8, backgroundColor: C.lime, alignItems: 'center', justifyContent: 'center' },
  averageMarkerText: { color: C.black, fontSize: 8, fontWeight: '700' },
  networkLine: { position: 'absolute', height: 2, marginTop: -1, backgroundColor: C.violetSoft },
  zoneGrid: { flexDirection: 'row', flexWrap: 'wrap', width: '100%', aspectRatio: 5 / 4, borderWidth: 1, borderColor: C.border },
  zoneCell: { width: '20%', height: '25%', borderWidth: 0.5, borderColor: C.border, alignItems: 'center', justifyContent: 'center' },
  zoneCount: { fontSize: 10, fontWeight: '600' },
});
