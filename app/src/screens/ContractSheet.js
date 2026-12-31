import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useApp, useLoad } from '../context';
import { errorText, num } from '../format';
import { STAMP } from '../market';
import { C } from '../theme';
import { Button, Row, T } from '../ui';
import Face from './Face';
import { CLAUSES, RULES, clauseCr, clausesFor, quoteRenewal, wageWithClause, recommendRenewal, wantedRaise } from '../../../shared/contracts';

// The paper is the one light surface in the app, so it reads as a real document
const PAPER = { page: '#F3EFE4', ink: '#17171C', soft: '#6B675E', rule: '#D8D0BC' };
const cr = (value) => `${num(value)} CR`;
const years = (n) => `${n} ${n === 1 ? 'year' : 'years'}`;
const reference = (id) => String(parseInt(id.replace(/-/g, '').slice(0, 6), 16) % 10000).padStart(4, '0');

function Choice({ label, options, value, onChange }) {
  return (
    <Row style={{ gap: 8 }}>
      <T style={{ width: 48, color: C.muted, fontWeight: '600', fontSize: 13 }}>{label}</T>
      <View style={s.choices}>
        {options.map(([id, text, hint]) => (
          <Pressable key={id} accessibilityRole="radio" accessibilityState={{ checked: id === value }} onPress={() => onChange(id)}
            style={[s.choice, id === value && s.choiceOn]}>
            <T style={[{ fontSize: 13 }, id === value ? { fontWeight: '700' } : { color: C.muted }]}>{text}</T>
            {hint ? <T style={{ fontSize: 10, fontWeight: '700', color: C.lime }}>{hint}</T> : null}
          </Pressable>
        ))}
      </View>
    </Row>
  );
}

// The shared contract page. `terms` is what the paper says, `controls` what can still be changed.
function Paper({ heading, player, detail, says, terms, controls, action, refused, blocked, value, tip, onSign, onClose }) {
  const me = useLoad('/me');
  const [state, setState] = useState('open'); // open, sending, signed
  const [problem, setProblem] = useState(null); // shown here, since a toast would be hidden behind this page
  const sign = async () => {
    setState('sending');
    setProblem(null);
    try {
      await onSign();
      setState('signed');
    } catch (e) {
      setProblem(errorText(e.code));
      setState('open');
    }
  };
  const signed = state === 'signed';
  return (
    <Modal visible animationType="slide" onRequestClose={() => onClose(signed)}>
      <SafeAreaView style={{ flex: 1, backgroundColor: C.black }}>
        <View style={s.screen}>
          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1, justifyContent: 'center' }}>
            <View style={s.paper}>
              <View style={s.tab} />
              <Row style={{ justifyContent: 'space-between', alignItems: 'flex-end' }}>
                <T style={[s.ink, { fontSize: 20, fontWeight: '800' }]}>{heading}</T>
                {value && !signed ? <View style={[s.value, { borderColor: STAMP[value][1] }]}><T style={{ color: STAMP[value][1], fontSize: 11, fontWeight: '900', letterSpacing: 1 }}>{STAMP[value][0]}</T></View>
                  : <T style={{ color: C.violet, fontSize: 11, fontWeight: '700', letterSpacing: 2 }}>REF {reference(player.id)}</T>}
              </Row>
              <View style={{ height: 2, backgroundColor: C.violet }} />
              <Row style={{ gap: 12 }}>
                <Face id={player.id} size={56} />
                <View style={{ flex: 1, gap: 2 }}>
                  <T style={[s.ink, { fontSize: 16, fontWeight: '700' }]} numberOfLines={1}>{player.name}</T>
                  <T style={s.soft}>{detail}</T>
                </View>
              </Row>
              <View style={s.speech}><View style={s.speechPoint} /><T style={[s.ink, { fontWeight: '700' }]}>{signed ? 'Done. Let’s get to work.' : says}</T></View>
              <View>
                {terms.map(([label, value, before]) => (
                  <Row key={label} style={s.term}>
                    <T style={[s.soft, { flex: 1, fontSize: 14 }]}>{label}</T>
                    {before ? <T style={[s.soft, { textDecorationLine: 'line-through' }]}>{before}</T> : null}
                    {before ? <T style={s.soft}>→</T> : null}
                    <T style={[s.ink, { fontWeight: '800', fontSize: 15 }]}>{value}</T>
                  </Row>
                ))}
              </View>
              <Row style={{ gap: 20, marginTop: 6 }}>
                {[['Player', player.name], ['Club', me.data?.clubName ?? '']].map(([who, name]) => (
                  <View key={who} style={{ flex: 1, gap: 3 }}>
                    <T style={[s.signature, !signed && { opacity: 0 }]} numberOfLines={1}>{name}</T>
                    <View style={{ height: 1, backgroundColor: PAPER.ink }} />
                    <T style={[s.soft, { fontSize: 10 }]}>{who}</T>
                  </View>
                ))}
              </Row>
              {signed ? <View style={s.stamp}><T style={{ color: C.violet, fontSize: 22, fontWeight: '900', letterSpacing: 3 }}>SIGNED</T></View> : null}
            </View>
          </ScrollView>
          {signed ? <Button label="DONE" onPress={() => onClose(true)} /> : (
            <>
              {controls.map((control) => <Choice key={control.label} {...control} />)}
              {tip?.locked ? <T style={s.tip}>🔒 The first Contracts talent shows fair prices and the best offer.</T>
                : tip?.using ? <T style={[s.tip, { color: C.lime }]}>✓ This is the recommended offer</T>
                  : tip ? <Pressable accessibilityRole="button" onPress={tip.use} style={s.recommend}><T style={{ color: C.lime, fontWeight: '700' }}>USE RECOMMENDED OFFER</T>{tip.saves ? <T style={s.tip}>{tip.saves}</T> : null}</Pressable> : null}
              {blocked || problem ? <T accessibilityLiveRegion="polite" style={{ color: C.redSoft, fontSize: 13, fontWeight: '600', textAlign: 'center' }}>{blocked ?? problem}</T> : null}
              <Row>
                <View style={{ flex: 1 }}><Button label="BACK OUT" kind="quiet" disabled={state === 'sending'} onPress={() => onClose(false)} /></View>
                <View style={{ flex: 1 }}><Button label={state === 'sending' ? 'SENDING…' : action} disabled={!!blocked || !!refused || state === 'sending'} onPress={sign} /></View>
              </Row>
            </>
          )}
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const TERM = { label: 'Term', options: RULES.years.map((n) => [n, years(n)]) };

export function RenewalContract({ player, onClose }) {
  const { api } = useApp();
  const now = { ovr: player.ovr, potential: player.potential, wageCr: player.contract.wageCr };
  const months = player.contract.durationMonths;
  const [term, setTerm] = useState(RULES.years.find((n) => n * 12 > months) ?? RULES.years.at(-1));
  const [raisePct, setRaise] = useState(wantedRaise(now));
  const [bonus, setBonus] = useState('NORMAL');
  const quote = quoteRenewal(now, { years: term, raisePct, bonus }, player.contract.bonusDiscountPct);
  const discounted = quote.bonusCr !== quote.fullBonusCr;
  const best = recommendRenewal(now, term, player.contract.bonusDiscountPct);
  const total = quote.wageCr * term * 365 + quote.bonusCr;
  const tip = player.contract.seesFairValue ? {
    using: raisePct === best.raisePct && bonus === best.bonus,
    use: () => { setRaise(best.raisePct); setBonus(best.bonus); },
    saves: total > best.totalCr ? `Saves ${cr(total - best.totalCr)} over ${years(term)}` : 'He will accept this one',
  } : { locked: true };
  return (
    <Paper heading="Contract Renewal" player={player} detail={`Age ${player.age} · ${player.position} · ${player.contract.club}`} action="OFFER DEAL"
      says={quote.accepted ? 'That works for me. Got a pen?' : raisePct < quote.wantsPct ? `I had ${quote.wantsPct}% in mind…` : 'The bonus feels a bit light.'}
      terms={[
        ['Term', years(term), months % 12 ? `${months} months` : years(months / 12)],
        ['Wage per day', cr(quote.wageCr), cr(now.wageCr)],
        ['Signing bonus', cr(quote.bonusCr), discounted ? cr(quote.fullBonusCr) : null],
      ]}
      controls={[
        { ...TERM, value: term, onChange: setTerm },
        { label: 'Raise', value: raisePct, onChange: setRaise, options: RULES.raisePct.map((n) => [n, `${n}%`, n === quote.wantsPct ? 'Wants' : null]) },
        { label: 'Bonus', value: bonus, onChange: setBonus, options: [['LOW', 'Low'], ['NORMAL', 'Normal'], ['GENEROUS', 'Generous']] },
      ]}
      tip={tip} refused={!quote.accepted} blocked={quote.months < months ? errorText('CONTRACT_TOO_SHORT') : null}
      onSign={() => api(`/squad/players/${player.id}/contract`, { body: { years: term, raisePct, bonus, currentWageCr: now.wageCr, currentMonths: months } })}
      onClose={onClose} />
  );
}

// A loan has fixed terms: the other club decides them
export function LoanContract({ player, budget, onSign, onClose }) {
  const blocked = !budget ? 'Loading your budget…' : budget.availableBalanceCr < player.feeCr ? errorText('INSUFFICIENT_CR')
    : budget.availableWageCr < player.wageCr ? errorText('INSUFFICIENT_WAGE_BUDGET') : null;
  return (
    <Paper heading="Loan Contract" player={player} detail={`Age ${player.age} · ${player.position} · ${player.club}`} action="SIGN LOAN"
      says="I just want to play. Give me a chance." controls={[]} blocked={blocked}
      terms={[['Until', 'End of season'], ['Wage per day', cr(player.wageCr)], ['Loan fee', cr(player.feeCr)], ['Then', `Back to ${player.club}`]]}
      onSign={onSign} onClose={onClose} />
  );
}

const plus = (value, pct) => Math.ceil(value * (100 + pct) / 100);
const OFFERS = [0, 5, 10];
export const CLAUSE = { GOAL: ['Goals', 'for every goal'], CLEAN_SHEET: ['Zero', 'for every match without a goal against'], APPEARANCE: ['Plays', 'for every match he plays'], CUP: ['Cups', 'for every cup match you win'] };

// A free agent signs at once; a transfer sends the offer to the selling club, and bot clubs accept at once
export function SigningContract({ player, transfer, budget, onSign, onClose }) {
  const [term, setTerm] = useState(1);
  const [wagePct, setWage] = useState(0);
  const [feePct, setFee] = useState(0);
  const [clause, setClause] = useState(null);
  const wageCr = plus(wageWithClause(player.minimumWageCr, clause), wagePct), extra = clauseCr(player.minimumWageCr, clause);
  const feeCr = transfer ? plus(player.askingFeeCr, feePct) : 0;
  const blocked = !budget ? 'Loading your budget…' : budget.availableBalanceCr < feeCr ? errorText('INSUFFICIENT_CR')
    : budget.availableWageCr < wageCr ? errorText('INSUFFICIENT_WAGE_BUDGET') : null;
  const steps = (first) => OFFERS.map((pct) => [pct, pct ? `+${pct}%` : first]);
  return (
    <Paper heading={transfer ? 'Transfer Contract' : 'Player Contract'} player={player} action={transfer ? 'BUY PLAYER' : 'SIGN PLAYER'}
      detail={`Age ${player.age} · ${player.position} · ${transfer ? 'Transfer list' : 'Free agent'}`}
      says={clause ? 'Less every day, more when I deliver. I like it.' : wagePct ? 'Now you have my attention.' : 'New colours suit me. Shall we?'}
      terms={[['Term', years(term)], ['Wage per day', cr(wageCr), wageCr < player.fullWageCr ? cr(player.fullWageCr) : null], ...(clause ? [['Bonus', `${cr(extra)} ${CLAUSE[clause][1]}`]] : []), ...(transfer ? [['Transfer fee', cr(feeCr), feeCr < player.fullFeeCr ? cr(player.fullFeeCr) : null]] : [['Signing fee', 'Free']])]}
      controls={[
        { ...TERM, value: term, onChange: setTerm },
        { label: 'Wage', value: wagePct, onChange: setWage, options: steps('Minimum') },
        { label: 'Bonus', value: clause, onChange: setClause, options: [[null, 'None'], ...clausesFor(player.position).map((type) => [type, CLAUSE[type][0], `-${CLAUSES[type].cutPct}% wage`])] },
        ...(transfer ? [{ label: 'Fee', value: feePct, onChange: setFee, options: steps('Asking') }] : []),
      ]}
      value={player.value?.stamp}
      tip={player.seesFairValue ? { using: !wagePct && !feePct, use: () => { setWage(0); setFee(0); }, saves: 'They will accept the lowest price' } : { locked: true }}
      blocked={blocked} onSign={() => onSign({ years: term, wageCr, feeCr, clause })} onClose={onClose} />
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, width: '100%', maxWidth: 480, alignSelf: 'center', padding: 14, gap: 10 },
  paper: { backgroundColor: PAPER.page, borderRadius: 6, padding: 16, gap: 10, overflow: 'hidden' },
  tab: { position: 'absolute', top: 0, left: 0, right: 0, height: 5, backgroundColor: C.violet },
  ink: { color: PAPER.ink },
  soft: { color: PAPER.soft, fontSize: 12 },
  speech: { alignSelf: 'flex-start', backgroundColor: C.white, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 14 },
  speechPoint: { position: 'absolute', top: -5, left: 20, width: 12, height: 12, backgroundColor: C.white, transform: [{ rotateZ: '45deg' }] },
  term: { minHeight: 36, borderBottomWidth: 1, borderBottomColor: PAPER.rule },
  signature: { color: C.violet, fontSize: 15, fontStyle: 'italic', fontWeight: '600' },
  stamp: { position: 'absolute', right: 16, top: 116, borderWidth: 3, borderColor: C.violet, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 5, opacity: 0.85, transform: [{ rotateZ: '-12deg' }] },
  value: { borderWidth: 2, borderRadius: 5, paddingHorizontal: 7, paddingVertical: 2, transform: [{ rotateZ: '-4deg' }] },
  tip: { color: C.muted, fontSize: 12, textAlign: 'center' },
  recommend: { minHeight: 44, borderRadius: 9, borderWidth: 1, borderColor: C.lime, alignItems: 'center', justifyContent: 'center', paddingVertical: 5 },
  choices: { flex: 1, flexDirection: 'row', gap: 6 },
  choice: { flex: 1, minHeight: 42, borderRadius: 9, backgroundColor: C.charcoal, borderWidth: 1, borderColor: C.charcoal, alignItems: 'center', justifyContent: 'center' },
  choiceOn: { borderColor: C.lime, backgroundColor: '#1E2A0B' },
});
