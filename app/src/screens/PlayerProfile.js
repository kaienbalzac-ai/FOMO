import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLoad } from '../context';
import { num } from '../format';
import { FIT_COLOR, fitTag } from '../lineupHelp';
import { C } from '../theme';
import { Button, Card, Muted, Row, T, Tabs, Waiting } from '../ui';
import { RenewalContract } from './ContractSheet';

const POSITION_NAMES = { GK: 'Goalkeeper', CB: 'Centre Back', FB: 'Full Back', DM: 'Defensive Midfielder', CM: 'Midfielder', AM: 'Attacking Midfielder', W: 'Winger', ST: 'Striker' };
export const positionName = (position) => POSITION_NAMES[position] ?? position;
export const flag = (code) => (code
  ? String.fromCodePoint(...[...code.trim()].map((letter) => 127397 + letter.charCodeAt(0))) : '⚑');
const words = (key) => key.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
const initials = (name) => name.split(' ').map((part) => part[0]).slice(0, 2).join('');
const SECTIONS = ['Chemistry', 'Traits', 'Form', 'Awards'];

// Training lifts every attribute together until the overall rating reaches the player's potential
const atPotential = (player, value) => Math.min(100, value + Math.max(0, player.potential - player.ovr));

function Positions({ player }) {
  const list = Object.keys(POSITION_NAMES)
    .filter((p) => (p === 'GK') === (player.position === 'GK'))
    .map((position) => ({ position, ...fitTag(player.position, position) }))
    .filter((p) => p.tag !== 'UNFAMILIAR')
    .sort((a, b) => a.penalty - b.penalty).slice(0, 4);
  return (
    <View style={{ gap: 3, flex: 1 }}>
      {list.map((p) => (
        <Row key={p.position} style={{ gap: 6 }}>
          <T style={{ width: 26, fontSize: 11, fontWeight: '700' }}>{p.position}</T>
          <View style={s.track}><View style={[s.fill, { width: `${100 - p.penalty}%`, backgroundColor: FIT_COLOR[p.tag] }]} /></View>
          <T style={{ width: 24, fontSize: 11, textAlign: 'right' }}>{Math.round(player.ovr * (1 - p.penalty / 100))}</T>
        </Row>
      ))}
    </View>
  );
}

function Section({ player, name }) {
  const cards = {
    Chemistry: () => player.chemistry.map((mate) => [mate.playerId, mate.name, `${positionName(mate.position)} · ${mate.appearances} shared appearances`, `${mate.strength}%`, C.lime]),
    Traits: () => player.traitDetails.map((trait) => [trait.id, trait.name, trait.description]),
    Form: () => player.recentForm.map((m) => [m.id, m.opponent, `${m.competition.replace(/_/g, ' ')} · ${new Date(m.kickoffUtc).toLocaleDateString()}`,
      `${m.result} ${m.goalsFor}-${m.goalsAgainst}`, m.result === 'WIN' ? C.lime : m.result === 'LOSS' ? C.redSoft : C.muted]),
    Awards: () => player.awards.map((award, i) => [i, award.name, `${award.category} · ${award.season}`]),
  }[name]();
  const none = { Chemistry: 'No teammate links yet.', Traits: 'No preferred playing moves.', Form: 'No completed matches yet.', Awards: 'No awards earned yet.' };
  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 8 }}>
      {cards.length ? cards.map(([key, heading, detail, value, color]) => (
        <Card key={key}>
          <Row><T style={{ flex: 1, fontWeight: '700' }}>{heading}</T>{value ? <T style={{ color, fontWeight: '700' }}>{value}</T> : null}</Row>
          <Muted>{detail}</Muted>
        </Card>
      )) : <Card><Muted>{none[name]}</Muted></Card>}
    </ScrollView>
  );
}

// Everything fits one phone screen: the attribute rows share whatever height is left
function Overview({ player, onSection, onContract }) {
  const [mode, setMode] = useState('ability');
  const attributes = Object.entries(player.attributes).map(([key, value]) => [key, Number(value)]);
  const half = Math.ceil(attributes.length / 2);
  const line = ([key, value]) => {
    const shown = mode === 'ability' ? value : atPotential(player, value);
    return (
      <View key={key} style={s.attribute}>
        <View style={[s.attributeBar, { width: `${shown}%` }]} />
        <T style={[s.aboveBar, { flex: 1 }]}>{words(key)}</T>
        <T style={[s.aboveBar, { fontWeight: '700' }, { color: shown > value ? C.violetSoft : C.lime }]}>{shown}</T>
      </View>
    );
  };
  return (
    <>
      <Row style={{ gap: 12 }}>
        <View style={s.avatar}><T style={{ color: C.lime, fontSize: 18, fontWeight: '700' }}>{initials(player.name)}</T></View>
        <View style={{ flex: 1, gap: 3 }}>
          <T style={{ fontSize: 17, fontWeight: '700' }} numberOfLines={1}>{player.name}</T>
          <Muted>{flag(player.countryCode)} {player.age} years · {positionName(player.position)}</Muted>
          <Row style={{ gap: 10 }}>
            <T style={s.badge}>{player.personality.replace(/_/g, ' ')}</T>
            <Muted>♥ {Math.round(player.morale)}%</Muted><Muted>⚡ {Math.round(player.energy)}%</Muted>
          </Row>
        </View>
      </Row>
      <View style={s.panel}>
        <Row style={{ gap: 12 }}>
          <View style={{ alignItems: 'center', width: 54 }}>
            <T style={{ fontSize: 28, fontWeight: '800', color: mode === 'ability' ? C.lime : C.violetSoft }}>{mode === 'ability' ? player.ovr : player.potential}</T>
            <Muted>OVR</Muted>
          </View>
          <Positions player={player} />
        </Row>
        <Tabs small value={mode} onChange={setMode} items={[['ability', 'ABILITY'], ['potential', 'POTENTIAL']]} />
        <View style={{ flex: 1, flexDirection: 'row', gap: 8 }}>
          <View style={{ flex: 1 }}>{attributes.slice(0, half).map(line)}</View>
          <View style={{ flex: 1 }}>
            {attributes.slice(half).map(line)}
            {attributes.length % 2 ? (
              <View style={s.attribute}>
                <Muted style={{ flex: 1 }}>{player.preferredFoot === 'LEFT' ? 'Left' : 'Right'} foot</Muted><Muted>{player.preferredFootRating}/5</Muted>
              </View>
            ) : null}
          </View>
        </View>
        <Row style={{ gap: 8 }}>
          <Muted>Growth</Muted>
          <View style={s.track}><View style={[s.fill, { width: `${(player.ovr / Math.max(1, player.potential)) * 100}%` }]} /></View>
          <Muted>{player.ovr} / {player.potential}</Muted>
        </Row>
      </View>
      <Row style={{ gap: 6 }}>
        {SECTIONS.map((name) => (
          <Pressable key={name} accessibilityRole="button" onPress={() => onSection(name)} style={s.action}><T style={{ fontSize: 11, fontWeight: '600' }}>{name}</T></Pressable>
        ))}
      </Row>
      <Pressable accessibilityRole="button" onPress={onContract} style={s.contract}>
        <View style={{ flex: 1 }}>
          <T style={{ fontWeight: '700' }}>Contract</T>
          <Muted>{player.contract.durationMonths} months · {num(player.contract.wageCr)} CR / day</Muted>
        </View>
        <T style={{ color: C.lime, fontWeight: '700' }}>RENEW ›</T>
      </Pressable>
    </>
  );
}

export default function PlayerProfile({ playerId, onClose, onRelease, onChanged }) {
  const profile = useLoad(`/squad/players/${playerId}/profile`);
  const [section, setSection] = useState(null);
  const [menu, setMenu] = useState(false);
  const [renewing, setRenewing] = useState(false);
  const player = profile.data;
  const back = () => (menu ? setMenu(false) : section ? setSection(null) : onClose());
  return (
    <Modal visible animationType="slide" onRequestClose={back}>
      <SafeAreaView style={s.page}>
        <View style={s.content}>
          <Row style={{ minHeight: 44 }}>
            <Pressable accessibilityRole="button" onPress={back} style={{ minHeight: 44, justifyContent: 'center', width: 80 }}>
              <T style={{ color: C.lime, fontWeight: '700' }}>{section ? '‹ Profile' : '‹ Squad'}</T>
            </Pressable>
            <T style={{ flex: 1, textAlign: 'center', fontWeight: '700' }}>{section ?? 'Player'}</T>
            <View style={{ width: 80, alignItems: 'flex-end' }}>
              {player && !section ? (
                <Pressable accessibilityRole="button" accessibilityLabel="More options" onPress={() => setMenu(!menu)} style={{ width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
                  <T style={{ fontSize: 20, fontWeight: '700' }}>⋮</T>
                </Pressable>
              ) : null}
            </View>
          </Row>
          {!player ? <Waiting {...profile} /> : section ? <Section player={player} name={section} /> : <Overview player={player} onSection={setSection} onContract={() => setRenewing(true)} />}
          {menu ? <View style={s.menu}><Button label="RELEASE PLAYER" kind="quiet" onPress={() => { setMenu(false); onRelease(player); }} /></View> : null}
        </View>
      </SafeAreaView>
      {renewing ? <RenewalContract player={player} onClose={(signed) => { setRenewing(false); if (signed) { profile.reload(); onChanged(); } }} /> : null}
    </Modal>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.black },
  content: { flex: 1, width: '100%', maxWidth: 480, alignSelf: 'center', paddingHorizontal: 14, paddingBottom: 12, gap: 8 },
  avatar: { width: 60, height: 60, borderRadius: 30, borderWidth: 2, borderColor: C.violet, backgroundColor: C.charcoal, alignItems: 'center', justifyContent: 'center' },
  badge: { fontSize: 10, fontWeight: '700', color: C.violetSoft },
  panel: { flex: 1, borderWidth: 1, borderColor: C.border, borderRadius: 14, backgroundColor: C.charcoal, padding: 10, gap: 8 },
  track: { flex: 1, height: 6, borderRadius: 3, backgroundColor: C.border, overflow: 'hidden' },
  fill: { height: '100%', backgroundColor: C.lime },
  attribute: { flex: 1, minHeight: 20, maxHeight: 40, marginBottom: 3, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 7, borderRadius: 6, backgroundColor: C.black, overflow: 'hidden' },
  aboveBar: { position: 'relative', zIndex: 1, fontSize: 12 }, // web draws the bar over plain text otherwise
  attributeBar: { position: 'absolute', left: 0, top: 0, bottom: 0, backgroundColor: '#2B1B4D' },
  action: { flex: 1, minHeight: 42, borderRadius: 10, borderWidth: 1, borderColor: C.border, backgroundColor: C.charcoal, alignItems: 'center', justifyContent: 'center' },
  contract: { flexDirection: 'row', alignItems: 'center', minHeight: 48, borderRadius: 10, borderWidth: 1, borderColor: C.violet, paddingHorizontal: 12 },
  menu: { position: 'absolute', top: 46, right: 14, width: 200, padding: 8, borderRadius: 12, borderWidth: 1, borderColor: C.violet, backgroundColor: C.charcoal },
});
