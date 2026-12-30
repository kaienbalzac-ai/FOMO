import { useState } from 'react';
import { View } from 'react-native';
import { useLoad, useNow } from '../context';
import { effect } from '../sound';
import { splitName } from '../story';
import { C } from '../theme';
import { Button, Muted, Row, Screen, T } from '../ui';
import { Badge, GOLD, StoryCard } from './StoryParts';
import { MatchDay } from './MatchScenes';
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
    <View style={{ flex: 1, justifyContent: 'center', gap: 16, paddingVertical: 12 }}>
      <Row style={{ alignItems: 'flex-start', gap: 6 }}>
        <Side clubId={state.songs.home.clubId} name={state.clubs.home} />
        <T style={{ fontSize: 26, fontWeight: '900', color: GOLD, marginTop: 44 }}>V</T>
        <Side clubId={state.songs.away.clubId} name={state.clubs.away} />
      </Row>
      <MatchDay skin={state.ground?.skin} />
    </View>
  );
}

const Club = ({ name, ready, right }) => (
  <View style={{ flex: 1, alignItems: right ? 'flex-end' : 'flex-start' }}>
    <T style={{ fontWeight: '700', fontSize: 13, textAlign: right ? 'right' : 'left' }} numberOfLines={2}>{name}</T>
    <T style={{ fontSize: 10, fontWeight: '700', color: ready ? C.lime : '#FACC15' }}>{ready ? 'READY' : 'GETTING READY'}</T>
  </View>
);

// A minute to set the team. A bot is always ready; a real manager is waited for until the time is up.
// Everything fits on one page without scrolling, so a finger on the pitch only ever moves a player.
export default function Lobby({ state, send, ready, onPlayer }) {
  const now = useNow(250);
  const [said, setSaid] = useState(false);
  const { lobby, side } = state;
  const left = Math.max(0, Math.ceil((lobby.setUntil - now) / 1000));
  if (left === 0) return <Screen><Versus state={state} /></Screen>;
  const isReady = (s) => lobby.bots[s] || lobby.ready[s];
  const other = side === 'home' ? 'away' : 'home';
  return (
    <View style={{ flex: 1, backgroundColor: C.black, padding: 12, gap: 8 }}>
      <Row>
        <Club name={state.clubs.home} ready={isReady('home')} />
        <T style={{ width: 60, textAlign: 'center', fontSize: 28, fontWeight: '900', color: left <= 10 ? C.redSoft : C.white }} accessibilityLabel={`${left} seconds left`}>{left}</T>
        <Club name={state.clubs.away} ready={isReady('away')} right />
      </Row>
      {side && state.shape ? (
        <>
          <BoardBody state={state} send={send} onPlayer={onPlayer} fill />
          <Button label={said ? 'WAITING FOR THE OTHER MANAGER…' : isReady(other) ? 'READY · START THE MATCH' : 'READY'} disabled={said} onPress={() => { effect('ready'); setSaid(true); ready(); }} />
        </>
      ) : <Muted style={{ textAlign: 'center' }}>The managers are choosing their teams.</Muted>}
    </View>
  );
}
