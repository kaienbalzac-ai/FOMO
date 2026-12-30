import { useState } from 'react';
import { Modal, StyleSheet, View } from 'react-native';
import { useApp, useLoad } from '../context';
import { priceIdeas, readPrice, timeName } from '../auction';
import { errorText, num } from '../format';
import { C } from '../theme';
import { Button, Card, Field, Muted, Row, T, Tabs, Waiting } from '../ui';
import Face from './Face';
import { Badge, GOLD } from './StoryParts';
import { Segments } from './TacticVisuals';

// His price, his time: then every club may bid
function Auction({ player, onListed }) {
  const { api, notify } = useApp();
  const terms = useLoad(`/squad/players/${player.id}/auction`);
  const [price, setPrice] = useState('');
  const [minutes, setMinutes] = useState(60);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  if (!terms.data) return terms.error ? <T style={{ color: C.redSoft }}>{terms.error}</T> : <Waiting />;
  const { fairCr, maxCr } = terms.data, cr = readPrice(price);
  const start = async () => {
    setBusy(true); setProblem(null);
    try {
      await api(`/squad/players/${player.id}/auction`, { body: { startCr: cr, minutes } });
      notify(`${player.name} is up for auction.`);
      onListed();
    } catch (e) { setProblem(errorText(e.code)); setBusy(false); }
  };
  return (
    <>
      <Field label="Starting price (CR)" hint={`he is worth about ${num(fairCr)}`} value={price} onChangeText={(text) => setPrice(readPrice(text) ? num(readPrice(text)) : '')} keyboardType="number-pad" inputMode="numeric" placeholder={num(fairCr)} />
      <Segments perRow={3} dense value={cr} onChange={(value) => setPrice(num(value))} options={priceIdeas(fairCr).map(([value, label]) => [value, `${label}\n${num(value)}`])} />
      <Segments label="How long?" perRow={4} dense value={minutes} onChange={setMinutes} options={terms.data.minutes.map((m) => [m, timeName(m)])} />
      <Muted>The highest bid wins. A bid in the last minute puts the clock back to one minute. You can take him back until somebody bids.</Muted>
      {problem ? <T style={{ color: C.redSoft }}>{problem}</T> : null}
      <Button label={busy ? 'STARTING…' : 'START THE AUCTION'} disabled={busy || cr < 1 || cr > maxCr} reason={cr > maxCr ? `The highest price is ${num(maxCr)} CR.` : null} onPress={start} />
    </>
  );
}

// Today's offers from other clubs. The price stays the same all day and changes tomorrow.
export default function SellPlayer({ player, onClose, onSold }) {
  const { api, notify, go } = useApp();
  const [way, setWay] = useState('AUCTION');
  const sale = useLoad(`/squad/players/${player.id}/sale`);
  const [chosen, setChosen] = useState(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  const accept = async () => {
    setBusy(true); setProblem(null);
    try {
      const done = await api(`/squad/players/${player.id}/sale`, { body: { clubId: chosen.clubId } });
      notify(`${player.name} joins ${done.club} for ${num(done.feeCr)} CR.`);
      onSold();
    } catch (e) { setProblem(errorText(e.code)); setChosen(null); setBusy(false); sale.reload(); }
  };
  const cost = sale.data?.costCr;
  return (
    <Modal transparent visible animationType="slide" onRequestClose={onClose}>
      <View style={s.scrim}>
        <View style={s.sheet}>
          <Row><Face id={player.id} size={52} /><View style={{ flex: 1 }}><T style={{ fontSize: 17, fontWeight: '700' }}>Sell {player.name}</T><Muted>{cost ? `You paid ${num(cost)} CR for him.` : 'You paid no fee for him.'}</Muted></View></Row>
          {chosen ? null : <Tabs small value={way} onChange={setWay} items={[['AUCTION', 'AUCTION'], ['OFFERS', 'OFFERS TODAY']]} />}
          {way === 'AUCTION' ? <Auction player={player} onListed={() => { go('recruitment', { section: 'auctions' }); }} /> : !sale.data ? (sale.error ? <T style={{ color: C.redSoft }}>{sale.error}</T> : <Waiting />) : chosen ? (
            <>
              <T style={{ textAlign: 'center' }}>Sell him to {chosen.club} for {num(chosen.feeCr)} CR? You cannot undo this.</T>
              <Button label={busy ? 'SIGNING…' : 'SELL HIM'} disabled={busy} onPress={accept} />
              <Button label="BACK" kind="quiet" disabled={busy} onPress={() => setChosen(null)} />
            </>
          ) : (
            <>
              {sale.data.offers.map((o) => (
                <Card key={o.clubId} style={[{ padding: 10 }, o.jackpot && { borderColor: GOLD }]}>
                  <Row><Badge name={o.club} size={38} /><View style={{ flex: 1 }}><T style={{ fontWeight: '600' }}>{o.club}</T><T style={{ fontWeight: '800', color: o.jackpot ? GOLD : C.lime }}>{num(o.feeCr)} CR{o.jackpot ? ' · JACKPOT' : ''}</T></View>
                    <Button label="CHOOSE" kind="quiet" onPress={() => setChosen(o)} /></Row>
                </Card>
              ))}
              {sale.data.offers.length ? <Muted>New offers tomorrow. You can still sell {sale.data.salesLeft} this season.</Muted> : <Muted>No club wants him today. Try again tomorrow.</Muted>}
            </>
          )}
          {problem ? <T style={{ color: C.redSoft }}>{problem}</T> : null}
          {chosen ? null : <Button label="CLOSE" kind="quiet" onPress={onClose} />}
        </View>
      </View>
    </Modal>
  );
}
const s = StyleSheet.create({
  scrim: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.7)' },
  sheet: { width: '100%', maxWidth: 480, alignSelf: 'center', backgroundColor: C.charcoal, borderTopLeftRadius: 18, borderTopRightRadius: 18, padding: 16, gap: 10 },
});
