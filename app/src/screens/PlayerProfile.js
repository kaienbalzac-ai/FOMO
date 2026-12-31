import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useApp, useLoad } from '../context';
import { errorText, num } from '../format';
import { FIT_COLOR, fitTag } from '../lineupHelp';
import { ratingColor } from '../matchReport';
import { C } from '../theme';
import { Button, Card, Muted, Row, T, Tabs, Waiting } from '../ui';
import { CLAUSE, RenewalContract } from './ContractSheet';
import Face from './Face';
import SellPlayer from './SellPlayer';
import Shots from './Shots';

const POSITION_NAMES = { GK: 'Goalkeeper', CB: 'Centre Back', FB: 'Full Back', DM: 'Defensive Midfielder', CM: 'Midfielder', AM: 'Attacking Midfielder', W: 'Winger', ST: 'Striker' };
export const positionName = (position) => POSITION_NAMES[position] ?? position;
export const flag = (code) => (code
  ? String.fromCodePoint(...[...code.trim()].map((letter) => 127397 + letter.charCodeAt(0))) : '⚑');
const words = (key) => key.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
const SECTIONS = ['Shots', 'Season', 'History', 'Chemistry', 'Traits'];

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

const contestName = (id) => ({ LEAGUE: 'League', LOC_CUP: 'Cup', ULC: 'ULC', PLAYOFF: 'Playoff' }[id] ?? id.replace(/_/g, ' '));

function Table({ first, lines }) {
  const cell = (text, style) => <T style={[{ width: 38, textAlign: 'right', fontSize: 13 }, style]}>{text}</T>;
  return (
    <Card style={{ gap: 0 }}>
      <Row style={{ minHeight: 26, gap: 2 }}><Muted style={{ flex: 1 }}>{first}</Muted>{['Apps', 'Goals', 'Ast', 'Rate'].map((x) => <Muted key={x} style={{ width: 38, textAlign: 'right', fontSize: 11 }}>{x}</Muted>)}</Row>
      {lines.map((x) => (
        <Row key={x.key} style={{ minHeight: 42, gap: 2, borderTopWidth: 1, borderTopColor: C.border }}>
          <View style={{ flex: 1 }}><T style={{ fontSize: 13, fontWeight: '600' }}>{x.name}</T>{x.detail ? <Muted style={{ fontSize: 11 }}>{x.detail}</Muted> : null}</View>
          {cell(x.apps)}{cell(x.goals)}{cell(x.assists)}{cell(x.rating === null ? '–' : x.rating.toFixed(1), { fontWeight: '800', color: x.rating === null ? C.muted : ratingColor(x.rating) })}
        </Row>
      ))}
    </Card>
  );
}

// This season by competition, then his last matches with a bar for each rating
function Season({ player }) {
  const { thisSeason, seasonLabel } = player.history;
  const form = [...player.recentForm].reverse();
  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 10 }}>
      <Muted>{seasonLabel ?? 'No season running'}</Muted>
      {thisSeason.length ? <Table first="Competition" lines={thisSeason.map((x) => ({ ...x, key: x.competition, name: contestName(x.competition), detail: `${x.minutes} minutes` }))} />
        : <Card><Muted>He has not played an official match this season.</Muted></Card>}
      {form.length ? (
        <Card>
          <T style={{ fontWeight: '700' }}>{form.length === 1 ? 'Last match' : `Last ${form.length} matches`}</T>
          <Row style={{ alignItems: 'flex-end', gap: 8 }}>
            {form.map((m) => (
              <View key={m.id} style={{ flex: 1, maxWidth: 64, alignItems: 'center', gap: 4 }}>
                <T style={{ fontWeight: '800', fontSize: 13, color: m.rating === null ? C.muted : ratingColor(m.rating) }}>{m.rating === null ? '–' : m.rating.toFixed(1)}</T>
                <View style={{ width: 26, height: m.rating === null ? 4 : (m.rating - 2) * 12, borderRadius: 4, backgroundColor: m.rating === null ? C.border : ratingColor(m.rating) }} />
                <T style={{ fontSize: 11, fontWeight: '700', color: m.result === 'WIN' ? C.lime : m.result === 'LOSS' ? C.redSoft : C.muted }}>{m.result[0]} {m.goalsFor}-{m.goalsAgainst}</T>
              </View>
            ))}
          </Row>
          {[...form].reverse().map((m) => <Muted key={m.id}>{m.result[0]} {m.goalsFor}-{m.goalsAgainst} v {m.opponent} · {contestName(m.competition)}{m.goals ? ` · ${m.goals} goal${m.goals > 1 ? 's' : ''}` : ''}{m.assists ? ` · ${m.assists} assist${m.assists > 1 ? 's' : ''}` : ''}</Muted>)}
        </Card>
      ) : null}
    </ScrollView>
  );
}

function History({ player }) {
  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 10 }}>
      <T style={{ fontWeight: '700' }}>Trophies</T>
      {player.awards.length ? player.awards.map((a, i) => (
        <Card key={i}><Row><T style={{ fontSize: 18 }}>{a.category === 'TEAM' ? '🏆' : '⭐'}</T><View style={{ flex: 1 }}><T style={{ fontWeight: '700' }}>{a.name}</T><Muted>{a.season}</Muted></View></Row></Card>
      )) : <Card><Muted>None yet. Trophies are given at the end of each season.</Muted></Card>}
      <T style={{ fontWeight: '700' }}>Career</T>
      {player.history.career.length ? <Table first="Season" lines={player.history.career.map((x, i) => ({ ...x, key: i, name: x.club, detail: x.season }))} />
        : <Card><Muted>His career table starts with his first official match.</Muted></Card>}
    </ScrollView>
  );
}

function Section({ player, name }) {
  if (name === 'Shots') return <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 8 }}><Shots playerId={player.id} /></ScrollView>;
  if (name === 'Season') return <Season player={player} />;
  if (name === 'History') return <History player={player} />;
  const cards = {
    Chemistry: () => player.chemistry.map((mate) => [mate.playerId, mate.name, `${positionName(mate.position)} · ${mate.appearances} shared appearances`, `${mate.strength}%`, C.lime]),
    Traits: () => player.traitDetails.map((trait) => [trait.id, trait.name, trait.description]),
  }[name]();
  const none = { Chemistry: 'No teammate links yet.', Traits: 'No preferred playing moves.' };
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
        <Face id={player.id} size={68} ring={C.violet} />
        <View style={{ flex: 1, gap: 3 }}>
          <T style={{ fontSize: 17, fontWeight: '700' }} numberOfLines={1}>{player.name}</T>
          {player.title ? <T style={{ fontSize: 13, fontWeight: '800', color: '#FACC15' }}>★ {player.title}</T> : null}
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
      <Pressable accessibilityRole="button" disabled={!!player.contract.loanFrom} onPress={onContract} style={s.contract}>
        <View style={{ flex: 1 }}>
          <T style={{ fontWeight: '700' }}>{player.contract.loanFrom ? 'On loan' : 'Contract'}</T>
          <Muted>{player.contract.loanFrom ? `From ${player.contract.loanFrom} until the season ends` : `${player.contract.durationMonths} months`} · {num(player.contract.wageCr)} CR / day</Muted>
          {player.contract.clause ? <Muted>Bonus: {num(player.contract.clause.cr)} CR {CLAUSE[player.contract.clause.type][1]}</Muted> : null}
        </View>
        {player.contract.loanFrom ? null : <T style={{ color: C.lime, fontWeight: '700' }}>RENEW ›</T>}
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
  const { api, notify } = useApp();
  const [selling, setSelling] = useState(false);
  const [lending, setLending] = useState(false);
  const [problem, setProblem] = useState(null);
  const lend = async () => {
    setLending(true);
    setProblem(null);
    try {
      const loan = await api('/loans/out', { body: { playerId } });
      notify(`${player.name} joins ${loan.club} until the season ends.`);
      onChanged();
      onClose();
    } catch (e) {
      setProblem(errorText(e.code)); // a toast would be hidden behind this page
      setLending(false);
    }
  };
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
          {menu ? (
            <View style={s.menu}>
              {player.contract.loanFrom ? <Muted>He belongs to {player.contract.loanFrom}.</Muted> : (
                <><Button label="SELL" onPress={() => { setMenu(false); setSelling(true); }} /><Button kind="quiet" label={lending ? 'ASKING CLUBS…' : 'LEND OUT'} disabled={lending} onPress={lend} />{onRelease ? <Button label="RELEASE PLAYER" kind="quiet" onPress={() => { setMenu(false); onRelease(player); }} /> : null}</>
              )}
              {problem ? <T style={{ color: C.redSoft, fontSize: 13 }}>{problem}</T> : null}
            </View>
          ) : null}
        </View>
      </SafeAreaView>
      {selling ? <SellPlayer player={player} onClose={() => setSelling(false)} onSold={() => { onChanged(); onClose(); }} /> : null}
      {renewing ? <RenewalContract player={player} onClose={(signed) => { setRenewing(false); if (signed) { profile.reload(); onChanged(); } }} /> : null}
    </Modal>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.black },
  content: { flex: 1, width: '100%', maxWidth: 480, alignSelf: 'center', paddingHorizontal: 14, paddingBottom: 12, gap: 8 },
  badge: { fontSize: 10, fontWeight: '700', color: C.violetSoft },
  panel: { flex: 1, borderWidth: 1, borderColor: C.border, borderRadius: 14, backgroundColor: C.charcoal, padding: 10, gap: 8 },
  track: { flex: 1, height: 6, borderRadius: 3, backgroundColor: C.border, overflow: 'hidden' },
  fill: { height: '100%', backgroundColor: C.lime },
  attribute: { flex: 1, minHeight: 20, maxHeight: 40, marginBottom: 3, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 7, borderRadius: 6, backgroundColor: C.black, overflow: 'hidden' },
  aboveBar: { position: 'relative', zIndex: 1, fontSize: 12 }, // web draws the bar over plain text otherwise
  attributeBar: { position: 'absolute', left: 0, top: 0, bottom: 0, backgroundColor: '#2B1B4D' },
  action: { flex: 1, minHeight: 42, borderRadius: 10, borderWidth: 1, borderColor: C.border, backgroundColor: C.charcoal, alignItems: 'center', justifyContent: 'center' },
  contract: { flexDirection: 'row', alignItems: 'center', minHeight: 48, borderRadius: 10, borderWidth: 1, borderColor: C.violet, paddingHorizontal: 12 },
  menu: { position: 'absolute', top: 46, right: 14, width: 220, gap: 8, padding: 8, borderRadius: 12, borderWidth: 1, borderColor: C.violet, backgroundColor: C.charcoal },
});
