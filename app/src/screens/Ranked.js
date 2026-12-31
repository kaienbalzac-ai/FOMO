import { useEffect, useRef, useState } from 'react';
import { Animated, Platform, View } from 'react-native';
import { useApp, useLoad, useNow } from '../context';
import { MEDAL } from '../cups';
import { errorText, num } from '../format';
import { TIER, progress, searchText, seasonLeft, signed, stripes } from '../ranked';
import { C } from '../theme';
import { Button, Card, Muted, Row, T, Tabs, Waiting } from '../ui';

const native = Platform.OS !== 'web';
const at = (left, top, width, height, backgroundColor, extra) => ({ position: 'absolute', left, top, width, height, backgroundColor, ...extra });

// The badge of a tier: a shield in its colour, with one, two or three stripes for the step
export function TierBadge({ id, tier = null, size = 72 }) {
  const look = TIER[id], k = size / 72, bars = tier ? stripes(tier) : 0;
  return (
    <View accessibilityLabel={tier?.label} style={{ width: size, height: size }}>
      <View style={{ width: 72, height: 72, transform: [{ translateX: (size - 72) / 2 }, { translateY: (size - 72) / 2 }, { scale: k }] }}>
        <View style={at(13, 32, 46, 34, look.color, { borderBottomLeftRadius: 40, borderBottomRightRadius: 40 })} />
        <View style={at(6, 4, 60, 42, look.color, { borderTopLeftRadius: 12, borderTopRightRadius: 12, borderBottomLeftRadius: 24, borderBottomRightRadius: 24 })} />
        <View style={at(18, 34, 36, 27, look.dark, { borderBottomLeftRadius: 32, borderBottomRightRadius: 32 })} />
        <View style={at(11, 9, 50, 35, look.dark, { borderTopLeftRadius: 8, borderTopRightRadius: 8, borderBottomLeftRadius: 19, borderBottomRightRadius: 19 })} />
        <T style={{ position: 'absolute', left: 0, right: 0, top: 9, textAlign: 'center', fontSize: 24, lineHeight: 30, fontWeight: '900', color: look.color }}>{look.mark}</T>
        <View style={{ position: 'absolute', left: 0, right: 0, top: 43, flexDirection: 'row', justifyContent: 'center', gap: 3 }}>{Array.from({ length: bars }, (_, i) => <View key={i} style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: look.color }} />)}</View>
      </View>
    </View>
  );
}

export const RpBar = ({ rp, tier }) => (
  <View style={{ height: 10, borderRadius: 5, backgroundColor: '#27272A', overflow: 'hidden' }}><View style={{ height: 10, borderRadius: 5, width: `${progress(rp, tier)}%`, backgroundColor: TIER[tier.id].color }} /></View>
);

// Rings that run outwards from your badge while you wait
function Radar({ children }) {
  const run = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(run, { toValue: 1, duration: 2100, useNativeDriver: native }));
    loop.start();
    return () => loop.stop();
  }, [run]);
  return (
    <View style={{ height: 170, alignItems: 'center', justifyContent: 'center' }}>
      {[0, 1, 2].map((i) => {
        const part = (values) => run.interpolate({ inputRange: [0, (3 - i) / 3 - 0.001, (3 - i) / 3, 1], outputRange: values(i / 3) });
        return <Animated.View key={i} style={{ position: 'absolute', width: 160, height: 160, borderRadius: 80, borderWidth: 2, borderColor: C.violet, opacity: part((f) => [0.9 * (1 - f), 0, 0.9, 0.9 * (1 - f)]), transform: [{ scale: part((f) => [0.4 + 0.65 * f, 1.05, 0.4, 0.4 + 0.65 * f]) }] }} />;
      })}
      {children}
    </View>
  );
}

function Table({ d }) {
  if (!d.table.length) return <Card><Muted>Nobody has played this season yet. Be the first!</Muted></Card>;
  return (
    <Card style={{ gap: 0, paddingVertical: 4 }}>
      {d.table.map((t) => (
        <View key={t.clubId} style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8, borderBottomWidth: 1, borderBottomColor: C.border }}>
          <T style={{ width: 28, textAlign: 'center', fontWeight: '800', color: t.you ? C.lime : C.white }}>{MEDAL[t.place] ?? t.place}</T>
          <TierBadge id={t.tierId} size={28} />
          <View style={{ flex: 1 }}><T numberOfLines={1} style={{ fontWeight: '700', color: t.you ? C.lime : C.white }}>{t.club}</T><Muted style={{ fontSize: 11 }}>{t.won} won · {t.drawn} drawn · {t.lost} lost</Muted></View>
          <T style={{ fontWeight: '900' }}>{num(t.rp)}</T>
        </View>
      ))}
      {d.place > 10 ? <Muted style={{ padding: 8 }}>You are number {d.place} of {d.managers}.</Muted> : null}
    </Card>
  );
}

function Recent({ d }) {
  const { go } = useApp();
  if (!d.recent.length) return <Card><Muted>Your ranked matches will be here.</Muted></Card>;
  return d.recent.map((r) => (
    <Card key={r.fixtureId} style={{ padding: 10, gap: 6 }}>
      <Row>
        <View style={{ flex: 1 }}><T numberOfLines={1} style={{ fontWeight: '700' }}>{r.opponent}</T><Muted style={{ fontSize: 11 }}>{r.bot ? 'Bot' : 'Manager'}{r.cr ? ` · +${num(r.cr)} CR` : ''}</Muted></View>
        <T style={{ fontWeight: '900', fontSize: 16 }}>{r.goalsFor} - {r.goalsAgainst}</T>
        <T style={{ width: 62, textAlign: 'right', fontWeight: '900', color: r.delta > 0 ? C.lime : r.delta < 0 ? C.redSoft : C.muted }}>{signed(r.delta ?? 0)} RP</T>
      </Row>
      <Button label="WATCH AGAIN" kind="quiet" onPress={() => go('replay', { fixtureId: r.fixtureId, back: 'matches', tab: 'ranked' })} />
    </Card>
  ));
}

function Prizes({ d }) {
  return (
    <Card style={{ gap: 8 }}>
      <Muted>Paid when the season ends, for the tier you are in then. Play at least {d.rules.minMatches} matches. After that everyone drops a little and climbs again.</Muted>
      {[...d.prizes].reverse().map((p) => (
        <Row key={p.id} style={d.tier.id === p.id && { backgroundColor: '#1C1C24', borderRadius: 8 }}>
          <TierBadge id={p.id} size={36} />
          <View style={{ flex: 1 }}><T style={{ fontWeight: '700' }}>{p.name}</T><Muted style={{ fontSize: 11 }}>From {num(p.from)} RP</Muted></View>
          <View style={{ alignItems: 'flex-end' }}><T style={{ fontWeight: '800' }}>{num(p.cr)} CR</T><T style={{ color: '#67E8F9', fontSize: 12, fontWeight: '700' }}>💎 {p.diamonds}</T></View>
        </Row>
      ))}
      <T style={{ fontWeight: '800', marginTop: 4 }}>Extra for the best three</T>
      {d.champions.map((p) => <Row key={p.place}><T style={{ width: 36, fontSize: 20, textAlign: 'center' }}>{MEDAL[p.place]}</T><T style={{ flex: 1 }}>{num(p.cr)} CR</T><T style={{ color: '#67E8F9', fontWeight: '700' }}>💎 {p.diamonds}</T></Row>)}
      {d.past.length ? <><T style={{ fontWeight: '800', marginTop: 4 }}>Your seasons</T>{d.past.map((p) => <Row key={p.season}><TierBadge id={p.tierId} size={32} /><T style={{ flex: 1, fontWeight: '700' }}>Season {p.season} · {p.tier}</T><Muted>{MEDAL[p.place] ?? `#${p.place}`}</Muted></Row>)}</> : null}
    </Card>
  );
}

function Rules({ d }) {
  return (
    <Card style={{ gap: 6 }}>
      {[
        'A win gives 15 to 40 RP. Beating a stronger manager gives more.',
        'A defeat costs 10 to 25 RP. You never go below zero.',
        `Fair play: a player above ${d.rules.abilityCap} plays at ${d.rules.abilityCap} here. Everyone is fully fit, and injuries and bans do not count.`,
        'Your league team loses no energy and nobody gets hurt.',
        `A bot comes only when nobody else is there. It gives ${d.rules.botWin} RP at most, and nothing above ${num(d.rules.botCap)} RP.`,
        'You can meet the same manager three times a day.',
        `Your first five matches of a day also pay CR at once, ${num(d.rules.winCr)} for a win.`,
      ].map((text) => <Row key={text} style={{ alignItems: 'flex-start' }}><T style={{ color: C.lime }}>•</T><T style={{ flex: 1, fontSize: 13 }}>{text}</T></Row>)}
    </Card>
  );
}

export default function Ranked() {
  const { api, go, notify } = useApp();
  const now = useNow();
  const [fast, setFast] = useState(false), [busy, setBusy] = useState(false), [view, setView] = useState('table');
  const state = useLoad('/ranked', fast ? 2000 : 20000);
  const d = state.data, searching = !!d?.searching, found = d?.fixtureId ?? null, wanted = useRef(false);
  useEffect(() => { setFast(searching); if (searching) wanted.current = true; }, [searching]);
  // Found: straight to the match
  useEffect(() => { if (found && wanted.current) { wanted.current = false; go('live', { fixtureId: found, back: 'matches', tab: 'ranked' }); } }, [found, go]);
  if (!d) return <Waiting {...state} />;
  const act = async (what) => {
    setBusy(true);
    if (what === 'search') wanted.current = true; else wanted.current = false;
    try { await api(`/ranked/${what}`, { method: 'POST' }); } catch (e) { wanted.current = false; notify(errorText(e.code)); }
    await state.reload(); setBusy(false);
  };
  const look = TIER[d.tier.id];
  return (
    <>
      <Card style={{ borderColor: look.color, gap: 10 }}>
        <Row style={{ justifyContent: 'space-between' }}><T style={{ fontWeight: '900', letterSpacing: 1 }}>SEASON {d.season.number}</T><Muted>{seasonLeft(d.season.endsUtc, now)}</Muted></Row>
        {searching ? (
          <><Radar><TierBadge id={d.tier.id} tier={d.tier} size={84} /></Radar><T style={{ textAlign: 'center', fontSize: 26, fontWeight: '900' }}>{Math.floor(d.searching.seconds / 60)}:{String(d.searching.seconds % 60).padStart(2, '0')}</T><Muted style={{ textAlign: 'center' }}>{searchText(d.searching)}</Muted></>
        ) : (
          <Row style={{ gap: 14 }}>
            <TierBadge id={d.tier.id} tier={d.tier} size={92} />
            <View style={{ flex: 1, gap: 4 }}>
              <T style={{ fontSize: 20, fontWeight: '900', color: look.color }}>{d.tier.label}</T>
              <Row style={{ alignItems: 'baseline', gap: 5 }}><T style={{ fontSize: 24, fontWeight: '900' }}>{num(d.rp)}</T><Muted>RP</Muted></Row>
              <RpBar rp={d.rp} tier={d.tier} />
              <Muted style={{ fontSize: 11 }}>{d.next ? `${num(d.tier.to - d.rp)} RP to ${d.next}` : d.place ? `Number ${d.place} of all managers` : 'The very top'}</Muted>
            </View>
          </Row>
        )}
        {searching ? null : <Row>{[['WON', d.won], ['DRAWN', d.drawn], ['LOST', d.lost], ['IN A ROW', d.streak], ['PLACE', d.place ? `#${d.place}` : '–']].map(([name, value]) => <View key={name} style={{ flex: 1, alignItems: 'center' }}><T style={{ fontWeight: '900', fontSize: 16 }}>{value}</T><Muted style={{ fontSize: 9 }}>{name}</Muted></View>)}</Row>}
        {found ? <Button label="GO TO YOUR MATCH" onPress={() => go('live', { fixtureId: found, back: 'matches', tab: 'ranked' })} />
          : searching ? <Button label="STOP SEARCHING" kind="quiet" disabled={busy} onPress={() => act('cancel')} />
            : <Button label={busy ? 'ONE MOMENT…' : 'FIND A MATCH'} disabled={busy} onPress={() => act('search')} />}
      </Card>
      <Tabs small value={view} onChange={setView} items={[['table', 'TOP 10'], ['recent', 'MATCHES'], ['prizes', 'PRIZES'], ['rules', 'RULES']]} />
      {view === 'table' ? <Table d={d} /> : view === 'recent' ? <Recent d={d} /> : view === 'prizes' ? <Prizes d={d} /> : <Rules d={d} />}
    </>
  );
}

// After the whistle: what the match did to your points, and the way to the next one
export function RankedResult({ fixtureId }) {
  const { go } = useApp();
  const state = useLoad('/ranked', 3000), r = state.data?.recent.find((x) => x.fixtureId === String(fixtureId));
  if (!r) return <Card><Muted>Counting your points…</Muted></Card>;
  const d = state.data, after = r.before + r.delta;
  return (
    <Card style={{ borderColor: TIER[d.tier.id].color, gap: 8 }}>
      <Row style={{ gap: 12 }}>
        <TierBadge id={d.tier.id} tier={d.tier} size={64} />
        <View style={{ flex: 1, gap: 4 }}>
          <Row><T style={{ flex: 1, fontWeight: '900', color: TIER[d.tier.id].color }}>{d.tier.label}</T><T style={{ fontSize: 20, fontWeight: '900', color: r.delta > 0 ? C.lime : r.delta < 0 ? C.redSoft : C.muted }}>{signed(r.delta)} RP</T></Row>
          <T style={{ fontWeight: '700' }}>{num(r.before)} → {num(after)} RP</T>
          <RpBar rp={after} tier={d.tier} />
          <Muted style={{ fontSize: 11 }}>{d.next ? `${num(d.tier.to - d.rp)} RP to ${d.next}` : 'The very top'}{r.cr ? ` · +${num(r.cr)} CR` : ''}</Muted>
        </View>
      </Row>
      <Button label="NEXT RANKED MATCH" onPress={() => go('matches', { tab: 'ranked' })} />
    </Card>
  );
}
