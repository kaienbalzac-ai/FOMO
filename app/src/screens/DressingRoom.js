import { useState } from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import { useApp, useLoad } from '../context';
import { roomLook, stadiumLevel } from '../ground';
import { roomSeats, shortClub, splitName } from '../story';
import { C } from '../theme';
import { Button, Muted, Row, Screen, T, Waiting } from '../ui';
import Face from './Face';
import Numbers from './Numbers';
import PlayerProfile from './PlayerProfile';

const SEAT = 40;

// The room from above: the players on their seats along the walls, the club logo on the floor.
// Each player: { id, name, starter, line, number }. `line` is the small text under his name. A better stadium has a better room.
export function Room({ players, club, logo, children, onPick, level = 1 }) {
  const look = roomLook(level);
  const [width, setWidth] = useState(0);
  const sorted = [...players].sort((a, b) => b.starter - a.starter);
  const { height, seats } = roomSeats(sorted.length, width || 320);
  return (
    <View style={[s.room, { height: height + 12, borderColor: look.wall, backgroundColor: look.floor }]} onLayout={(e) => setWidth(e.nativeEvent.layout.width - 12)} accessibilityLabel={`Dressing room of ${club}`}>
      {width ? (
        <>
          {look.trim ? <View pointerEvents="none" style={{ position: 'absolute', left: 70, right: 70, top: 80, bottom: 80, borderRadius: 26, borderWidth: 2, borderColor: look.trim, opacity: 0.55 }} /> : null}
          {Array.from({ length: look.lamps }, (_, i) => <View key={i} pointerEvents="none" style={[s.lamp, { left: `${(i + 1) / (look.lamps + 1) * 100}%`, backgroundColor: look.trim, shadowColor: look.trim }]} />)}
          <View style={[s.centre, { top: 84, bottom: 84 }]} pointerEvents="box-none">
            <View style={s.crest}>{logo ? <Image source={{ uri: logo }} resizeMode="contain" style={{ width: 66, height: 66 }} /> : <T style={{ color: C.lime, fontSize: 24, fontWeight: '900' }}>{shortClub(club)}</T>}</View>
            {children}
          </View>
          <View style={s.door} />
          {sorted.map((p, i) => (
            <Pressable key={p.id} accessibilityRole="button" accessibilityLabel={p.name} disabled={!onPick} onPress={() => onPick(p.id)}
              style={[s.seat, { left: seats[i].x - 31 + 6, top: seats[i].y + 4 }]}>
              <View style={[s.chair, { backgroundColor: look.chair }, p.starter && { borderColor: look.trim ?? C.violet, borderWidth: 2 }]}><Face id={p.id} size={SEAT - 6} />{p.number ? <View style={s.shirt}><T style={{ fontSize: 9, lineHeight: 12, fontWeight: '900', color: C.black }}>{p.number}</T></View> : null}</View>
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
  const { go } = useApp();
  const stadium = useLoad('/stadium');
  const [numbers, setNumbers] = useState(false);
  const squad = useLoad('/squad');
  const club = useLoad('/settings/club');
  const shirts = useLoad('/squad/numbers');
  const [open, setOpen] = useState(null);
  if (!squad.data || !club.data) return <Screen><Waiting {...(squad.data ? club : squad)} /></Screen>;
  const players = squad.data.players;
  const level = stadium.data ? stadiumLevel(Object.fromEntries(stadium.data.stands.map((x) => [x.side, x.level]))) : 1;
  const numberOf = new Map((shirts.data?.players ?? []).map((p) => [p.id, p.number]));
  const mean = (key) => Math.round(players.reduce((t, p) => t + Number(p[key]), 0) / Math.max(1, players.length));
  return (
    <Screen>
      <Row>
        <View style={{ flex: 1 }}><Button label="TEAM" onPress={() => go('squad', { tab: 'tactics' })} /></View>
        <View style={{ flex: 1 }}><Button label={numbers ? 'HIDE NUMBERS' : 'SHIRT NUMBERS'} kind="quiet" onPress={() => setNumbers(!numbers)} /></View>
      </Row>
      {numbers ? <Numbers onChanged={shirts.reload} /> : null}
      <Room level={level} club={club.data.clubName} logo={club.data.logoData} onPick={setOpen}
        players={players.map((p) => ({ id: p.id, name: p.name, number: numberOf.get(p.id), starter: p.squadStatus === 'FIRST_ELEVEN', line: `${p.position} ⚡${Math.round(p.energy)}`, warn: p.energy < 60 }))}>
        <T style={{ fontWeight: '800', fontSize: 16, textAlign: 'center' }} numberOfLines={2}>{club.data.clubName}</T>
        <Row style={{ gap: 12, justifyContent: 'center' }}><Muted>♥ {mean('morale')}%</Muted><Muted>⚡ {mean('energy')}%</Muted></Row>
      </Room>
      <Muted style={{ textAlign: 'center' }}>{roomLook(level).name} · level {level} of 5. {level < 5 ? 'Upgrade all four stands for a better one. ' : ''}Bright seats are your first eleven. Tap a player to open his profile.</Muted>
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
  lamp: { position: 'absolute', top: 2, width: 10, height: 4, marginLeft: -5, borderRadius: 2, shadowOpacity: 0.9, shadowRadius: 8, shadowOffset: { width: 0, height: 4 } },
  shirt: { position: 'absolute', right: -8, top: -5, minWidth: 16, paddingHorizontal: 2, height: 14, borderRadius: 4, backgroundColor: C.lime, alignItems: 'center', justifyContent: 'center' },
  door: { position: 'absolute', bottom: -6, left: '50%', width: 44, height: 6, marginLeft: -22, backgroundColor: C.lime },
});
