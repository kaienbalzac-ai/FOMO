import { Image, Pressable, StyleSheet, View } from 'react-native';
import { useApp, useLoad } from '../context';
import { MENU } from '../places';
import { num, when } from '../format';
import { C } from '../theme';
import { Card, Muted, Row, Screen, T } from '../ui';
import { Meter } from './MatchPrep';
import Shortcuts from './Shortcuts';

function MenuCard({ item, badge, note, onPress }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${item.title}${badge ? `, ${badge} new` : ''}`} onPress={onPress} style={[s.tile, badge && { borderColor: C.lime }]}>
      <T style={s.menuIcon}>{item.icon}</T>
      <T style={s.menuTitle}>{item.title}</T>
      {note ? <T style={{ fontSize: 10, textAlign: 'center', color: C.muted }}>{note}</T> : null}
      {badge ? <View style={s.badge}><T style={{ fontSize: 11, lineHeight: 14, fontWeight: '900', color: C.black }}>{badge}</T></View> : null}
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
  const inbox = useLoad('/inbox/unread', 30000);
  const unread = inbox.data?.unread ?? 0;
  const prep = useLoad('/preparation', 60000);
  const next = prep.data?.fixture;
  const talks = useLoad('/talks', 60000);
  const waiting = talks.data?.open ?? [];
  const standing = useLoad('/club/reputation', 60000);
  const players = squad.data?.players ?? [];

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
          const badge = item.id === 'inbox' ? unread : item.id === 'recruitment' ? waiting.length : 0;
          const league = competitions.data?.league, live = fixtures.data?.fixtures?.some((f) => f.status === 'LIVE');
          const note = item.id === 'finance' && me.data ? `${num(me.data.cr)} CR`
            : item.id === 'squad' && squad.data ? `${players.length} players`
              : item.id === 'matches' && (live || league) ? (live ? 'Live now' : `${league.divisionName}${league.rank ? ` #${league.rank}` : ''}`) : null;
          return <MenuCard key={item.id} item={item} badge={badge} note={note} onPress={() => go(item.id)} />;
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
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tile: { flexGrow: 1, flexBasis: '30%', minHeight: 82, paddingVertical: 8, paddingHorizontal: 4, gap: 2, alignItems: 'center', justifyContent: 'center', borderRadius: 14, borderWidth: 1, borderColor: C.border, backgroundColor: C.charcoal },
  menuIcon: { color: C.violetSoft, fontSize: 22, lineHeight: 28, fontWeight: '700' },
  menuTitle: { fontSize: 13, fontWeight: '700', textAlign: 'center' },
  badge: { position: 'absolute', right: 6, top: 6, minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 5, alignItems: 'center', justifyContent: 'center', backgroundColor: C.lime },
  chevron: { color: C.muted, fontSize: 20, lineHeight: 22 },
});
