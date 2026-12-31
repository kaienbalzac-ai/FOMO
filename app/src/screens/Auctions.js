import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useApp, useLoad, useNow } from '../context';
import { clock } from '../auction';
import { errorText, num } from '../format';
import { C } from '../theme';
import { Button, Card, Link, Muted, Row, T, Tabs, Waiting } from '../ui';
import Face from './Face';

const YELLOW = '#FACC15';

function Lot({ lot, left, last, rich, busy, onBid, onCancel }) {
  const over = lot.status !== 'OPEN' || left <= 0, late = !over && left <= last * 1000;
  const price = lot.topCr ?? lot.startCr;
  const raise = [lot.nextCr, lot.nextCr + lot.stepCr * 4];
  const word = lot.status === 'SOLD' ? `SOLD to ${lot.topClub}` : lot.status === 'UNSOLD' ? 'Nobody bid' : over ? 'Closing…' : null;
  return (
    <Card style={[{ gap: 8 }, lot.special && { borderColor: YELLOW, borderWidth: 2 }, lot.leading && { borderColor: C.lime }, late && !lot.leading && { borderColor: YELLOW }]}>
      <Row style={{ alignItems: 'flex-start' }}>
        <Face id={lot.player.id} size={48} />
        <View style={{ flex: 1, gap: 1 }}>
          {lot.special ? <T style={{ fontSize: 11, fontWeight: '900', color: YELLOW }}>★ {lot.special === 'STAR' ? 'STAR' : 'WONDERKID'}</T> : null}
          <T style={{ fontWeight: '800', fontSize: 15 }}>{lot.player.name}</T>
          <T style={{ fontSize: 12, fontWeight: '700' }}>{lot.player.position} · OVR {lot.player.ovr} · Age {lot.player.age}{lot.special === 'WONDERKID' ? ` · Can reach ${lot.player.potential}` : ''}</T>
          <Muted>{lot.yours ? 'Your player' : lot.seller ? `From ${lot.seller}` : 'Free of any club'} · {num(lot.wageCr)} CR/day</Muted>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <T style={{ fontSize: 24, fontWeight: '900', color: over ? C.muted : late ? C.redSoft : C.white }} accessibilityLabel={`${Math.ceil(left / 1000)} seconds left`}>{over ? '0:00' : clock(left)}</T>
          {late ? <T style={{ fontSize: 10, fontWeight: '800', color: C.redSoft }}>LAST MINUTE</T> : null}
        </View>
      </Row>
      {late ? <View style={s.track}><View style={[s.fill, { width: `${Math.min(100, left / last / 10)}%` }]} /></View> : null}
      <Row>
        <View style={{ flex: 1 }}>
          <Muted>{lot.topCr === null ? 'STARTING PRICE' : lot.status === 'SOLD' ? 'FINAL PRICE' : 'HIGHEST BID'}</Muted>
          <T style={{ fontSize: 20, fontWeight: '900', color: C.lime }}>{num(price)} CR</T>
        </View>
        <View style={{ flex: 1, alignItems: 'flex-end' }}>
          <Muted>{lot.bids} {lot.bids === 1 ? 'bid' : 'bids'}</Muted>
          <T style={{ fontSize: 12, fontWeight: '800', textAlign: 'right', color: lot.leading ? C.lime : C.white }}>{word ?? (lot.leading ? 'YOU ARE LEADING' : lot.topClub ?? 'Be the first')}</T>
        </View>
      </Row>
      {lot.latest.length > 1 ? <Muted>{lot.latest.slice(1, 4).map((b) => `${b.yours ? 'You' : b.club} ${num(b.cr)}`).join(' · ')}</Muted> : null}
      {over || lot.leading ? null : lot.yours ? (lot.bids ? null : <Button label="TAKE HIM BACK" kind="quiet" disabled={busy} onPress={() => onCancel(lot)} />) : (
        <Row>
          {raise.map((cr, i) => (
            <View key={cr} style={{ flex: 1 }}><Button label={`BID ${num(cr)}`} kind={i ? 'quiet' : undefined} disabled={busy || rich < cr} reason={!i && rich < cr ? 'Not enough CR.' : null} onPress={() => onBid(lot, cr)} /></View>
          ))}
        </Row>
      )}
    </Card>
  );
}

const SHOW = { ALL: () => true, BIDS: (x) => x.joined || x.leading, MINE: (x) => x.yours };

// Everything up for auction, the first to end on top. The server owns the clock; this page asks it every two seconds.
export default function Auctions({ onChanged, onBack }) {
  const { api, notify } = useApp();
  const page = useLoad('/auctions', 2000);
  const now = useNow(250);
  const [tab, setTab] = useState('ALL');
  const [busy, setBusy] = useState(false);
  const at = useMemo(() => Date.now(), [page.data]);
  if (!page.data) return <Waiting {...page} />;
  const act = (path, body, said) => async () => {
    setBusy(true);
    try { await api(path, { body }); notify(said); onChanged?.(); } catch (e) { notify(errorText(e.code)); }
    await page.reload();
    setBusy(false);
  };
  const list = page.data.auctions.filter(SHOW[tab]);
  return (
    <>
      <Row style={{ justifyContent: 'space-between' }}><T style={{ fontSize: 18, fontWeight: '700' }}>Auctions</T><Link label="Menu" onPress={onBack} /></Row>
      <Muted>The highest bid wins. A bid in the last minute puts the clock back to 1:00. If somebody bids more, your money comes back.</Muted>
      <Card style={{ borderColor: YELLOW, padding: 10 }}><Row><T style={{ fontSize: 20, color: YELLOW }}>★</T><View style={{ flex: 1 }}><T style={{ fontWeight: '800' }}>Special players</T><Muted>Three to five wonderkids and stars, every four hours, for one hour.</Muted></View><View style={{ alignItems: 'flex-end' }}><Muted style={{ fontSize: 10 }}>NEXT IN</Muted><T style={{ fontWeight: '900', color: YELLOW }}>{clock(new Date(page.data.nextSpecialUtc) - now)}</T></View></Row></Card>
      <Tabs small value={tab} onChange={setTab} items={[['ALL', 'ALL'], ['BIDS', 'MY BIDS'], ['MINE', 'MY SALES']]} />
      {list.length ? list.map((lot) => (
        <Lot key={lot.id} lot={lot} left={lot.leftMs - (now - at)} last={page.data.lastSeconds} rich={page.data.availableCr} busy={busy}
          onBid={(x, cr) => act(`/auctions/${x.id}/bids`, { amountCr: cr }, `You bid ${num(cr)} CR for ${x.player.name}.`)()}
          onCancel={(x) => act(`/auctions/${x.id}/cancel`, {}, `${x.player.name} stays with you.`)()} />
      )) : <Card><Muted>{{ ALL: 'Nobody is up for auction now. New players appear all the time.', BIDS: 'You have not bid on anybody.', MINE: 'To sell a player here, open his profile, tap ⋮, then SELL and AUCTION.' }[tab]}</Muted></Card>}
    </>
  );
}

const s = StyleSheet.create({
  track: { height: 5, borderRadius: 3, backgroundColor: C.border, overflow: 'hidden' },
  fill: { height: 5, borderRadius: 3, backgroundColor: C.redSoft },
});
