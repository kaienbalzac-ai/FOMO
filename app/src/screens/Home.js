import { useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useApp, useLoad, useNow } from '../context';
import { countdown, errorText, num, rewardText, when } from '../format';
import { C } from '../theme';
import { Button, Card, Link, Muted, Row, Screen, T, Title, Waiting } from '../ui';

const STREAK_NOTE = {
  DUE: 'Claim today to keep your streak.',
  FREEZE_WILL_COVER: 'You missed a day. A freeze covers it if you claim now.',
  BROKEN: 'Your streak ended. Claim to start a new one.',
};
const CUP = { IN: 'Still in', OUT: 'Out', WINNER: 'Winners', NOT_ENTERED: 'Not entered' };
const Chip = ({ children }) => (
  <View style={{ borderColor: C.violet, borderWidth: 1, borderRadius: 999, paddingVertical: 6, paddingHorizontal: 10 }}>
    <T style={{ fontSize: 12, fontWeight: '600' }}>{children}</T>
  </View>
);

function DailyClaim({ me, onClaimed }) {
  const { api, notify } = useApp();
  const now = useNow();
  const [choice, setChoice] = useState('cr');
  const [busy, setBusy] = useState(false);
  const key = useRef(null); // reused on retry, so a claim is never paid twice
  const d = me.daily;
  const reset = countdown(new Date(d.nextResetUtc) - now);

  const claim = async () => {
    setBusy(true);
    key.current ??= `claim-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    try {
      const r = await api('/daily/claim', { body: { choice }, headers: { 'x-idempotency-key': key.current } });
      notify(`Claimed: +${r.xpGained} XP${r.cr ? `, +${num(r.cr)} CR` : ''}${r.fans ? `, +${num(r.fans)} fans` : ''}`);
      key.current = null;
    } catch (e) {
      if (e.code !== 'NETWORK') key.current = null;
      notify(errorText(e.code));
    }
    await onClaimed();
    setBusy(false);
  };

  return (
    <Card style={{ borderColor: C.violet }}>
      <Row style={{ justifyContent: 'space-between' }}>
        <T style={{ fontWeight: '600' }}>DAILY CLAIM{d.seasonDay ? ` · DAY ${d.seasonDay} OF 28` : ''}</T>
        <Muted>+{d.baseXp} XP{d.discordXp ? ` · +${d.discordXp} Discord` : ''}</Muted>
      </Row>
      {d.claimedToday ? <Muted>Next claim in {reset}.</Muted> : (
        <>
          {STREAK_NOTE[d.streakStatus] ? <Muted>{STREAK_NOTE[d.streakStatus]}</Muted> : null}
          {d.fixedReward ? <T>Today: {rewardText(d.fixedReward)}</T> : null}
          {d.choices ? (
            <Row>
              {Object.entries(d.choices).map(([id, value]) => (
                <Pressable key={id} accessibilityRole="radio" accessibilityState={{ checked: choice === id }} onPress={() => setChoice(id)}
                  style={{ flex: 1, minHeight: 48, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: C.black, borderWidth: 2, borderColor: choice === id ? C.lime : C.border }}>
                  <T style={{ fontWeight: '600', fontSize: 13 }}>{rewardText({ [id]: value })}</T>
                </Pressable>
              ))}
            </Row>
          ) : null}
        </>
      )}
      <Button label={d.claimedToday ? 'CLAIMED' : busy ? 'CLAIMING…' : 'CLAIM'} onPress={claim} disabled={d.claimedToday || busy} />
      {d.nextMilestone ? <Muted>Next: day {d.nextMilestone.day} reward, {rewardText(d.nextMilestone.reward)}</Muted> : null}
    </Card>
  );
}

function NextMatch({ fixture }) {
  const { go } = useApp();
  const now = useNow();
  if (!fixture) return <Card><Muted>No match scheduled. A new club starts with the next season.</Muted></Card>;
  const live = fixture.status === 'LIVE';
  const left = new Date(fixture.kickoff_utc) - now;
  return (
    <Card style={live && { borderColor: C.red }}>
      <Muted style={{ fontWeight: '600' }}>{live ? 'LIVE NOW' : 'NEXT MATCH'} · {fixture.competition.replace('_', ' ')} · {fixture.side.toUpperCase()}</Muted>
      <T style={{ fontSize: 17, fontWeight: '600' }}>{fixture.home} v {fixture.away}</T>
      {live ? <Button label="WATCH LIVE" onPress={() => go('live', { fixtureId: String(fixture.id) })} /> : (
        <Row style={{ justifyContent: 'space-between' }}>
          <T style={{ fontSize: 34, fontWeight: '700' }}>{left > 0 ? countdown(left) : 'Kicking off'}</T>
          <Muted>{when(fixture.kickoff_utc, now)}</Muted>
        </Row>
      )}
    </Card>
  );
}

export default function Home() {
  const { go, signIn, api } = useApp();
  const me = useLoad('/me', 60000);
  const fixtures = useLoad('/fixtures', 10000); // so WATCH LIVE appears soon after kickoff
  const comps = useLoad('/competitions', 60000);
  if (!me.data) return <Screen><Waiting {...me} /></Screen>;
  const u = me.data;
  const c = comps.data;
  const freezes = `${u.freezes_earned} earned, ${u.freezes_bought} bought`;
  const links = [
    ['league', 'League table', c?.league ? `${c.league.divisionName}, rank ${c.league.rank}` : 'Not started'],
    ['cup', 'LoC Cup', c ? `${CUP[c.cup.status]}${c.cup.round ? ` (${c.cup.round})` : ''}` : ''],
    ['ulc', 'ULC', c ? (c.ulc.qualified ? 'Qualified' : 'Not qualified') : ''],
  ];
  return (
    <Screen>
      <Title>{u.clubName}</Title>
      <Row style={{ flexWrap: 'wrap' }}>
        <Chip>LVL {u.level}</Chip><Chip>{u.current_division.replace('DIV_', '')}</Chip><Chip>STREAK {u.streak_count}</Chip><Chip>{num(u.cr)} CR</Chip>
      </Row>
      <Muted>{u.xpForNextLevel ? `${u.current_xp} / ${u.xpForNextLevel} XP to level ${u.level + 1}` : 'Max level'} · Freezes: {freezes} · {num(u.fans)} fans</Muted>
      <DailyClaim me={u} onClaimed={me.reload} />
      {fixtures.data ? <NextMatch fixture={fixtures.data.fixtures[0]} /> : <Waiting {...fixtures} />}
      <Card style={{ gap: 0, paddingVertical: 6 }}>
        {links.map(([tab, label, status]) => (
          <Pressable key={tab} accessibilityRole="link" onPress={() => go('competitions', { tab })}
            style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <T>{label}</T><T style={{ color: tab === 'league' ? C.lime : C.muted }}>{status} ›</T>
          </Pressable>
        ))}
      </Card>
      <Link label="Log out" onPress={async () => { try { await api('/auth/logout', { method: 'POST' }); } catch { /* token dropped anyway */ } signIn(null); }} />
    </Screen>
  );
}
