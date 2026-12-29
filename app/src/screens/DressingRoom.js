import { useState } from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import { useLoad } from '../context';
import { roomSeats, shortClub, splitName } from '../story';
import { C } from '../theme';
import { Muted, Row, Screen, T, Waiting } from '../ui';
import Face from './Face';
import PlayerProfile from './PlayerProfile';

const SEAT = 40;

// The room from above: the players on their seats along the walls, the club logo on the floor.
// Each player: { id, name, starter, line }. `line` is the small text under his name.
export function Room({ players, club, logo, children, onPick }) {
  const [width, setWidth] = useState(0);
  const sorted = [...players].sort((a, b) => b.starter - a.starter);
  const { height, seats } = roomSeats(sorted.length, width || 320);
  return (
    <View style={[s.room, { height: height + 12 }]} onLayout={(e) => setWidth(e.nativeEvent.layout.width - 12)} accessibilityLabel={`Dressing room of ${club}`}>
      {width ? (
        <>
          <View style={[s.centre, { top: 84, bottom: 84 }]} pointerEvents="box-none">
            <View style={s.crest}>{logo ? <Image source={{ uri: logo }} resizeMode="contain" style={{ width: 66, height: 66 }} /> : <T style={{ color: C.lime, fontSize: 24, fontWeight: '900' }}>{shortClub(club)}</T>}</View>
            {children}
          </View>
          <View style={s.door} />
          {sorted.map((p, i) => (
            <Pressable key={p.id} accessibilityRole="button" accessibilityLabel={p.name} disabled={!onPick} onPress={() => onPick(p.id)}
              style={[s.seat, { left: seats[i].x - 31 + 6, top: seats[i].y + 4 }]}>
              <View style={[s.chair, p.starter && { backgroundColor: '#2E1A5E', borderColor: C.violet }]}><Face id={p.id} size={SEAT - 6} /></View>
              <T style={{ fontSize: 10, fontWeight: p.starter ? '700' : '400', color: p.starter ? C.white : C.muted }} numberOfLines={1}>{splitName(p.name)[1]}</T>
              {p.line ? <T style={{ fontSize: 9, color: p.warn ? '#FACC15' : C.muted }} numberOfLines={1}>{p.line}</T> : null}
            </Pressable>
          ))}
        </>
      ) : null}
    </View>
  );
}

export default function DressingRoom() {
  const squad = useLoad('/squad');
  const club = useLoad('/settings/club');
  const [open, setOpen] = useState(null);
  if (!squad.data || !club.data) return <Screen><Waiting {...(squad.data ? club : squad)} /></Screen>;
  const players = squad.data.players;
  const mean = (key) => Math.round(players.reduce((t, p) => t + Number(p[key]), 0) / Math.max(1, players.length));
  return (
    <Screen>
      <Room club={club.data.clubName} logo={club.data.logoData} onPick={setOpen}
        players={players.map((p) => ({ id: p.id, name: p.name, starter: p.squadStatus === 'FIRST_ELEVEN', line: `${p.position} ⚡${Math.round(p.energy)}`, warn: p.energy < 60 }))}>
        <T style={{ fontWeight: '800', fontSize: 16, textAlign: 'center' }} numberOfLines={2}>{club.data.clubName}</T>
        <Row style={{ gap: 12, justifyContent: 'center' }}><Muted>♥ {mean('morale')}%</Muted><Muted>⚡ {mean('energy')}%</Muted></Row>
      </Room>
      <Muted style={{ textAlign: 'center' }}>Violet seats are your first eleven. Tap a player to open his profile.</Muted>
      {open ? <PlayerProfile playerId={open} onClose={() => setOpen(null)} onRelease={null} onChanged={squad.reload} /> : null}
    </Screen>
  );
}

const s = StyleSheet.create({
  room: { width: '100%', borderRadius: 44, borderWidth: 6, borderColor: C.border, backgroundColor: C.charcoal },
  centre: { position: 'absolute', left: 74, right: 74, alignItems: 'center', justifyContent: 'center', gap: 8 },
  crest: { width: 96, height: 96, borderRadius: 48, borderWidth: 2, borderColor: C.violet, backgroundColor: C.black, alignItems: 'center', justifyContent: 'center' },
  seat: { position: 'absolute', width: 62, alignItems: 'center' },
  chair: { width: SEAT, height: SEAT, borderRadius: 9, backgroundColor: C.border, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center' },
  door: { position: 'absolute', bottom: -6, left: '50%', width: 44, height: 6, marginLeft: -22, backgroundColor: C.lime },
});
