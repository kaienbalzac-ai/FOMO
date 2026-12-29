import { Image, Pressable, StyleSheet, View } from 'react-native';
import { useApp, useLoad } from '../context';
import { cupName } from '../cups';
import { num, when } from '../format';
import { C } from '../theme';
import { Card, Muted, Row, Screen, T } from '../ui';
import { Meter } from './MatchPrep';
import Shortcuts from './Shortcuts';

const MENU = [
  { id: 'inbox', title: 'Inbox', icon: '✉' },
  { id: 'competitions', title: 'Competitions', icon: '◆' },
  { id: 'cups', title: 'Daily Cup', icon: '♕' },
  { id: 'assistant', title: 'Assistant', icon: '✎' },
  { id: 'matches', title: 'Matches', icon: '◉' },
  { id: 'talent', title: 'Talents', icon: '◇' },
  { id: 'shop', title: 'Shop', icon: '▣' },
  { id: 'finance', title: 'Finance', icon: '¤' },
  { id: 'sponsorship', title: 'Sponsorship', icon: '★' },
  { id: 'squad', title: 'Players', icon: '♟' },
  { id: 'talks', title: 'Player Talks', icon: '☎' },
  { id: 'recruitment', title: 'Recruitment', icon: '⌕' },
  { id: 'stats', title: 'Club Stats', icon: '▤' },
  { id: 'board', title: 'The Board', icon: '◈' },
  { id: 'reputation', title: 'Reputation', icon: '✦' },
  { id: 'stadium', title: 'Stadium', icon: '⌂' },
  { id: 'room', title: 'Dressing Room', icon: '▥' },
  { id: 'news', title: 'Transfer News', icon: '⇄' },
  { id: 'history', title: 'Trophy Room', icon: '♛' },
  { id: 'awards', title: 'Awards', icon: '✪' },
  { id: 'manual', title: 'Manual', icon: '?' },
];

function MenuCard({ item, onPress, detail, alert }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={s.menuPressable}>
      <Card style={[s.menuCard, alert && { borderColor: C.lime }]}>
        <Row style={s.menuTop}>
          <T style={s.menuIcon}>{item.icon}</T>
          <T style={s.chevron}>›</T>
        </Row>
        <T style={s.menuTitle}>{item.title}</T>
        {detail ? <Muted numberOfLines={1}>{detail}</Muted> : null}
      </Card>
    </Pressable>
  );
}

export default function Home() {
  const { go } = useApp();
  const me = useLoad('/me', 60000);
  const competitions = useLoad('/competitions', 60000);
  const fixtures = useLoad('/fixtures', 60000);
  const clubSettings = useLoad('/settings/club');
  const squad = useLoad('/squad', 60000);
  const tactics = useLoad('/tactics', 60000);
  const inbox = useLoad('/inbox/unread', 30000);
  const unread = inbox.data?.unread ?? 0;
  const prep = useLoad('/preparation', 60000);
  const next = prep.data?.fixture;
  const talks = useLoad('/talks', 60000);
  const cups = useLoad('/cups', 60000);
  const assistant = useLoad('/assistant', 60000);
  const waiting = talks.data?.open ?? [];
  const standing = useLoad('/club/reputation', 60000);
  const players = squad.data?.players ?? [];
  const selected = tactics.data?.inPossession?.starters?.length ?? 0;
  const idle = Math.max(0, players.length - selected);

  return (
    <Screen>
      <Row style={s.clubHeader}>
        <View style={s.clubLogo}>
          {clubSettings.data?.logoData ? <Image source={{ uri: clubSettings.data.logoData }} resizeMode="contain" style={s.clubLogoImage} />
            : <T style={s.clubLogoText}>FC</T>}
        </View>
        <View style={s.clubText}>
          <T style={s.clubName} numberOfLines={1}>{me.data?.clubName ?? (me.data ? 'Club' : 'Loading club…')}</T>
          <Muted>{standing.data ? `${standing.data.rank} club · ✦ ${standing.data.reputation} · ${num(standing.data.fans)} fans` : 'CLUB HUB'}</Muted>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Club settings" onPress={() => go('settings')} style={s.settings}>
          <T style={s.settingsGlyph}>⚙</T>
        </Pressable>
      </Row>

      <Shortcuts />

      {next ? (
        <Pressable accessibilityRole="button" onPress={() => go('prep', { fixtureId: next.id })}>
          <Card style={{ borderColor: C.violet, gap: 7, padding: 12 }}>
            <Row>
              <View style={{ flex: 1, gap: 2 }}>
                <Muted>Next match · {when(next.kickoffUtc)}</Muted>
                <T style={{ fontWeight: '700' }} numberOfLines={2}>{next.home ? 'Home' : 'Away'} v {next.opponent}</T>
              </View>
              <T style={{ color: C.lime, fontWeight: '800', fontSize: 18 }}>{prep.data.readiness.score}%</T>
              <T style={s.chevron}>›</T>
            </Row>
            <Meter value={prep.data.readiness.score} />
            <Muted>{prep.data.report.status === 'READY' ? 'Scout report ready' : prep.data.report.status === 'WORKING' ? 'Your scout is watching them' : 'Tap to scout them and get ready'}</Muted>
          </Card>
        </Pressable>
      ) : null}

      {waiting.length ? (
        <Pressable accessibilityRole="button" onPress={() => go('talks')}>
          <Card style={{ borderColor: '#FACC15', padding: 12 }}><Row><T style={{ fontSize: 22 }}>☎</T><View style={{ flex: 1, gap: 2 }}><T style={{ fontWeight: '700' }}>{waiting.length === 1 ? `${waiting[0].player.name} is waiting for your answer` : `${waiting.length} decisions are waiting for you`}</T><Muted>The first runs out {when(waiting[0].expiresAtUtc)}</Muted></View><T style={s.chevron}>›</T></Row></Card>
        </Pressable>
      ) : null}

      <View style={s.grid}>
        {MENU.map((item) => {
          const detail = item.id === 'talks' && talks.data ? (waiting.length ? `${waiting.length} waiting` : 'Nobody is waiting')
            : item.id === 'cups' && cups.data ? `${cups.data.next.joined ? 'You are in' : 'Join'} · ${cupName(cups.data.next)}`
            : item.id === 'assistant' && assistant.data ? (assistant.data.rules.length ? `${assistant.data.rules.length} ${assistant.data.rules.length === 1 ? 'order' : 'orders'} · ${assistant.data.matches} matches` : 'Write your orders')
            : item.id === 'inbox' && inbox.data ? (unread ? `${unread} new ${unread === 1 ? 'message' : 'messages'}` : 'All read')
            : item.id === 'reputation' && standing.data ? `${standing.data.reputation} of 100 · ${standing.data.rank}`
            : item.id === 'finance' && me.data
            ? `${num(me.data.cr)} CR available`
            : item.id === 'squad' && squad.data && tactics.data
              ? `${idle} idle player${idle === 1 ? '' : 's'}`
              : item.id === 'competitions' && competitions.data?.league
                ? `${competitions.data.league.divisionName} · ${competitions.data.league.rank ? `#${competitions.data.league.rank}` : 'Division'}`
                : item.id === 'matches'
                  ? (fixtures.data?.fixtures?.[0]
                    ? `${fixtures.data.fixtures[0].status === 'LIVE' ? 'Live now' : 'Next'} · ${fixtures.data.fixtures[0].home} v ${fixtures.data.fixtures[0].away}`
                    : 'No scheduled match')
              : null;
          return <MenuCard key={item.id} item={item} detail={detail} alert={(item.id === 'inbox' && unread > 0) || (item.id === 'talks' && waiting.length > 0)} onPress={() => go(item.id)} />;
        })}
      </View>
    </Screen>
  );
}

const s = StyleSheet.create({
  clubHeader: { minHeight: 66, gap: 12, marginBottom: 2 },
  clubLogo: { width: 48, height: 48, borderRadius: 10, backgroundColor: C.charcoal, borderColor: C.border, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  clubLogoImage: { width: '100%', height: '100%' },
  clubLogoText: { color: C.lime, fontSize: 13, fontWeight: '800' },
  clubText: { flex: 1, gap: 2 },
  clubName: { fontSize: 19, fontWeight: '700' },
  settings: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 12, borderColor: C.border, borderWidth: 1, backgroundColor: C.charcoal },
  settingsGlyph: { color: C.violetSoft, fontSize: 21 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 8 },
  menuPressable: { width: '49%' },
  menuCard: { minHeight: 78, padding: 10, justifyContent: 'space-between', gap: 4 },
  menuTop: { justifyContent: 'space-between' },
  menuIcon: { color: C.violetSoft, fontSize: 17, fontWeight: '700' },
  menuTitle: { fontSize: 14, fontWeight: '700' },
  chevron: { color: C.muted, fontSize: 20, lineHeight: 22 },
});
