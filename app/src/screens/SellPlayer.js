import { useState } from 'react';
import { Modal, StyleSheet, View } from 'react-native';
import { useApp, useLoad } from '../context';
import { errorText, num } from '../format';
import { C } from '../theme';
import { Button, Card, Muted, Row, T, Waiting } from '../ui';
import Face from './Face';
import { Badge, GOLD } from './StoryParts';

// Today's offers from other clubs. The price stays the same all day and changes tomorrow.
export default function SellPlayer({ player, onClose, onSold }) {
  const { api, notify } = useApp();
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
          {!sale.data ? (sale.error ? <T style={{ color: C.redSoft }}>{sale.error}</T> : <Waiting />) : chosen ? (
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
