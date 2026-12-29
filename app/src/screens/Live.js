import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useApp, useLoad } from '../context';
import { commentary } from '../commentary';
import { errorText, num } from '../format';
import {
  MAX_SUBS, activeOrder, clockText, cooldownLeft, currentMentality, currentStrategy, focusWord, shoutLeft, teamSheet, waitingPlan,
} from '../liveState';
import { FIT_COLOR, rankReplacements } from '../lineupHelp';
import { isStruggling, ratingColor } from '../matchReport';
import { C } from '../theme';
import { useLiveMatch } from '../useLiveMatch';
import { useMatchSounds } from '../useMatchSounds';
import { crowdMood, stadiumLevel } from '../ground';
import { songNow, walkout } from '../walkout';
import CoinToss from './CoinToss';
import Lobby from './Lobby';
import TeamBoard from './TeamBoard';
import VarScreen from './VarScreen';
import Face from './Face';
import { Button, Card, Muted, Row, Screen, T, Tabs, Title, Waiting } from '../ui';
import { MatchReport } from './MatchReport';
import MatchPitch from './MatchPitch';
import Highlights from './Highlights';
import { Room } from './DressingRoom';
import { PenaltyCard } from './MatchIntro';
import { penaltyNow } from '../story';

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
const YELLOW = '#FACC15';
// What is happening, in words. Newest first.
export function Commentary({ state }) {
  const [all, setAll] = useState(false);
  const lines = commentary(state);
  if (!lines.length) return null;
  return (
    <Card style={{ gap: 0 }}>
      <Row style={{ justifyContent: 'space-between' }}>
        <T style={{ fontWeight: '700', fontSize: 13 }}>Commentary</T>
        {lines.length > 4 ? (
          <Pressable accessibilityRole="button" onPress={() => setAll(!all)} style={{ minHeight: 40, justifyContent: 'center' }}><T style={{ color: C.violetSoft }}>{all ? 'Show less' : 'Show all'}</T></Pressable>
        ) : null}
      </Row>
      <View accessibilityLiveRegion="polite">
        {(all ? lines : lines.slice(0, 4)).map((x, i) => (
          <Row key={x.key} style={[s.line, x.big && { borderLeftWidth: 3, borderLeftColor: !x.side ? C.white : x.side === (state.side ?? 'home') ? C.lime : C.violetSoft, paddingLeft: 6 }]}>
            <T style={{ width: 30, fontSize: 12, color: C.muted }}>{x.minute}'</T>
            <T style={{ flex: 1, fontSize: 13, color: x.yours ? C.violetSoft : i ? '#D4D4D8' : C.white, fontWeight: x.big ? '700' : i ? '400' : '600' }}>{x.text}</T>
          </Row>
        ))}
      </View>
    </Card>
  );
}

const ORDERS = [
  ['PRESS_HARD', 'Press hard', 'Wins the ball more', 'Fouls more, tires faster'],
  ['TAKE_RISKS', 'Take risks', 'More shots and forward passes', 'Loses the ball more'],
  ['KEEP_SIMPLE', 'Keep it simple', 'Safer passing', 'Creates less'],
];

// Tap a player: how he is doing, one order for a short spell, or take him off
function PlayerSheet({ state, playerId, send, canSub, onReplace, onClose }) {
  const player = state.lineups[state.side].find((p) => p.id === playerId);
  const d = state.dataHub?.players.find((p) => p.playerId === playerId);
  const order = activeOrder(state, playerId);
  const keeper = player.position === 'GK';
  return (
    <Modal transparent visible animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.6)' }}>
        <View style={s.sheet}>
          <Row>
            <Face id={player.id} size={44} />
            <T style={{ fontWeight: '700' }}>{player.position}</T>
            <T style={{ flex: 1, fontWeight: '700', fontSize: 16 }} numberOfLines={1}>{player.name}</T>
            {typeof d?.rating === 'number' ? <T style={{ fontWeight: '800', fontSize: 22, color: ratingColor(d.rating) }}>{d.rating.toFixed(1)}</T> : null}
          </Row>
          {d ? (
            <>
              <Muted>{d.energy === null ? '' : `⚡ ${d.energy}% · `}{typeof d.focus === 'number' ? `${focusWord(d.focus)} · ` : ''}{d.passesCompleted}/{d.passesAttempted} passes · {d.shots} shot{d.shots === 1 ? '' : 's'} · {d.tackles} tackle{d.tackles === 1 ? '' : 's'}</Muted>
              {isStruggling(d.rating) ? <T style={{ color: YELLOW, fontWeight: '600' }}>He is struggling. An order or a change may help.</T> : null}
            </>
          ) : null}
          {keeper ? <Muted>The goalkeeper does not take orders.</Muted> : ORDERS.map(([value, name, good, bad]) => {
            const on = order?.value === value;
            return (
              <Pressable key={value} accessibilityRole="button" accessibilityState={{ selected: on }}
                onPress={() => { send({ type: 'PLAYER_ORDER', player: playerId, value }); onClose(); }} style={[s.order, on && s.controlOn]}>
                <Row style={{ justifyContent: 'space-between' }}><T style={{ fontWeight: '700' }}>{name}</T>{on ? <T style={{ color: C.lime }}>{order.left}s</T> : null}</Row>
                <T style={{ fontSize: 12, color: C.lime }}>▲ {good}</T><T style={{ fontSize: 12, color: YELLOW }}>▼ {bad}</T>
              </Pressable>
            );
          })}
          {keeper ? null : <Muted>An order lasts 40 seconds. Three players can have one at a time.</Muted>}
          <Row>
            <View style={{ flex: 1 }}><Button label="CLOSE" kind="quiet" onPress={onClose} /></View>
            <View style={{ flex: 1 }}><Button label="REPLACE" disabled={!canSub} onPress={onReplace} /></View>
          </Row>
        </View>
      </View>
    </Modal>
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
      <Face id={p.id} size={34} />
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

const SHOUTS = [
  ['ENCOURAGE', 'Encourage', 'Best when players are nervous'], ['DEMAND_MORE', 'Demand more', 'For tough players, when not winning'],
  ['PRAISE', 'Praise', 'For players having a good match'], ['CALM_DOWN', 'Calm down', 'Fewer fouls, steadies nerves'],
];

// Words for the whole team. How they land depends on each player and the match so far.
function Shouts({ state, send }) {
  const left = shoutLeft(state);
  const focus = (state.dataHub?.players ?? []).filter((p) => p.side === state.side && typeof p.focus === 'number').map((p) => p.focus);
  const count = (test) => focus.filter(test).length;
  return (
    <>
      <Row style={{ justifyContent: 'space-between' }}><Muted>TALK TO THE TEAM{left ? ` · ${left}s` : ''}</Muted>{focus.length ? <Muted>{count((f) => f >= 15)} sharp · {count((f) => f <= -15)} nervous</Muted> : null}</Row>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {SHOUTS.map(([value, name, help]) => (
          <Pressable key={value} accessibilityRole="button" accessibilityState={{ disabled: left > 0 }} disabled={left > 0} onPress={() => send({ type: 'SHOUT', value })}
            style={[s.shout, left > 0 && { opacity: 0.5 }]}>
            <T style={{ fontWeight: '700', fontSize: 13 }}>{name}</T><Muted style={{ fontSize: 11 }}>{help}</Muted>
          </Pressable>
        ))}
      </View>
    </>
  );
}

function Controls({ state, send, onSubs, onTeam }) {
  const strategy = currentStrategy(state);
  const mentality = currentMentality(state);
  const used = teamSheet(state, state.side).subs;
  const waiting = { strategy: waitingPlan(state, 'STRATEGY'), mentality: waitingPlan(state, 'MENTALITY'), tweak: waitingPlan(state, 'TWEAK'), shape: waitingPlan(state, 'FORMATION') && 'new shape'.toUpperCase() };
  return (
    <>
      <Button label="TEAM · FORMATION" kind="quiet" onPress={onTeam} />
      <View style={s.plan} accessibilityLiveRegion="polite">
        <T style={{ fontWeight: '700', fontSize: 13, color: Object.values(waiting).some(Boolean) ? YELLOW : C.white }}>
          {Object.values(waiting).some(Boolean) ? `NEXT: ${Object.values(waiting).filter(Boolean).map((x) => x.replaceAll('_', ' ')).join(' · ')}` : 'Change your plan at any time'}
        </T>
        <Muted>{Object.values(waiting).some(Boolean) ? 'Starts when the ball is next out of play.' : 'It starts at the next stoppage: a foul, a goal, or the ball going out.'}</Muted>
      </View>
      <Muted>STRATEGY</Muted>
      <Row style={{ gap: 4 }}>
        {STRATEGIES.map((x) => (
          <Pressable key={x} accessibilityRole="button" accessibilityState={{ selected: strategy === x }} onPress={() => send({ type: 'STRATEGY', value: x })}
            style={[s.control, strategy === x && s.controlOn, waiting.strategy === x && s.controlNext]}>
            <T style={s.controlText}>{x}</T>
          </Pressable>
        ))}
      </Row>
      <Muted>DYNAMIC MENTALITY</Muted>
      <Row style={{ flexWrap: 'wrap', gap: 4 }}>
        {MENTALITIES.map((value) => (
          <Pressable key={value} accessibilityRole="button" accessibilityState={{ selected: mentality === value }}
            onPress={() => send({ type: 'MENTALITY', value })}
            style={[s.control, s.mentality, mentality === value && s.controlOn, waiting.mentality === value && s.controlNext]}>
            <T style={s.controlText}>{value.replaceAll('_', ' ')}</T>
          </Pressable>
        ))}
      </Row>
      <Shouts state={state} send={send} />
      <Muted>QUICK CHANGES</Muted>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <Row style={{ gap: 4 }}>
          {TWEAKS.map((value) => {
            const left = cooldownLeft(state, value);
            return (
              <Pressable key={value} accessibilityRole="button" accessibilityState={{ disabled: left > 0 }}
                disabled={left > 0} onPress={() => send({ type: 'TWEAK', value })}
                style={[s.touchlineControl, s.tweak, left > 0 && { borderColor: C.border }, waiting.tweak === value && s.controlNext]}>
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
              style={[s.touchlineControl, s.tweak, left > 0 && { borderColor: C.border }, waiting.tweak === value && s.controlNext]}>
              <T style={[s.controlText, left > 0 && { color: C.muted }]}>{label}{left > 0 ? ` ${left}s` : ''}</T>
            </Pressable>
          );
        })}
      </Row>
      <Button label={`SUBS ${used} / ${MAX_SUBS}`} disabled={used >= MAX_SUBS} reason="No substitutions left." onPress={onSubs} />
    </>
  );
}

function FullTime({ state, fixtureId }) {
  const { go } = useApp();
  const [watching, setWatching] = useState(false);
  const r = state.over.rewards;
  const p = state.over.penalties;
  return (
    <View style={s.result}>
      <Title>Full time</Title>
      {p ? <T>Penalties {p.home} - {p.away}</T> : null}
      {r ? <T>+{num(r.xp)} XP · +{num(['match_cr', 'ticket_cr', 'prize_cr', 'jersey_cr', 'sponsor_cr', 'tv_cr'].reduce((t, k) => t + Number(r[k]), 0))} CR · +{num(r.fans_gained)} fans</T> : null}
      {r && (Number(r.jersey_cr) || Number(r.sponsor_cr)) ? <Muted>Jerseys {num(r.jersey_cr)} CR · Sponsors {num(r.sponsor_cr)} CR · TV {num(r.tv_cr)} CR</Muted> : null}
      {r && Number(r.ticket_cr) > 0 ? <Muted>Tickets {num(r.ticket_cr)} CR from {num(r.attendance)} fans</Muted> : null}
      {state.side ? <Button label="WATCH HIGHLIGHTS" onPress={() => setWatching(true)} /> : null}
      {watching ? <Highlights fixtureId={fixtureId} onClose={() => setWatching(false)} /> : null}
      <Button label="WATCH FULL MATCH" kind="quiet" onPress={() => go('replay', { fixtureId: String(fixtureId), back: 'matches', tab: 'live' })} />
      <Button label="BACK TO CLUB HUB" kind="quiet" onPress={() => go('home')} />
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

// Half time: your team in the dressing room, with how each player is doing
function HalfTime({ state, logo, onPick, onTeam }) {
  const stadium = useLoad('/stadium');
  const level = stadium.data ? stadiumLevel(Object.fromEntries(stadium.data.stands.map((x) => [x.side, x.level]))) : 1;
  const { pitch, bench } = teamSheet(state, state.side);
  const numbers = new Map((state.dataHub?.players ?? []).map((p) => [p.playerId, p]));
  const seat = (p, starter) => {
    const d = numbers.get(p.id), rated = starter && typeof d?.rating === 'number';
    return { id: p.id, name: p.name, number: p.number, starter, line: rated ? `${d.rating.toFixed(1)}${d.energy === null ? '' : ` ⚡${d.energy}`}` : p.position, warn: rated && (isStruggling(d.rating) || d.energy < 35) };
  };
  return (
    <Room level={level} club={state.clubs[state.side]} logo={logo} players={[...pitch.map((p) => seat(p, true)), ...bench.map((p) => seat(p, false))]}
      onPick={(id) => (pitch.some((p) => p.id === id) ? onPick(id) : null)}>
      <T style={{ fontWeight: '800', fontSize: 15 }}>{state.phase === 'HALF_TIME' ? 'HALF TIME' : 'BREAK'}</T>
      <T style={{ fontSize: 26, fontWeight: '900' }}>{state.score.home} - {state.score.away}</T>
      <View style={{ width: 120 }}><Button label="TEAM" onPress={onTeam} /></View>
      <Muted style={{ textAlign: 'center' }}>Set your shape and players, or talk to them below.</Muted>
    </Room>
  );
}

export default function Live({ fixtureId }) {
  const { token, api } = useApp();
  const { state, send, ready, dispatch } = useLiveMatch(token, fixtureId);
  const club = useLoad('/settings/club');
  const sound = useMatchSounds(state, api);
  const [picked, setPicked] = useState(null); // the player whose sheet is open
  const [team, setTeam] = useState(false);
  const [subs, setSubs] = useState(null); // { out } while the substitution sheet is open

  useEffect(() => {
    if (!state.notice) return undefined;
    const timer = setTimeout(() => dispatch({ type: 'NOTICE_SEEN' }), 3000);
    return () => clearTimeout(timer);
  }, [state.notice, dispatch]);

  if (!state.joined) {
    return (
      <Screen>
        {state.notice ? <T>{errorText(state.notice)}</T> : <><T style={{ textAlign: 'center', fontWeight: '700' }}>The teams are in the tunnel…</T><Waiting /></>}
      </Screen>
    );
  }
  if (state.lobby && !state.frame) return <Lobby state={state} send={send} ready={ready} />;
  const numbers = new Map([...state.lineups.home, ...state.lineups.away].map((p) => [p.id, p.number]));
  const entering = songNow({ ...state.frame, phase: state.phase });
  const used = state.side ? teamSheet(state, state.side).subs : 0;
  const canSub = !!state.side && !state.over && used < MAX_SUBS;
  const playing = !!state.side && !state.over;
  const live = playing && state.dataHub ? new Map(state.dataHub.players.map((p) => [p.playerId, p])) : null;
  const penalty = penaltyNow(state);
  const resting = playing && (state.phase === 'HALF_TIME' || state.phase === 'ET_BREAK');
  const onPitch = playing && picked && teamSheet(state, state.side).pitch.some((p) => p.id === picked);
  return (
    <Screen>
      <Row style={{ justifyContent: 'center' }}>
        <View style={s.badge}><T style={{ fontSize: 12, fontWeight: '600' }}>{state.over ? 'FINISHED' : 'LIVE SIMULATION'}</T></View>
        {sound ? <Pressable accessibilityRole="button" accessibilityLabel={sound[0] ? 'Turn match sound off' : 'Turn match sound on'} onPress={sound[1]} style={s.sound}><T style={{ fontSize: 20 }}>{sound[0] ? '🔊' : '🔇'}</T></Pressable> : null}
      </Row>
      <Row>
        <T style={[s.club, { textAlign: 'left' }]} numberOfLines={2}>{state.clubs.home}</T>
        <T style={s.score} accessibilityLabel={`Score ${state.score.home} to ${state.score.away}`}>{state.score.home} - {state.score.away}</T>
        <T style={[s.club, { textAlign: 'right' }]} numberOfLines={2}>{state.clubs.away}</T>
      </Row>
      <T style={{ textAlign: 'center', color: C.muted }}>{clockText(state.phase, state.minute)}</T>
      {state.connection === 'LOST' ? <T style={s.banner}>Connection lost. Rejoining; your tactics stay.</T> : null}
      {entering ? <T style={{ textAlign: 'center', fontWeight: '700', color: entering.side === (state.side ?? 'home') ? C.lime : C.violetSoft }} accessibilityLiveRegion="polite">♪ {state.clubs[entering.side]}</T>
        : state.phase === 'PRE_MATCH' ? <T style={{ textAlign: 'center', fontWeight: '700' }}>Get ready</T> : null}
      {penalty ? <PenaltyCard key={penalty.seq} penalty={penalty} /> : null}
      {resting ? <HalfTime state={state} logo={club.data?.logoData} onPick={setPicked} onTeam={() => setTeam(true)} /> : <MatchPitch ground={state.ground} mood={crowdMood(state.frame, state.events)} numbers={numbers} goals={state.score.home + state.score.away} frame={walkout(state.frame)} mine={state.side ?? 'home'} live={live} ordered={(id) => activeOrder(state, id)} onPick={playing ? setPicked : null} weather={state.weather}><CoinToss frame={state.frame} events={state.events} clubs={state.clubs} /><VarScreen state={state} /></MatchPitch>}
      {state.side && !state.over ? (
        <Row style={{ justifyContent: 'center' }}>
          {Array.from({ length: MAX_SUBS }, (_, i) => <T key={i} style={{ color: i < MAX_SUBS - used ? C.lime : C.line, fontWeight: '700' }}>⇄</T>)}
          <Muted>Tap a player for orders or a change</Muted>
        </Row>
      ) : null}
      {onPitch ? (
        <PlayerSheet state={state} playerId={picked} send={send} canSub={canSub} onClose={() => setPicked(null)}
          onReplace={() => { setSubs({ out: picked }); setPicked(null); }} />
      ) : null}
      {team && playing && state.shape ? <TeamBoard state={state} send={send} onClose={() => setTeam(false)} /> : null}
      {subs && canSub ? <Subs state={state} send={send} firstOut={subs.out} onClose={() => setSubs(null)} /> : null}
      <Commentary state={state} />
      {state.notice ? <T style={{ textAlign: 'center', color: C.redSoft }}>{errorText(state.notice)}</T> : null}
      {state.over ? <><FullTime state={state} fixtureId={fixtureId} /><MatchReport hub={state.dataHub} lineups={state.lineups} clubs={state.clubs} score={state.score} yourSide={state.side} /></> : state.side ? <Controls state={state} send={send} onSubs={() => setSubs({ out: null })} onTeam={() => setTeam(true)} /> : <Muted>You are watching. Only the two managers can change tactics.</Muted>}
      <DataHub state={state} />
    </Screen>
  );
}

const s = StyleSheet.create({
  badge: { backgroundColor: C.redDark, borderRadius: 999, paddingVertical: 5, paddingHorizontal: 12 },
  club: { flex: 1, fontSize: 13, fontWeight: '600' },
  score: { fontSize: 40, fontWeight: '700' },
  banner: { borderWidth: 1, borderColor: C.red, borderRadius: 10, backgroundColor: C.charcoal, padding: 10, textAlign: 'center', fontWeight: '600', color: C.redSoft },
  line: { minHeight: 30, alignItems: 'flex-start', paddingVertical: 5 },
  control: { flex: 1, minHeight: 48, borderRadius: 8, borderWidth: 2, borderColor: C.border, backgroundColor: C.charcoal, alignItems: 'center', justifyContent: 'center' },
  controlNext: { borderColor: YELLOW, borderStyle: 'dashed' },
  plan: { borderRadius: 10, borderWidth: 1, borderColor: C.border, backgroundColor: C.charcoal, padding: 10, gap: 2 },
  sound: { position: 'absolute', right: 0, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  controlOn: { backgroundColor: C.violet, borderColor: C.lime },
  tweak: { borderRadius: 999, borderColor: C.violet },
  mentality: { minWidth: 90, minHeight: 42 },
  touchlineControl: { minWidth: 92, minHeight: 44, paddingHorizontal: 10, borderRadius: 999, borderWidth: 2, backgroundColor: C.charcoal, alignItems: 'center', justifyContent: 'center' },
  controlText: { fontSize: 10, fontWeight: '600', textAlign: 'center' },
  sheet: { maxHeight: '80%', backgroundColor: C.charcoal, borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 16, gap: 8 },
  shout: { flexGrow: 1, flexBasis: '45%', minHeight: 54, borderRadius: 10, borderWidth: 1, borderColor: C.violet, backgroundColor: C.charcoal, paddingHorizontal: 10, paddingVertical: 7, justifyContent: 'center', gap: 2 },
  order: { borderRadius: 10, borderWidth: 2, borderColor: C.border, padding: 10, gap: 2 },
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
