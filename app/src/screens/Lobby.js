import { useState } from 'react';
import { View } from 'react-native';
import { useLoad, useNow } from '../context';
import { effect } from '../sound';
import { splitName } from '../story';
import { C } from '../theme';
import { Button, Card, Muted, Row, Screen, T } from '../ui';
import { Badge, GOLD, StoryCard } from './StoryParts';
import { BoardBody } from './TeamBoard';

function Side({ clubId, name }) {
  const { data } = useLoad(`/clubs/${clubId}/card`);
  return (
    <View style={{ flex: 1, alignItems: 'center', gap: 10 }}>
      <Badge name={data?.name ?? name} logo={data?.logoData} size={118} style={{ borderColor: GOLD, borderWidth: 4 }} />
      <T style={{ fontWeight: '900', fontSize: 15, textAlign: 'center', minHeight: 40 }} numberOfLines={2}>{data?.name ?? name}</T>
      {data ? <Muted style={{ textAlign: 'center' }}>{data.manager.name}</Muted> : null}
      <Row style={{ gap: 4, justifyContent: 'center' }}>
        {(data?.top ?? []).map((p) => <StoryCard key={p.id} width={50} id={p.id} name={splitName(p.name)[1]} top={p.position} />)}
      </Row>
    </View>
  );
}

// Both clubs, left and right: a big badge and the three best players. Then the teams come out.
function Versus({ state }) {
  return (
    <View style={{ flex: 1, justifyContent: 'center', gap: 22, paddingVertical: 24 }}>
      <Row style={{ alignItems: 'flex-start', gap: 6 }}>
        <Side clubId={state.songs.home.clubId} name={state.clubs.home} />
        <T style={{ fontSize: 26, fontWeight: '900', color: GOLD, marginTop: 44 }}>V</T>
        <Side clubId={state.songs.away.clubId} name={state.clubs.away} />
      </Row>
      <Muted style={{ textAlign: 'center' }}>The teams are coming out…</Muted>
    </View>
  );
}

// Twenty seconds to set the team. A bot is always ready; a real manager is waited for until the time is up.
export default function Lobby({ state, send, ready }) {
  const now = useNow(250);
  const [said, setSaid] = useState(false);
  const { lobby, side } = state;
  const left = Math.max(0, Math.ceil((lobby.setUntil - now) / 1000));
  if (left === 0) return <Screen><Versus state={state} /></Screen>;
  const word = (s) => (lobby.bots[s] || lobby.ready[s] ? 'READY' : 'GETTING READY');
  return (
    <Screen>
      <Row style={{ justifyContent: 'space-between' }}>
        {['home', 'away'].map((s) => (
          <View key={s} style={{ flex: 1, alignItems: s === 'home' ? 'flex-start' : 'flex-end', gap: 2 }}>
            <T style={{ fontWeight: '700' }} numberOfLines={2}>{state.clubs[s]}</T><T style={{ fontSize: 11, fontWeight: '700', color: word(s) === 'READY' ? C.lime : '#FACC15' }}>{word(s)}</T>
          </View>
        ))}
      </Row>
      <T style={{ textAlign: 'center', fontSize: 44, fontWeight: '900', color: left <= 5 ? C.redSoft : C.white }} accessibilityLabel={`${left} seconds left`}>{left}</T>
      {side && state.shape ? (
        <>
          <Button label={said ? 'WAITING FOR THE OTHER MANAGER…' : 'READY'} disabled={said} onPress={() => { effect('ready'); setSaid(true); ready(); }} />
          <Card><BoardBody state={state} send={send} /></Card>
        </>
      ) : <Muted style={{ textAlign: 'center' }}>The managers are choosing their teams.</Muted>}
    </Screen>
  );
}
