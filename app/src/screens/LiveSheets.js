import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { config } from '../../../shared/rules';
import { useLoad } from '../context';
import { FIT_COLOR, fitTag, rankReplacements, recommendSubs } from '../lineupHelp';
import { MAX_SUBS, clockText, cooldownLeft, currentMentality, currentStrategy, shoutLeft, teamSheet, waitingPlan } from '../liveState';
import { ratingColor } from '../matchReport';
import { energyColor } from '../matchView';
import { C } from '../theme';
import { Button, Muted, Row, T, Tabs } from '../ui';
import Face from './Face';
import { Momentum, Ratings, Stats } from './MatchReport';
import { AttackFields, DefenceFields, Segments } from './TacticVisuals';
import { BoardBody } from './TeamBoard';

const YELLOW = '#FACC15';

// A panel over the lower part of the screen. The pitch above it stays in view and the match goes on.
export function Sheet({ title, state, onClose, children, footer }) {
  return (
    <Modal transparent visible animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable accessibilityLabel="Close" onPress={onClose} style={{ flex: 1 }} />
        <View style={s.sheet}>
          <Row>
            <T style={{ flex: 1, fontWeight: '800', fontSize: 16 }}>{title}</T>
            <T style={{ fontWeight: '800', color: C.lime }}>{state.score.home} - {state.score.away}</T><Muted>{clockText(state.phase, state.minute)}</Muted>
            <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={s.close}><T style={{ fontSize: 20, color: C.lime }}>×</T></Pressable>
          </Row>
          {state.clock?.held ? <T style={{ color: YELLOW, fontSize: 11, fontWeight: '800' }}>❚❚ THE MATCH WAITS FOR YOU</T> : null}
          <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ gap: 10, paddingBottom: 6 }}>{children}</ScrollView>
          {footer}
        </View>
      </View>
    </Modal>
  );
}

const Score = ({ value, word }) => (
  <View style={{ width: 44, alignItems: 'center' }}>
    <T style={{ fontWeight: '900', fontSize: 17, color: value === null ? C.muted : ratingColor(value) }}>{value === null ? '–' : value.toFixed(1)}</T><Muted style={{ fontSize: 8 }}>{word}</Muted>
  </View>
);

function Man({ p, sub, selected, onPress, children }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected }} accessibilityLabel={p.name} onPress={onPress} style={[s.man, selected && s.manOn]}>
      <Face id={p.id} size={34} /><T style={{ width: 26, fontSize: 12, fontWeight: '800' }}>{p.position}</T>
      <View style={{ flex: 1, gap: 1 }}><T style={{ fontWeight: '600' }} numberOfLines={1}>{p.name}</T>{sub}</View>
      {children}
    </Pressable>
  );
}
const Energy = ({ value }) => (value === null || value === undefined ? null : (
  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
    <View style={{ width: 52, height: 5, borderRadius: 3, backgroundColor: C.border, overflow: 'hidden' }}><View style={{ width: `${Math.round(value)}%`, height: 5, backgroundColor: energyColor(value) }} /></View>
    <T style={{ fontSize: 11, fontWeight: '700', color: energyColor(value) }}>{Math.round(value)}%</T>
  </View>
));

// Who comes off (worst rating first) and who comes on (best first), with advice on top
export function SubsSheet({ state, send, firstOut, onClose }) {
  const squad = useLoad('/squad');
  const [outId, setOutId] = useState(firstOut);
  const [inId, setInId] = useState(null);
  const sheet = teamSheet(state, state.side), known = new Map((squad.data?.players ?? []).map((p) => [p.id, p]));
  const today = new Map((state.dataHub?.players ?? []).map((p) => [p.playerId, p])), place = new Map((state.shape?.places ?? []).map((p) => [p.id, p.position]));
  const playing = sheet.pitch.map((p) => ({ ...known.get(p.id), ...p, place: place.get(p.id) ?? p.position, rating: today.get(p.id)?.rating ?? null, energy: today.get(p.id)?.energy ?? known.get(p.id)?.energy }));
  const bench = sheet.bench.map((p) => ({ ...known.get(p.id), ...p }));
  const out = playing.find((p) => p.id === outId), on = bench.find((p) => p.id === inId), left = MAX_SUBS - sheet.subs;
  const advice = out || !squad.data ? [] : recommendSubs(playing, bench).slice(0, 2);
  const ranked = out ? rankReplacements(bench, out.place) : [];
  return (
    <Sheet title={`Substitutions · ${sheet.subs}/${MAX_SUBS} used`} state={state} onClose={onClose} footer={(
      <Row>
        <View style={{ flex: 1 }}><Button label={out ? 'BACK' : 'CLOSE'} kind="quiet" onPress={() => { if (!out) return onClose(); setOutId(null); return setInId(null); }} /></View>
        <View style={{ flex: 1 }}><Button label="CONFIRM" disabled={!out || !on || !left} onPress={() => { send({ type: 'SUB', out: outId, in: inId }); onClose(); }} /></View>
      </Row>
    )}>
      {advice.length ? <Muted style={{ fontWeight: '800', color: C.lime }}>★ RECOMMENDED · TAP TO CHOOSE</Muted> : null}
      {advice.map(({ out: a, in: b, why }) => (
        <Pressable key={a.id} accessibilityRole="button" onPress={() => { setOutId(a.id); setInId(b.id); }} style={[s.advice]}>
          <Row><T style={{ color: C.redSoft, fontWeight: '800' }}>▼</T><T style={{ flex: 1, fontWeight: '600' }} numberOfLines={1}>{a.name}</T><Muted>{why}</Muted><Score value={a.rating} word="MATCH" /></Row>
          <Row><T style={{ color: C.lime, fontWeight: '800' }}>▲</T><T style={{ flex: 1, fontWeight: '600' }} numberOfLines={1}>{b.name}</T><Muted>{b.position} · ⚡ {Math.round(b.energy)}%</Muted><Score value={b.form ?? null} word="FORM" /><T style={s.ovr}>{b.ovr}</T></Row>
        </Pressable>
      ))}
      {out ? (
        <>
          <Man p={out} selected onPress={() => { setOutId(null); setInId(null); }} sub={<T style={{ fontSize: 11, color: C.redSoft, fontWeight: '700' }}>▼ COMES OFF · TAP TO CHANGE</T>}><Score value={out.rating} word="MATCH" /><T style={s.ovr}>{out.ovr ?? ''}</T></Man>
          <Muted style={{ fontWeight: '800' }}>WHO COMES ON AS {out.place}? · BEST FIRST</Muted>
          {ranked.map(({ player: p, tag, rating }, i) => (
            <Man key={p.id} p={p} selected={p.id === inId} onPress={() => setInId(p.id)}
              sub={<Row style={{ gap: 6 }}><T style={{ fontSize: 10, fontWeight: '800', color: FIT_COLOR[tag] }}>{i === 0 ? '★ ' : ''}{tag}</T><Energy value={p.energy} /></Row>}>
              <Score value={p.form ?? null} word="FORM" /><View style={{ alignItems: 'center', width: 34 }}><T style={{ fontWeight: '900', fontSize: 17, color: FIT_COLOR[tag] }}>{p.ovr === undefined ? '' : rating}</T><Muted style={{ fontSize: 8 }}>HERE</Muted></View>
            </Man>
          ))}
          {!ranked.length ? <Muted>Nobody on the bench can replace him.</Muted> : <Muted>FORM is his average rating in his last five matches. HERE is his level in this position.</Muted>}
        </>
      ) : (
        <>
          <Muted style={{ fontWeight: '800' }}>WHO COMES OFF? · LOWEST RATING FIRST</Muted>
          {[...playing].sort((a, b) => (a.rating ?? 6.5) - (b.rating ?? 6.5)).map((p) => (
            <Man key={p.id} p={{ ...p, position: p.place }} onPress={() => setOutId(p.id)} sub={<Energy value={p.energy} />}><Score value={p.rating} word="MATCH" /><T style={s.ovr}>{p.ovr ?? ''}</T></Man>
          ))}
        </>
      )}
    </Sheet>
  );
}

const APPROACH = [['DEFENSIVE', 'Defensive', 'Protect your goal and wait'], ['BALANCED', 'Balanced', 'Equal in attack and defence'], ['ATTACKING', 'Attacking', 'More men forward'], ['OVERLOAD', 'All in', 'Everyone attacks, very open behind']];
const RISK = [['VERY_DEFENSIVE', 'Very careful'], ['DEFENSIVE', 'Careful'], ['BALANCED', 'Normal'], ['ATTACKING', 'Brave'], ['VERY_ATTACKING', 'Very brave']];
const BURSTS = [['PRESS_AGGRESSIVELY', 'Press everywhere', 'Win the ball high up. Costs energy'], ['ALL_OUT', 'All-out attack', 'Stronger attack, weaker defence'], ['SHUT_UP_SHOP', 'Protect the lead', 'Drop back and slow the game'],
  ['BREATHER', 'Slow it down', 'Players get energy back'], ['SWAP_WINGS', 'Swap the wingers', 'They change sides'], ['GO_NARROWER', 'Play narrow', 'Crowd the middle'], ['PLAY_OUT_FROM_BACK', 'Build from the back', 'Short passes from your keeper']];
const CROSS = [['BOX_NEAR_POST', 'Near post'], ['BOX_CENTRAL', 'Middle'], ['BOX_FAR_POST', 'Far post'], ['BOX_LATE_RUNS', 'Late runs']];

function Bursts({ state, send }) {
  const waiting = waitingPlan(state, 'TWEAK'), last = state.minute >= 80 && (state.side === 'home' ? state.score.home < state.score.away : state.score.away < state.score.home);
  const list = last ? [['GK_UP', 'Keeper goes up', 'One last chance. Your goal is open'], ...BURSTS] : BURSTS;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
      {list.map(([value, name, help]) => {
        const left = cooldownLeft(state, value);
        return (
          <Pressable key={value} accessibilityRole="button" accessibilityState={{ disabled: left > 0 }} disabled={left > 0} onPress={() => send({ type: 'TWEAK', value })} style={[s.burst, left > 0 && { opacity: 0.5 }, waiting === value && s.next]}>
            <T style={{ fontWeight: '700', fontSize: 13 }}>{name}{left > 0 ? ` · ${left}s` : ''}</T><Muted style={{ fontSize: 11 }}>{help}</Muted><Muted style={{ fontSize: 10, color: C.violetSoft }}>{config.match.tuning.tweaks[value].seconds} seconds</Muted>
          </Pressable>
        );
      })}
    </View>
  );
}

// The same settings as on the tactics page, for this match only
export function TacticsSheet({ state, send, first = 'PLAN', onPlayer, onClose }) {
  const [tab, setTab] = useState(first);
  const waiting = ['STRATEGY', 'MENTALITY', 'TWEAK', 'FORMATION'].some((kind) => waitingPlan(state, kind)), team = state.shape?.instructions;
  const strategy = waitingPlan(state, 'STRATEGY') ?? currentStrategy(state), order = (key, value) => send({ type: 'TEAM', key, value });
  return (
    <Sheet title="Tactics" state={state} onClose={onClose}>
      <Tabs small value={tab} onChange={setTab} items={[['PLAN', 'PLAN'], ['TEAM', 'TEAM'], ['ATTACK', 'ATTACK'], ['DEFEND', 'DEFEND'], ['MOMENT', 'MOMENT']]} />
      {waiting ? <T style={{ color: YELLOW, fontSize: 12, fontWeight: '700' }}>Your change starts when the ball is next out of play.</T> : null}
      {tab === 'PLAN' ? (
        <>
          <Segments label="How do we play?" perRow={2} value={strategy} onChange={(value) => send({ type: 'STRATEGY', value })} options={APPROACH} />
          <Muted>{APPROACH.find(([id]) => id === strategy)[2]}.</Muted>
          <Segments label="How much risk?" perRow={3} value={waitingPlan(state, 'MENTALITY') ?? currentMentality(state)} onChange={(value) => send({ type: 'MENTALITY', value })} options={RISK} />
          <Muted>Braver means faster passing, more runs forward and pressing higher up.</Muted>
        </>
      ) : tab === 'TEAM' && state.shape ? <BoardBody state={state} send={send} onPlayer={onPlayer} />
        : tab === 'ATTACK' && team ? (
          <><AttackFields value={team.inPossession} onChange={order} /><Segments label="Aim crosses at (30 seconds)" perRow={2} value={waitingPlan(state, 'TWEAK')} onChange={(value) => send({ type: 'TWEAK', value })} options={CROSS} /></>
        ) : tab === 'DEFEND' && team ? <DefenceFields value={team.outOfPossession} onChange={order} />
          : <><Muted>A short change for one moment of the match. Your plan stays the same.</Muted><Bursts state={state} send={send} /></>}
    </Sheet>
  );
}

const WATCH = [['TIGHT_MARKING', 'Mark him tightly', 'A defender stays within a metre of him, and leaves some space behind'], ['ALWAYS_PRESS', 'Close him down', 'The nearest man runs at him as soon as he has the ball'], ['TACKLE_HARDER', 'Tackle him hard', 'Wins the ball more often, but brings more fouls and cards']];
// Special attention for one of theirs. Three men at the most.
export function FoeSheet({ state, playerId, send, onClose }) {
  const marks = state.shape?.marks ?? {}, on = marks[playerId] ?? [], side = state.side === 'home' ? 'away' : 'home';
  const p = state.lineups[side].find((x) => x.id === playerId), d = state.dataHub?.players.find((x) => x.playerId === playerId), used = Object.keys(marks).length, full = !on.length && used >= 3;
  if (!p) return null;
  return (
    <Sheet title={p.name} state={state} onClose={onClose}>
      <Muted>{p.position} · number {p.number}{typeof d?.rating === 'number' ? ` · rating ${d.rating.toFixed(1)}` : ''} · you are watching {used} of 3</Muted>
      {full ? <T style={{ color: YELLOW, fontWeight: '700' }}>You already watch three of them. Let one go first.</T> : null}
      {WATCH.map(([value, name, help]) => (
        <Pressable key={value} accessibilityRole="switch" accessibilityState={{ checked: on.includes(value), disabled: full }} disabled={full} onPress={() => send({ type: 'MARK', player: playerId, value })} style={[s.watch, on.includes(value) && s.manOn, full && { opacity: 0.5 }]}>
          <T style={{ fontWeight: '700', color: on.includes(value) ? C.lime : C.white }}>{on.includes(value) ? '✓ ' : ''}{name}</T><Muted style={{ fontSize: 11 }}>{help}</Muted>
        </Pressable>
      ))}
    </Sheet>
  );
}

const SHOUTS = [
  ['ENCOURAGE', 'Encourage', 'Best when players are nervous'], ['DEMAND_MORE', 'Demand more', 'For tough players, when not winning'],
  ['PRAISE', 'Praise', 'For players having a good match'], ['CALM_DOWN', 'Calm down', 'Fewer fouls, steadies nerves'],
];
// Words for the whole team. How they land depends on each player and the match so far.
export function TalkSheet({ state, send, onClose }) {
  const left = shoutLeft(state);
  const focus = (state.dataHub?.players ?? []).filter((p) => p.side === state.side && typeof p.focus === 'number').map((p) => p.focus);
  const count = (test) => focus.filter(test).length;
  return (
    <Sheet title="Talk to the team" state={state} onClose={onClose}>
      {focus.length ? <Muted>{count((f) => f >= 15)} players are sharp · {count((f) => f <= -15)} are nervous</Muted> : null}
      {left ? <T style={{ color: YELLOW, fontWeight: '700' }}>They will listen again in {left} seconds.</T> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {SHOUTS.map(([value, name, help]) => (
          <Pressable key={value} accessibilityRole="button" accessibilityState={{ disabled: left > 0 }} disabled={left > 0} onPress={() => { send({ type: 'SHOUT', value }); onClose(); }} style={[s.burst, left > 0 && { opacity: 0.5 }]}>
            <T style={{ fontWeight: '700' }}>{name}</T><Muted style={{ fontSize: 11 }}>{help}</Muted>
          </Pressable>
        ))}
      </View>
    </Sheet>
  );
}

export function StatsSheet({ state, onClose, children }) {
  const [tab, setTab] = useState('STATS');
  const hub = state.dataHub;
  return (
    <Sheet title="Match stats" state={state} onClose={onClose}>
      <Tabs small value={tab} onChange={setTab} items={[['STATS', 'STATS'], ['RATINGS', 'RATINGS'], ['MAPS', 'MAPS']]} />
      {!hub ? <Muted>The numbers appear after kick-off.</Muted> : tab === 'STATS' ? <><Stats hub={hub} /><Momentum hub={hub} /></> : tab === 'RATINGS' ? <Ratings hub={hub} lineups={state.lineups} clubs={state.clubs} yourSide={state.side} /> : children}
    </Sheet>
  );
}

const s = StyleSheet.create({
  sheet: { maxHeight: '58%', backgroundColor: C.charcoal, borderTopLeftRadius: 18, borderTopRightRadius: 18, borderWidth: 1, borderColor: C.violet, padding: 12, gap: 8 },
  close: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  man: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, paddingHorizontal: 6, borderRadius: 10, borderWidth: 1, borderColor: C.border, backgroundColor: C.black },
  manOn: { borderColor: C.lime, backgroundColor: '#1E2A0B' },
  advice: { borderRadius: 12, borderWidth: 1, borderColor: C.lime, backgroundColor: C.black, padding: 8, gap: 2 },
  ovr: { width: 28, textAlign: 'right', fontWeight: '900', fontSize: 17 },
  burst: { flexGrow: 1, flexBasis: '46%', minHeight: 54, borderRadius: 10, borderWidth: 1, borderColor: C.violet, backgroundColor: C.black, paddingHorizontal: 10, paddingVertical: 7, justifyContent: 'center', gap: 2 },
  watch: { minHeight: 54, borderRadius: 10, borderWidth: 1, borderColor: C.violet, backgroundColor: C.black, paddingHorizontal: 10, paddingVertical: 7, justifyContent: 'center', gap: 2 },
  next: { borderColor: YELLOW, borderStyle: 'dashed' },
});
