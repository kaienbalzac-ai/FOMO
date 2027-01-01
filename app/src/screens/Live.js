import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useApp, useLoad } from '../context';
import { commentary } from '../commentary';
import { errorText, num } from '../format';
import { MAX_SUBS, activeOrder, clockText, currentMentality, currentStrategy, focusWord, teamSheet } from '../liveState';
import { isStruggling } from '../matchReport';
import { instructionLockReason } from '../../../shared/tactics';
import { C } from '../theme';
import { useLiveMatch } from '../useLiveMatch';
import { useMatchSounds } from '../useMatchSounds';
import { crowdMood, stadiumLevel } from '../ground';
import { songNow, walkout } from '../walkout';
import CoinToss from './CoinToss';
import Lobby from './Lobby';
import PlayerSheet from './PlayerSheet';
import { FoeSheet, StatsSheet, SubsSheet, TacticsSheet, TalkSheet } from './LiveSheets';
import VarScreen from './VarScreen';
import { Button, Card, Muted, Row, Screen, T, Tabs, Waiting } from '../ui';
import { MatchReport } from './MatchReport';
import { RankedResult } from './Ranked';
import MatchStage, { MomentumBar, Timeline } from './MatchStage';
import { MINDSETS, mindsetOf } from '../matchView';
import { loadChoice, saveChoice } from '../storage';
import Highlights from './Highlights';
import { Room } from './DressingRoom';
import { PenaltyCard } from './MatchIntro';
import { castOf, penaltyNow } from '../story';
import { FullTimeScene, Strip } from './MatchScenes';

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

// Short orders for one player, on the first page of his sheet
function Now({ state, playerId, send, onClose }) {
  const d = state.dataHub?.players.find((p) => p.playerId === playerId), order = activeOrder(state, playerId);
  const keeper = state.lineups[state.side].find((p) => p.id === playerId).position === 'GK';
  return (
    <>
      {d ? (
        <Row style={{ flexWrap: 'wrap', gap: 6 }}>
          {[['Energy', d.energy === null ? '–' : `${d.energy}%`], ['Mood', typeof d.focus === 'number' ? focusWord(d.focus) : '–'], ['Passes', `${d.passesCompleted}/${d.passesAttempted}`], ['Shots', d.shots], ['Tackles', d.tackles], ['Lost ball', d.losses]].map(([name, value]) => (
            <View key={name} style={s.fact}><T style={{ fontWeight: '800' }}>{value}</T><Muted style={{ fontSize: 10 }}>{name}</Muted></View>
          ))}
        </Row>
      ) : null}
      {d && isStruggling(d.rating) ? <T style={{ color: YELLOW, fontWeight: '600' }}>He is struggling. An order or a change may help.</T> : null}
      {keeper ? <Muted>The goalkeeper does not take orders.</Muted> : ORDERS.map(([value, name, good, bad]) => {
        const on = order?.value === value;
        return (
          <Pressable key={value} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => { send({ type: 'PLAYER_ORDER', player: playerId, value }); onClose(); }} style={[s.order, on && s.controlOn]}>
            <Row style={{ justifyContent: 'space-between' }}><T style={{ fontWeight: '700' }}>{name}</T>{on ? <T style={{ color: C.lime }}>{order.left}s</T> : null}</Row>
            <T style={{ fontSize: 12, color: C.lime }}>▲ {good}</T><T style={{ fontSize: 12, color: YELLOW }}>▼ {bad}</T>
          </Pressable>
        );
      })}
      {keeper ? null : <Muted>An order lasts 40 seconds. Three players can have one at a time.</Muted>}
    </>
  );
}

// His sheet during the match: orders for now, his role and his own jobs
function LivePlayer({ state, playerId, send, canSub, onReplace, onClose }) {
  const squad = useLoad('/squad');
  const at = state.shape?.places.find((p) => p.id === playerId), full = squad.data?.players.find((p) => p.id === playerId);
  if (!at || !full) return null;
  const rating = state.dataHub?.players.find((p) => p.playerId === playerId)?.rating;
  return (
    <PlayerSheet player={full} height="62%" places={{ IP: at.position, OOP: at.positionOop }} roles={{ IP: at.roleIp, OOP: at.roleOop }} jobs={at.jobs} rating={typeof rating === 'number' && state.phase !== 'PRE_MATCH' ? rating : null}
      locked={(item, roleId) => (instructionLockReason(item.id, roleId, state.shape.instructions))}
      extra={state.lobby && !state.frame ? [] : [['NOW', <Now key="now" state={state} playerId={playerId} send={send} onClose={onClose} />]]}
      onRole={(phase, value) => send({ type: 'ROLE', player: playerId, value })} onJob={(value) => send({ type: 'JOB', player: playerId, value })}
      onReplace={onReplace} replaceReason={canSub || !onReplace ? null : 'No changes left.'} onClose={onClose} />
  );
}

// How brave the team is, in one row under the pitch. It works at once.
function Mindset({ state, send }) {
  const now = mindsetOf(currentStrategy(state), currentMentality(state));
  return (
    <View style={{ flexDirection: 'row', gap: 4 }} accessibilityRole="radiogroup">
      {MINDSETS.map(([id, name, strategy, mentality]) => (
        <Pressable key={id} accessibilityRole="radio" accessibilityState={{ checked: now === id }} onPress={() => { send({ type: 'STRATEGY', value: strategy }); send({ type: 'MENTALITY', value: mentality }); }}
          style={{ flex: 1, minHeight: 36, borderRadius: 8, borderWidth: 1, borderColor: now === id ? C.lime : C.border, backgroundColor: now === id ? C.violet : C.charcoal, alignItems: 'center', justifyContent: 'center' }}>
          <T style={{ fontSize: 11, fontWeight: '800' }}>{name}</T>
        </Pressable>
      ))}
    </View>
  );
}

// Always at the bottom of the screen, so nothing has to be scrolled to
function Bar({ used, onOpen }) {
  return (
    <View style={s.bar}>
      {[['SUBS', '⇄', `SUBS ${used}/${MAX_SUBS}`], ['TACTICS', '▦', 'TACTICS'], ['TALK', '✆', 'TALK'], ['STATS', '▤', 'STATS']].map(([id, icon, label]) => (
        <Pressable key={id} accessibilityRole="button" accessibilityLabel={label} onPress={() => onOpen(id)} style={s.barButton}>
          <T style={{ fontSize: 18, color: C.lime, lineHeight: 22 }}>{icon}</T><T style={{ fontSize: 11, fontWeight: '800' }}>{label}</T>
        </Pressable>
      ))}
    </View>
  );
}

// What the match gave you, in one strip
function FullTime({ state, fixtureId }) {
  const { go } = useApp();
  const [watching, setWatching] = useState(false);
  const [all, setAll] = useState(false);
  const r = state.over.rewards, p = state.over.penalties;
  const mark = (x, me = state.side ?? 'home') => Math.sign(x[me] - x[me === 'home' ? 'away' : 'home']), mood = state.side ? mark(state.score) || (p ? mark(p) : 0) : 0;
  const money = r ? [['Match', r.match_cr], ['Tickets', r.ticket_cr], ['Prize', r.prize_cr], ['Jerseys', r.jersey_cr], ['Sponsors', r.sponsor_cr], ['TV', r.tv_cr]].filter(([, cr]) => Number(cr) > 0) : [];
  return (
    <>
      <FullTimeScene mood={mood} skin={state.ground?.skin} />
      {state.side && state.competition === 'RANKED' ? <RankedResult fixtureId={fixtureId} /> : null}
      {p ? <T style={{ textAlign: 'center', fontWeight: '700' }}>Penalties {p.home} - {p.away}</T> : null}
      {r ? (
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: all }} onPress={() => setAll(!all)}>
          <Card style={{ padding: 10, gap: 6 }}>
            <Row>{[['CR', money.reduce((t, [, cr]) => t + Number(cr), 0)], ['XP', r.xp], ['FANS', r.fans_gained]].map(([name, value]) => <View key={name} style={{ flex: 1, alignItems: 'center' }}><T style={{ fontWeight: '900', fontSize: 16, color: C.lime }}>+{num(value)}</T><Muted style={{ fontSize: 10 }}>{name}</Muted></View>)}<T style={{ color: C.muted }}>{all ? '▴' : '▾'}</T></Row>
            {all ? money.map(([name, cr]) => <Row key={name}><Muted style={{ flex: 1 }}>{name}{name === 'Tickets' ? ` · ${num(r.attendance)} fans` : ''}</Muted><T style={{ fontSize: 13 }}>{num(cr)} CR</T></Row>) : null}
          </Card>
        </Pressable>
      ) : null}
      <Row>
        {state.side ? <View style={{ flex: 1 }}><Button label="HIGHLIGHTS" onPress={() => setWatching(true)} /></View> : null}
        <View style={{ flex: 1 }}><Button label="FULL MATCH" kind="quiet" onPress={() => go('replay', { fixtureId: String(fixtureId), back: 'matches', tab: 'live' })} /></View>
      </Row>
      {watching ? <Highlights fixtureId={fixtureId} onClose={() => setWatching(false)} /> : null}
    </>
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
      <Muted style={{ textAlign: 'center' }}>Tap a player for his role, or use the buttons below.</Muted>
    </Room>
  );
}

export default function Live({ fixtureId }) {
  const { token, api, go } = useApp();
  const { state, send, ready, tell, dispatch } = useLiveMatch(token, fixtureId);
  const [pace, setPace] = useState(null); // KEY: quiet play runs fast · FULL: everything at real speed
  const [foe, setFoe] = useState(null); // the opponent whose sheet is open
  const club = useLoad('/settings/club');
  const sound = useMatchSounds(state, api);
  const [picked, setPicked] = useState(null); // the player whose sheet is open
  const [open, setOpen] = useState(null); // SUBS, TACTICS, TEAM, TALK or STATS
  const [out, setOut] = useState(null); // the player chosen to come off

  useEffect(() => {
    if (!state.notice) return undefined;
    const timer = setTimeout(() => dispatch({ type: 'NOTICE_SEEN' }), 3000);
    return () => clearTimeout(timer);
  }, [state.notice, dispatch]);

  useEffect(() => { loadChoice('fomo.pace').then((x) => setPace(x === 'FULL' ? 'FULL' : 'KEY')); }, []);
  const connected = state.joined && state.connection === 'OPEN', busy = !!(open || picked || foe);
  useEffect(() => { if (connected && pace && state.side) tell('PACE', { value: pace }); }, [connected, pace, state.side, tell]);
  useEffect(() => { if (connected && state.side) tell('HOLD', { on: busy }); }, [connected, busy, state.side, tell]);

  // One of ours cannot go on: the list of substitutes opens by itself. If nobody is chosen, the best one comes on.
  const injured = state.side ? state.events.findLast((e) => e.type === 'INJURY' && e.side === state.side) : null;
  const needed = injured && state.frame && state.frame.tick - injured.tick < 300 && !state.events.some((e) => e.seq > injured.seq && ['SUBSTITUTION', 'OFF_HURT'].includes(e.type) && e.side === state.side) ? injured.playerId : null;
  useEffect(() => {
    if (!needed) return undefined;
    setPicked(null); setFoe(null); setOut(needed); setOpen('SUBS');
    return () => { setOut(null); setOpen((now) => (now === 'SUBS' ? null : now)); }; // someone is on: back to the match
  }, [needed]);

  if (!state.joined) {
    return (
      <Screen>
        {state.notice ? <T>{errorText(state.notice)}</T> : <><T style={{ textAlign: 'center', fontWeight: '700' }}>The teams are in the tunnel…</T><Waiting /></>}
      </Screen>
    );
  }
  if (state.lobby && !state.frame) {
    return (
      <>
        <Lobby state={state} send={send} ready={ready} onPlayer={setPicked} />
        {picked && state.side ? <LivePlayer state={state} playerId={picked} send={send} onClose={() => setPicked(null)} /> : null}
      </>
    );
  }
  const numbers = new Map([...state.lineups.home, ...state.lineups.away].map((p) => [p.id, p.number]));
  const entering = songNow({ ...state.frame, phase: state.phase });
  const playing = !!state.side && !state.over, used = state.side ? teamSheet(state, state.side).subs : 0, canSub = playing && used < MAX_SUBS;
  const live = playing && state.dataHub ? new Map(state.dataHub.players.map((p) => [p.playerId, p])) : null;
  const penalty = penaltyNow(state);
  const resting = playing && (state.phase === 'HALF_TIME' || state.phase === 'ET_BREAK');
  const onPitch = playing && picked && teamSheet(state, state.side).pitch.some((p) => p.id === picked);
  const close = () => { setOpen(null); setOut(null); };
  return (
    <View style={{ flex: 1 }}>
      <Screen>
        <Row>
          <T style={[s.club, { textAlign: 'left' }]} numberOfLines={2}>{state.clubs.home}</T>
          <View style={{ alignItems: 'center' }}>
            <T style={s.score} accessibilityLabel={`Score ${state.score.home} to ${state.score.away}`}>{state.score.home} - {state.score.away}</T>
            <Row style={{ gap: 6 }}><View style={[s.dot, state.over && { backgroundColor: C.muted }]} /><T style={{ color: C.muted, fontSize: 12, fontWeight: '700' }}>{state.over ? 'FULL TIME' : clockText(state.phase, state.minute)}</T></Row>
          </View>
          <T style={[s.club, { textAlign: 'right' }]} numberOfLines={2}>{state.clubs.away}</T>
          {sound && !state.over ? <Pressable accessibilityRole="button" accessibilityLabel={sound[0] ? 'Turn match sound off' : 'Turn match sound on'} onPress={sound[1]} style={s.sound}><T style={{ fontSize: 18 }}>{sound[0] ? '🔊' : '🔇'}</T></Pressable> : null}
        </Row>
        {state.frame && state.events.length ? <Timeline state={state} /> : null}
        {state.connection === 'LOST' ? <T style={s.banner}>Connection lost. Rejoining; your tactics stay.</T> : null}
        {entering ? <T style={{ textAlign: 'center', fontWeight: '700', color: entering.side === (state.side ?? 'home') ? C.lime : C.violetSoft }} accessibilityLiveRegion="polite">♪ {state.clubs[entering.side]}</T> : null}
        {penalty ? <PenaltyCard key={penalty.seq} penalty={penalty} /> : null}
        {state.over ? null : resting ? <><View style={{ borderRadius: 14, overflow: 'hidden' }}><Strip whistle>{state.phase === 'HALF_TIME' ? 'HALF TIME' : 'EXTRA TIME'}</Strip></View><HalfTime state={state} logo={club.data?.logoData} onPick={setPicked} onTeam={() => setOpen('TEAM')} /></>
          : <MatchStage onOpen={playing ? setOpen : null} onFoe={playing ? setFoe : null} marks={state.shape?.marks} tester={state.tester} onDebug={(on) => tell('DEBUG', { on })}
              tools={playing ? <Pressable accessibilityRole="button" accessibilityLabel="Show everything, or only the highlights" onPress={() => { const to = pace === 'KEY' ? 'FULL' : 'KEY'; setPace(to); saveChoice('fomo.pace', to); }} style={s.pace}><T style={{ fontSize: 11, fontWeight: '800', color: C.lime }}>{pace === 'KEY' ? 'HIGHLIGHTS ONLY' : 'EVERY MINUTE'}</T></Pressable> : null} state={state} people={castOf(state.lineups)} logos={club.data?.logoData && state.side ? { [state.side]: club.data.logoData } : null} events={state.events} ground={state.ground} mood={crowdMood(state.frame, state.events)} numbers={numbers} goals={state.score.home + state.score.away} frame={walkout(state.frame)} mine={state.side ?? 'home'} live={live} ordered={(id) => activeOrder(state, id)} onPick={playing ? setPicked : null} weather={state.weather}><CoinToss frame={state.frame} events={state.events} clubs={state.clubs} /><VarScreen state={state} mine={state.side ?? 'home'} /></MatchStage>}
        {state.over || resting ? null : <><MomentumBar state={state} />{playing ? <Mindset state={state} send={send} /> : null}</>}
        {playing && pace === 'KEY' && state.clock && !state.clock.rush ? <Muted style={{ textAlign: 'center' }}>The other manager wants to see every minute, so the match runs at full length.</Muted> : null}
        {state.notice ? <T style={{ textAlign: 'center', color: C.redSoft }}>{errorText(state.notice)}</T> : null}
        {state.over ? (
          <>
            <FullTime state={state} fixtureId={fixtureId} />
            <MatchReport hub={state.dataHub} lineups={state.lineups} clubs={state.clubs} score={state.score} yourSide={state.side} maps={<DataHub state={state} />} />
            <Button label="BACK TO CLUB HUB" kind="quiet" onPress={() => go('home')} />
          </>
        ) : <Commentary state={state} />}
        {!state.side && !state.over ? <><Muted>You are watching. Only the two managers can change tactics.</Muted><DataHub state={state} /></> : null}
      </Screen>
      {playing ? <Bar used={used} onOpen={setOpen} /> : null}
      {onPitch ? (
        <LivePlayer state={state} playerId={picked} send={send} canSub={canSub} onClose={() => setPicked(null)}
          onReplace={() => { setOut(picked); setPicked(null); setOpen('SUBS'); }} />
      ) : null}
      {playing && foe ? <FoeSheet state={state} playerId={foe} send={send} onClose={() => setFoe(null)} /> : null}
      {playing && open === 'SUBS' ? <SubsSheet state={state} send={send} firstOut={out} onClose={close} /> : null}
      {playing && (open === 'TACTICS' || open === 'TEAM') ? <TacticsSheet state={state} send={send} first={open === 'TEAM' ? 'TEAM' : 'PLAN'} onPlayer={(id) => { close(); setPicked(id); }} onClose={close} /> : null}
      {playing && open === 'TALK' ? <TalkSheet state={state} send={send} onClose={close} /> : null}
      {playing && open === 'STATS' ? <StatsSheet state={state} onClose={close}><DataHub state={state} /></StatsSheet> : null}
    </View>
  );
}

const s = StyleSheet.create({
  club: { flex: 1, fontSize: 13, fontWeight: '600' },
  score: { fontSize: 32, lineHeight: 36, fontWeight: '800' },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: C.red },
  bar: { flexDirection: 'row', gap: 6, padding: 8, borderTopWidth: 1, borderTopColor: C.border, backgroundColor: C.charcoal },
  barButton: { flex: 1, minHeight: 50, alignItems: 'center', justifyContent: 'center', borderRadius: 12, borderWidth: 1, borderColor: C.violet, backgroundColor: C.black },
  fact: { flexGrow: 1, flexBasis: '30%', alignItems: 'center', paddingVertical: 5, borderRadius: 8, backgroundColor: C.black },
  banner: { borderWidth: 1, borderColor: C.red, borderRadius: 10, backgroundColor: C.charcoal, padding: 10, textAlign: 'center', fontWeight: '600', color: C.redSoft },
  line: { minHeight: 30, alignItems: 'flex-start', paddingVertical: 5 },
  pace: { minHeight: 34, paddingHorizontal: 11, borderRadius: 9, borderWidth: 1, borderColor: C.lime, backgroundColor: C.charcoal, alignItems: 'center', justifyContent: 'center' },
  sound: { width: 36, height: 44, alignItems: 'center', justifyContent: 'center' },
  controlOn: { backgroundColor: C.violet, borderColor: C.lime },
  order: { borderRadius: 10, borderWidth: 2, borderColor: C.border, padding: 10, gap: 2 },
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
