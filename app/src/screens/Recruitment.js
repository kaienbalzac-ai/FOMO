import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useApp, useLoad } from '../context';
import { errorText, num } from '../format';
import { C } from '../theme';
import { Button, Card, Muted, Row, T } from '../ui';
import { SigningContract } from './ContractSheet';

const SECTIONS = [
  ['players', 'Player database'],
  ['reports', 'Scouting reports'],
  ['negotiations', 'Negotiations'],
  ['agreements', 'Provisional agreements'],
  ['transfers', 'Transfer offers'],
  ['loans', 'Loans · Coming soon'],
  ['history', 'History'],
];
const POSITION = { GK: 'Goalkeeper', CB: 'Centre Back', FB: 'Full Back', DM: 'Defensive Midfielder', CM: 'Midfielder', AM: 'Attacking Midfielder', W: 'Right Wing', ST: 'Striker' };
const flag = (code) => String.fromCodePoint(...[...code].map((letter) => 127397 + letter.charCodeAt(0)));
const cr = (value) => `${num(value)} CR`;
const range = (value) => value.min === value.max ? String(value.min) : `${value.min}–${value.max}`;

function Summary({ budget }) {
  return (
    <Row style={s.summaryRow}>
      <Card style={s.summaryCard}>
        <Muted>OVERALL BALANCE</Muted>
        <T style={s.summaryValue}>{budget ? cr(budget.overallBalanceCr) : '—'}</T>
      </Card>
      <Card style={s.summaryCard}>
        <Muted>TOTAL WAGE</Muted>
        <T style={s.summaryValue}>{budget ? `${cr(budget.totalWageCr)} /day` : '—'}</T>
        <Muted>{budget ? `${cr(budget.availableWageCr)} wage room` : 'Wage budget'}</Muted>
      </Card>
    </Row>
  );
}

function Flag({ code }) {
  return <T style={{ fontSize: 16 }}>{code ? flag(code) : '⚑'}</T>;
}

function PlayerCard({ player, onPress }) {
  const scouting = player.scoutStatus === 'SCOUTING';
  const scouted = ['SCOUTED', 'SHORTLISTED'].includes(player.scoutStatus);
  return (
    <Pressable accessibilityRole="button" onPress={onPress}>
      <Card style={s.playerCard}>
        <View style={s.playerMain}>
          <T style={s.playerName} numberOfLines={1}>{player.name}</T>
          <Muted>{player.age} · {POSITION[player.position] ?? player.position}</Muted>
        </View>
        <Flag code={player.countryCode} />
        <View style={[s.badge, scouted && s.scoutedBadge]}>
          <T style={s.badgeText}>{scouting ? 'SCOUTING' : scouted ? `${player.scoutedPercent ?? 0}% SCOUTED` : 'NOT SCOUTED'}</T>
        </View>
        <Muted>♥ {Math.round(player.morale)}%</Muted>
        <Muted>⚡ {Math.round(player.energy)}%</Muted>
      </Card>
    </Pressable>
  );
}

function SectionRow({ title, detail, onPress }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={s.sectionRow}>
      <View style={{ flex: 1 }}>
        <T style={s.sectionTitle}>{title}</T>
        {detail ? <Muted>{detail}</Muted> : null}
      </View>
      <T style={s.chevron}>›</T>
    </Pressable>
  );
}

function PickerOption({ label, selected, onPress }) {
  return (
    <Pressable accessibilityRole="radio" accessibilityState={{ checked: selected }} onPress={onPress}
      style={[s.option, selected && s.optionOn]}>
      <T>{label}</T>
    </Pressable>
  );
}

function PlayerProfile({ player, listingType, onClose, onScout, onContract }) {
  const [staffPicker, setStaffPicker] = useState(false);
  const [staffId, setStaffId] = useState(player.staff?.[0]?.id ?? null);
  const [duration, setDuration] = useState(1);
  const [scouting, setScouting] = useState(false);
  const [busy, setBusy] = useState(false);
  const unscouted = player.scoutStatus === 'NOT_SCOUTED';
  const scoutingInProgress = player.scoutStatus === 'SCOUTING';
  const confirmScout = async () => {
    if (!staffId) return;
    setBusy(true);
    try {
      await onScout(player.id, staffId, duration);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal transparent visible animationType="slide" onRequestClose={onClose}>
      <View style={s.scrim}>
        <View style={s.modal}>
          <ScrollView contentContainerStyle={{ gap: 10 }} keyboardShouldPersistTaps="handled">
            <Row style={{ justifyContent: 'space-between' }}>
              <View style={{ flex: 1 }}>
                <T style={s.modalTitle}>{player.name}</T>
                <Muted>{player.age} · {flag(player.countryCode)} · {POSITION[player.position] ?? player.position}</Muted>
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel="Close player profile" onPress={onClose} style={s.close}><T>×</T></Pressable>
            </Row>
            <Card>
              <Row style={{ justifyContent: 'space-between' }}>
                <Muted>♥ {Math.round(player.morale)}% morale</Muted>
                <Muted>⚡ {Math.round(player.energy)}% energy</Muted>
              </Row>
              {unscouted
                ? <Muted>Ability ? · Potential ?</Muted>
                : <Muted>Ability {player.scoutedPercent}% · Potential {player.scoutedPercent}% scouted</Muted>}
              {player.askingFeeCr > 0 ? <Muted>Asking price · {cr(player.askingFeeCr)}</Muted> : null}
            </Card>

            {unscouted ? (
              <>
                <Button label={scouting ? 'CLOSE SCOUTING OPTIONS' : 'SCOUT THIS PLAYER'} kind="quiet" onPress={() => setScouting(!scouting)} />
                {scouting ? (
                  <Card>
                    <T style={s.sectionTitle}>SCOUTING STAFF</T>
                    {player.staff?.length ? (
                      <>
                        <Pressable accessibilityRole="button" onPress={() => setStaffPicker(!staffPicker)} style={s.dropdown}>
                          <T>{player.staff.find((member) => member.id === staffId)?.name ?? 'Choose scout'}⌄</T>
                        </Pressable>
                        {staffPicker ? player.staff.map((member) => (
                          <PickerOption key={member.id} label={`${member.name} · Tier ${member.tier}`} selected={staffId === member.id}
                            onPress={() => { setStaffId(member.id); setStaffPicker(false); }} />
                        )) : null}
                      </>
                    ) : <Muted>No scouting staff available.</Muted>}
                    <T style={s.sectionTitle}>DURATION</T>
                    <Row>{[1, 2, 3, 4].map((hours) => (
                      <Pressable key={hours} accessibilityRole="radio" accessibilityState={{ checked: duration === hours }}
                        onPress={() => setDuration(hours)} style={[s.duration, duration === hours && s.durationOn]}>
                        <T style={duration === hours && { color: C.lime }}>{hours} {hours === 1 ? 'hour' : 'hours'}</T>
                      </Pressable>
                    ))}</Row>
                    <Button label={busy ? 'SCOUTING…' : 'START SCOUTING'} onPress={confirmScout} disabled={busy || !staffId} />
                  </Card>
                ) : null}
              </>
            ) : scoutingInProgress ? (
              <Card><T style={s.sectionTitle}>SCOUTING IN PROGRESS</T><Muted>The report will appear when scouting is complete.</Muted></Card>
            ) : (
              <Card>
                <T style={s.sectionTitle}>{listingType === 'FREE_AGENT' ? 'FREE AGENT' : 'TRANSFER LIST'}</T>
                <Muted>Wants at least {cr(player.minimumWageCr)} / day{listingType === 'FREE_AGENT' ? '' : ` · fee ${cr(player.askingFeeCr)}`}</Muted>
                <Button label="OPEN CONTRACT" onPress={onContract} />
              </Card>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

function ReportProfile({ report, onClose, onAction, busy }) {
  if (!report) return null;
  const entries = Object.entries(report.attributes);
  return (
    <Modal transparent visible animationType="slide" onRequestClose={onClose}>
      <View style={s.scrim}>
        <View style={s.modal}>
          <ScrollView contentContainerStyle={{ gap: 10 }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <View style={{ flex: 1 }}>
                <T style={s.modalTitle}>{report.name}</T>
                <Muted>{report.age} · {flag(report.countryCode)} · {POSITION[report.position] ?? report.position}</Muted>
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel="Close report" onPress={onClose} style={s.close}><T>×</T></Pressable>
            </Row>
            <Card>
              <T style={s.sectionTitle}>SCOUTING REPORT · {report.scoutedPercent}%</T>
              <Muted>Ability {range(report.ability)} · Potential {range(report.potential)}</Muted>
              <View style={s.attributeGrid}>
                {entries.map(([key, value]) => (
                  <View key={key} style={s.attribute}>
                    <Muted>{key.replace(/_/g, ' ').toUpperCase()}</Muted>
                    <T style={{ fontWeight: '700' }}>{range(value)}</T>
                  </View>
                ))}
              </View>
            </Card>
            <Button label={busy ? 'SAVING…' : 'SHORTLIST'} onPress={() => onAction(report.id, 'shortlist')} disabled={busy} />
            <Button label={busy ? 'SAVING…' : 'REJECT'} kind="quiet" onPress={() => onAction(report.id, 'reject')} disabled={busy} />
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

export default function Recruitment() {
  const { api, notify } = useApp();
  const data = useLoad('/recruitment', 30000);
  const [section, setSection] = useState('menu');
  const [playerType, setPlayerType] = useState('FREE_AGENT');
  const players = useLoad(`/recruitment/players?type=${playerType}`);
  const reports = useLoad('/recruitment/reports');
  const [databaseOpen, setDatabaseOpen] = useState(false);
  const [selectedPlayer, setSelectedPlayer] = useState(null);
  const [contract, setContract] = useState(null); // the player whose contract page is open
  const [selectedReport, setSelectedReport] = useState(null);
  const [reportBusy, setReportBusy] = useState(false);

  const afterAction = async (message) => {
    notify(message);
    await Promise.all([data.reload(), players.reload(), reports.reload()]);
  };

  const startScout = async (playerId, staffId, durationHours) => {
    try {
      await api('/recruitment/scouting', { body: { playerId, staffId, durationHours } });
      setSelectedPlayer(null);
      await afterAction('Scouting started.');
    } catch (error) {
      notify(errorText(error.code));
    }
  };

  // Throws on refusal, so the contract page stays open and shows why
  const signContract = async ({ years, wageCr, feeCr }) => {
    const playerId = contract.id;
    if (playerType !== 'FREE_AGENT') return api('/recruitment/offers', { body: { playerId, type: 'TRANSFER', feeCr, wageCr, years } });
    const agreement = await api('/recruitment/agreements', { body: { playerId, wageCr, years } });
    try {
      return await api(`/recruitment/agreements/${agreement.id}/complete`, { body: {} });
    } catch (error) {
      await api(`/recruitment/agreements/${agreement.id}/cancel`, { body: {} }).catch(() => {}); // nothing half-signed is left behind
      throw error;
    }
  };

  const updateReport = async (playerId, action) => {
    setReportBusy(true);
    try {
      await api(`/recruitment/reports/${playerId}/${action}`, { body: {} });
      setSelectedReport(null);
      await afterAction(action === 'shortlist' ? 'Player added to shortlist.' : 'Player removed from reports.');
    } catch (error) {
      notify(errorText(error.code));
    } finally {
      setReportBusy(false);
    }
  };

  const completeAgreement = async (id) => {
    try {
      await api(`/recruitment/agreements/${id}/complete`, { body: {} });
      await afterAction('Signing completed.');
    } catch (error) {
      notify(errorText(error.code));
    }
  };

  const cancelAgreement = async (id) => {
    try {
      await api(`/recruitment/agreements/${id}/cancel`, { method: 'POST', body: {} });
      await afterAction('Agreement cancelled.');
    } catch (error) {
      notify(errorText(error.code));
    }
  };

  const withdrawOffer = async (id) => {
    try {
      await api(`/recruitment/offers/${id}/withdraw`, { body: {} });
      await afterAction('Offer withdrawn.');
    } catch (error) {
      notify(errorText(error.code));
    }
  };

  const budget = data.data?.budget;
  const freeAgents = playerType === 'FREE_AGENT';
  const sectionTitle = SECTIONS.find(([id]) => id === section)?.[1];

  return (
    <View style={s.screen}>
      <Summary budget={budget} />
      {data.error ? <Card><Muted>{data.error}</Muted><Button label="TRY AGAIN" kind="quiet" onPress={data.reload} /></Card> : null}
      {budget && (budget.availableBalanceCr === 0 || budget.availableWageCr === 0) ? (
        <Muted style={s.budgetWarning}>Budget is fully committed. New signings and offers are blocked.</Muted>
      ) : null}
      <ScrollView style={{ flex: 1 }} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        {section === 'menu' ? (
          <Card style={{ gap: 0 }}>
            {SECTIONS.map(([id, title]) => {
              const offerCount = id === 'transfers' ? data.data?.offers.transfer.sent : undefined;
              const detail = id === 'players' ? 'Free agents and transfer list'
                : id === 'reports' ? 'Scouted players and shortlist'
                  : id === 'negotiations' ? `${data.data?.negotiations.length ?? 0} active talks`
                    : id === 'agreements' ? `${data.data?.provisionalAgreements.length ?? 0} pending deals`
                      : id === 'loans' ? 'Coming soon'
                    : id === 'transfers'
                      ? `Received ${data.data?.offers.transfer.received ?? 0} · Sent ${offerCount ?? 0}`
                        : id === 'history' ? 'Completed transfers and loans' : '';
              return <SectionRow key={id} title={title} detail={detail} onPress={() => {
                if (id === 'players') setDatabaseOpen(true);
                else setSection(id);
              }} />;
            })}
          </Card>
        ) : section === 'players' ? (
          <>
            <Row style={{ justifyContent: 'space-between' }}>
              <View><T style={s.heading}>{freeAgents ? 'Free Agents' : 'Transfer List'}</T><Muted>{players.data?.players.length ?? 0} players</Muted></View>
              <Pressable accessibilityRole="button" onPress={() => setSection('menu')} style={s.changeList}><T style={{ color: C.violetSoft }}>Change list</T></Pressable>
            </Row>
            {!players.data ? <Card><Muted>{players.error ?? 'Loading player database…'}</Muted></Card>
              : players.data.players.length
                ? players.data.players.map((player) => (
                  <PlayerCard key={player.id} player={player} onPress={() => setSelectedPlayer({ ...player, staff: data.data?.staff ?? [] })} />
                ))
                : <Card><Muted>No players are currently listed.</Muted></Card>}
          </>
        ) : section === 'reports' ? (
          <>
            <T style={s.heading}>Scouting reports</T>
            {reports.error ? <Card><Muted>{reports.error}</Muted><Button label="TRY AGAIN" kind="quiet" onPress={reports.reload} /></Card>
              : reports.data?.reports.length
              ? reports.data.reports.map((report) => (
                <Pressable key={report.id} onPress={() => setSelectedReport(report)}>
                  <Card style={s.playerCard}>
                    <View style={{ flex: 1 }}><T style={s.playerName}>{report.name}</T><Muted>{report.age} · {POSITION[report.position]}</Muted></View>
                    <Flag code={report.countryCode} />
                    <Muted>{report.status === 'SHORTLISTED' ? 'SHORTLIST' : `${report.scoutedPercent}%`}</Muted>
                  </Card>
                </Pressable>
              ))
                : <Card><Muted>No scouting reports yet.</Muted></Card>}
          </>
        ) : section === 'negotiations' ? (
          <>
            <T style={s.heading}>Negotiations</T>
            {data.data?.negotiations.length
              ? data.data.negotiations.map((offer) => (
                <Card key={offer.id}>
                  <T style={s.playerName}>{offer.name}</T>
                  <Muted>{offer.type} · Fee {cr(offer.feeCr)} · Wage {cr(offer.wageCr)}/day</Muted>
                  <Muted>Awaiting response</Muted>
                  <Button label="WITHDRAW OFFER" kind="quiet" onPress={() => withdrawOffer(offer.id)} />
                </Card>
              ))
              : <Card><Muted>No active contract talks.</Muted></Card>}
          </>
        ) : section === 'agreements' ? (
          <>
            <T style={s.heading}>Provisional agreements</T>
            {data.data?.provisionalAgreements.length
              ? data.data.provisionalAgreements.map((agreement) => (
                <Card key={agreement.id}>
                  <T style={s.playerName}>{agreement.name}</T>
                  <Muted>Signing fee {cr(agreement.feeCr)} · Wage {cr(agreement.wageCr)}/day</Muted>
                  <Button label="COMPLETE SIGNING" onPress={() => completeAgreement(agreement.id)}
                    disabled={!budget || budget.availableBalanceCr < Number(agreement.feeCr) || budget.availableWageCr < Number(agreement.wageCr)}
                    reason={!budget || budget.availableBalanceCr < Number(agreement.feeCr) ? 'Insufficient balance.' : budget.availableWageCr < Number(agreement.wageCr) ? 'Insufficient wage budget.' : null} />
                  <Button label="CANCEL AGREEMENT" kind="quiet" onPress={() => cancelAgreement(agreement.id)} />
                </Card>
              ))
              : <Card><Muted>No provisional deals awaiting completion.</Muted></Card>}
          </>
        ) : section === 'transfers' ? (
          <>
            <T style={s.heading}>Transfer offers</T>
            <Row style={s.offerCounters}>
              <Card style={s.counterCard}><Muted>RECEIVED OFFERS</Muted><T style={s.counterValue}>{data.data?.offers.transfer.received ?? 0}</T></Card>
              <Card style={s.counterCard}><Muted>SENT OFFERS</Muted><T style={s.counterValue}>{data.data?.offers.transfer.sent ?? 0}</T></Card>
            </Row>
            <Card><Muted>Sent transfer offers appear in Negotiations.</Muted></Card>
          </>
        ) : section === 'loans' ? (
          <>
            <T style={s.heading}>Loans</T>
            <Card><Muted>Loan transfers are coming soon.</Muted></Card>
          </>
        ) : (
          <>
            <T style={s.heading}>History</T>
            {data.data?.history.length
              ? data.data.history.map((item, index) => (
                <Card key={`${item.playerName}-${index}`}><T style={s.playerName}>{item.playerName}</T><Muted>{item.type} · {cr(item.feeCr)} fee · {cr(item.wageCr)}/day</Muted><Muted>{new Date(item.completedAt).toLocaleDateString()}</Muted></Card>
              ))
              : <Card><Muted>No completed transfers or loans.</Muted></Card>}
          </>
        )}
      </ScrollView>

      <Modal transparent visible={databaseOpen} animationType="fade" onRequestClose={() => setDatabaseOpen(false)}>
        <View style={s.scrim}>
          <Card style={s.databaseModal}>
            <T style={s.modalTitle}>Player database</T>
            <Pressable accessibilityRole="button" onPress={() => { setPlayerType('FREE_AGENT'); setSection('players'); setDatabaseOpen(false); }} style={s.databaseChoice}>
              <T style={s.sectionTitle}>Free Agents</T><Muted>Available without a transfer fee</Muted>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={() => { setPlayerType('TRANSFER_LIST'); setSection('players'); setDatabaseOpen(false); }} style={s.databaseChoice}>
              <T style={s.sectionTitle}>Transfer List</T><Muted>Players available from other clubs</Muted>
            </Pressable>
          </Card>
        </View>
      </Modal>

      {selectedPlayer ? (
        <PlayerProfile player={selectedPlayer} listingType={playerType} onClose={() => setSelectedPlayer(null)}
          onScout={startScout} onContract={() => { setContract(selectedPlayer); setSelectedPlayer(null); }} />
      ) : null}
      {contract ? (
        <SigningContract player={contract} transfer={playerType !== 'FREE_AGENT'} budget={budget} onSign={signContract}
          onClose={(signed) => { setContract(null); if (signed) afterAction(playerType === 'FREE_AGENT' ? 'Player signed.' : 'Deal sent. See History or Negotiations.'); }} />
      ) : null}
      <ReportProfile report={selectedReport} onClose={() => setSelectedReport(null)} onAction={updateReport} busy={reportBusy} />
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.black, paddingHorizontal: 16, paddingTop: 10 },
  summaryRow: { alignItems: 'stretch', marginBottom: 8 },
  summaryCard: { flex: 1, minHeight: 74, padding: 9, justifyContent: 'center', gap: 3 },
  summaryValue: { color: C.lime, fontSize: 15, fontWeight: '700' },
  budgetWarning: { color: C.redSoft, paddingBottom: 6 },
  content: { gap: 9, paddingBottom: 14 },
  sectionRow: { minHeight: 56, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 3, borderBottomWidth: 1, borderBottomColor: C.border },
  sectionTitle: { color: C.white, fontSize: 14, fontWeight: '700' },
  chevron: { color: C.muted, fontSize: 21, paddingHorizontal: 7 },
  heading: { color: C.white, fontSize: 18, fontWeight: '700' },
  changeList: { padding: 8 },
  playerCard: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10 },
  playerMain: { flex: 1, minWidth: 0 },
  playerName: { color: C.white, fontSize: 14, fontWeight: '700' },
  badge: { borderColor: C.border, borderWidth: 1, borderRadius: 999, paddingVertical: 4, paddingHorizontal: 6 },
  scoutedBadge: { borderColor: C.violet },
  badgeText: { color: C.violetSoft, fontSize: 9, fontWeight: '700' },
  offerCounters: { alignItems: 'stretch' },
  counterCard: { flex: 1, alignItems: 'center', padding: 12 },
  counterValue: { color: C.lime, fontSize: 22, fontWeight: '700' },
  scrim: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.76)' },
  modal: { maxHeight: '88%', padding: 16, borderTopLeftRadius: 18, borderTopRightRadius: 18, backgroundColor: C.black, borderWidth: 1, borderColor: C.border },
  modalTitle: { color: C.white, fontSize: 19, fontWeight: '700' },
  close: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: C.charcoal },
  databaseModal: { margin: 20, marginBottom: 'auto', marginTop: 'auto', gap: 10, borderColor: C.violet },
  databaseChoice: { minHeight: 64, padding: 10, justifyContent: 'center', borderRadius: 10, backgroundColor: C.black, borderWidth: 1, borderColor: C.border, gap: 4 },
  option: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 10, borderRadius: 8, backgroundColor: C.black, borderWidth: 1, borderColor: C.border },
  optionOn: { borderColor: C.lime },
  dropdown: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 10, backgroundColor: C.black, borderColor: C.border, borderWidth: 1 },
  duration: { minHeight: 42, flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 9, borderColor: C.border, borderWidth: 1, backgroundColor: C.black },
  durationOn: { borderColor: C.lime, backgroundColor: C.charcoal },
  attributeGrid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 8 },
  attribute: { width: '50%', gap: 3 },
});
