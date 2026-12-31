import { useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useApp, useLoad } from '../context';
import { errorText, num } from '../format';
import { ROLES, ROLE_HELP, ROLE_TEXT, YOUNG, agentFeed, inRole, roleCounts } from '../market';
import { C } from '../theme';
import { Button, Card, Muted, Row, T } from '../ui';
import Face from './Face';
import { SigningContract } from './ContractSheet';
import Auctions from './Auctions';
import Loans from './Loans';
import { Segments } from './TacticVisuals';

const SECTIONS = [
  ['players', 'Player market'],
  ['auctions', 'Auctions'],
  ['reports', 'Scouting reports'],
  ['negotiations', 'Negotiations'],
  ['agreements', 'Provisional agreements'],
  ['transfers', 'Transfer offers'],
  ['loans', 'Loans'],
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

const ROLE_COLOR = { STAR: C.lime, IMPORTANT: '#FACC15', SQUAD: C.muted };

function Price({ player }) {
  const fee = player.listingType === 'TRANSFER_LIST';
  return (
    <T style={{ fontSize: 12, color: C.muted }}>
      {fee && player.askingFeeCr < player.fullFeeCr ? <T style={{ fontSize: 12, color: C.muted, textDecorationLine: 'line-through' }}>{num(player.fullFeeCr)}</T> : null}
      {fee ? ` ${cr(player.askingFeeCr)} fee` : 'Free agent'} · {num(player.minimumWageCr)}/day
    </T>
  );
}

const buyWord = (player) => (player.listingType === 'FREE_AGENT' ? 'SIGN FREE' : `BUY · ${num(player.askingFeeCr)} CR`);

function PlayerCard({ player, onPress, onBuy }) {
  const scouting = player.scoutStatus === 'SCOUTING';
  const scouted = ['SCOUTED', 'SHORTLISTED'].includes(player.scoutStatus);
  return (
    <Card style={[s.playerCard, { flexDirection: 'column', alignItems: 'stretch' }]}>
      <Pressable accessibilityRole="button" onPress={onPress} style={s.playerTop}>
        <View style={{ alignItems: 'center', gap: 2 }}><Face id={player.id} size={42} /><T style={{ fontSize: 11, fontWeight: '800' }}>{player.position}</T></View>
        <View style={s.playerMain}>
          <Row style={{ gap: 6 }}><T style={[s.playerName, { flexShrink: 1 }]} numberOfLines={1}>{player.name}</T><Flag code={player.countryCode} /></Row>
          <Price player={player} />
          <Muted>Age {player.age}{player.age <= YOUNG ? ' · young talent' : ''} · {scouting ? 'scouting now' : scouted ? `${player.scoutedPercent ?? 0}% scouted` : 'not scouted'}</Muted>
        </View>
        <View style={{ alignItems: 'flex-end', gap: 4 }}>
          <T style={{ fontSize: 11, fontWeight: '800', color: ROLE_COLOR[player.squadRole] }}>{ROLE_TEXT[player.squadRole]}</T>
          {player.ovr ? <T style={{ fontWeight: '800', fontSize: 16 }}>{player.ovr}</T> : null}
          {player.academy ? <T style={{ fontSize: 10, fontWeight: '700', color: C.lime }}>YOUR ACADEMY</T> : null}
          {player.agentDeal ? <T style={{ fontSize: 10, fontWeight: '700', color: C.violetSoft }}>AGENT DEAL</T> : null}
        </View>
      </Pressable>
      <Row style={{ gap: 8 }}>
        <Pressable accessibilityRole="button" accessibilityLabel={`${player.scoutStatus === 'NOT_SCOUTED' ? 'Scout' : 'See'} ${player.name}`} onPress={onPress} style={s.cardButton}><T style={{ fontWeight: '700', fontSize: 13 }}>{player.scoutStatus === 'NOT_SCOUTED' ? 'SCOUT' : 'DETAILS'}</T></Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={`Buy ${player.name}`} onPress={onBuy} style={[s.cardButton, s.buy]}><T style={{ fontWeight: '900', fontSize: 13, color: C.black }}>{buyWord(player)}</T></Pressable>
      </Row>
    </Card>
  );
}

// Players whose agents are looking for a move today; the discount is real and ends at midnight UTC
function AgentFeed({ players, onPick }) {
  const feed = agentFeed(players);
  if (!feed.length) return null;
  return (
    <View style={{ gap: 6 }}>
      <T style={s.sectionTitle}>Agents calling today</T>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <Row style={{ alignItems: 'stretch' }}>
          {feed.map((p) => (
            <Pressable key={p.id} accessibilityRole="button" onPress={() => onPick(p)} style={s.agent}>
              <Row style={{ alignItems: 'flex-start' }}><Face id={p.id} size={38} /><T style={{ fontSize: 13, flex: 1 }}>“{p.name} wants a new club. Special price, only today.”</T></Row>
              <T style={{ fontSize: 12, fontWeight: '700' }}>{p.position} · <T style={{ fontSize: 12, fontWeight: '800', color: ROLE_COLOR[p.squadRole] }}>{ROLE_TEXT[p.squadRole]}</T></T>
              <Price player={p} />
            </Pressable>
          ))}
        </Row>
      </ScrollView>
    </View>
  );
}

const PAGE = 20;
const SOURCES = [['ALL', 'All'], ['FREE_AGENT', 'Free'], ['TRANSFER_LIST', 'Transfer'], ['YOUNG', 'Young'], ['ACADEMY', 'Academy']];

// What kind of player you need first, then who is on the market
function Market({ players, source, position, onSource, onPosition, onPick, onBuy, onBack }) {
  const [role, setRole] = useState('ALL');
  const [shown, setShown] = useState(PAGE);
  const list = (players.data?.players ?? []).filter((p) => (!position || p.position === position) && (source === 'YOUNG' ? p.age <= YOUNG : source === 'ACADEMY' ? p.academy : source === 'ALL' || p.listingType === source));
  const counts = roleCounts(list);
  const found = inRole(list, role);
  const choose = (change) => (value) => { setShown(PAGE); change(value); };
  return (
    <>
      <Row style={{ justifyContent: 'space-between' }}>
        <T style={s.heading}>{position ? `Market · ${position}` : 'Player market'}</T>
        <Pressable accessibilityRole="button" onPress={onBack} style={s.changeList}><T style={{ color: C.violetSoft }}>Menu</T></Pressable>
      </Row>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <Row style={{ gap: 6 }}>
          {[null, 'GK', 'CB', 'FB', 'DM', 'CM', 'AM', 'W', 'ST'].map((id) => (
            <Pressable key={id ?? 'ANY'} accessibilityRole="radio" accessibilityState={{ checked: id === position }} onPress={() => choose(onPosition)(id)}
              style={[s.chip, id === position && s.chipOn]}><T style={{ fontWeight: '700', fontSize: 12 }}>{id ?? 'ANY'}</T></Pressable>
          ))}
        </Row>
      </ScrollView>
      <Segments value={role} onChange={choose(setRole)} options={ROLES.map(([id, label]) => [id, `${label}\n${counts[id]}`])} />
      <Muted>{ROLE_HELP[role]}</Muted>
      <Segments value={source} onChange={choose(onSource)} options={SOURCES} />
      {!players.data ? <Card><Muted>{players.error ?? 'Loading players…'}</Muted></Card>
        : !found.length ? <Card><Muted>Nobody like that is on the market now. Try another choice.</Muted></Card>
          : found.slice(0, shown).map((player) => <PlayerCard key={player.id} player={player} onPress={() => onPick(player)} onBuy={() => onBuy(player)} />)}
      {found.length > shown ? <Button label={`SHOW MORE (${found.length - shown})`} kind="quiet" onPress={() => setShown(shown + PAGE)} /> : null}
    </>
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

function PlayerProfile({ player, onClose, onScout, onContract }) {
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
              <Face id={player.id} size={56} />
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

            <Button label={buyWord(player)} onPress={onContract} />
            <Muted>Wants at least {cr(player.minimumWageCr)} a day.{unscouted ? ' You can buy him now, or scout him first to see how good he is.' : ''}</Muted>

            {unscouted ? (
              <>
                <Button label={scouting ? 'CLOSE SCOUTING OPTIONS' : 'SCOUT THIS PLAYER'} kind="quiet" onPress={() => setScouting(!scouting)} />
                {scouting ? (
                  <Card>
                    <T style={s.sectionTitle}>SCOUTING STAFF</T>
                    {player.staff?.length ? (
                      <>
                        <Pressable accessibilityRole="button" onPress={() => setStaffPicker(!staffPicker)} style={s.dropdown}>
                          <T>{player.staff.find((member) => member.id === staffId)?.name ?? 'Choose scout'}  ⌄</T>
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
            ) : null}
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

export default function Recruitment({ position: wanted = null, section: opened = 'menu' }) {
  const { api, notify } = useApp();
  const data = useLoad('/recruitment', 30000);
  const [section, setSection] = useState(wanted ? 'players' : opened);
  const [position, setPosition] = useState(wanted);
  const [playerType, setPlayerType] = useState('ALL');
  const players = useLoad(`/recruitment/players?type=${['YOUNG', 'ACADEMY'].includes(playerType) ? 'ALL' : playerType}${position ? `&position=${position}` : ''}`);
  const market = useLoad('/recruitment/players?type=TRANSFER_LIST'); // for the agents
  const pick = (player) => setSelectedPlayer({ ...player, staff: data.data?.staff ?? [], seesFairValue: !!market.data?.seesFairValue });
  const reports = useLoad('/recruitment/reports');
  const [selectedPlayer, setSelectedPlayer] = useState(null);
  const waiting = useRef(false); // the seller still has to answer
  const [contract, setContract] = useState(null); // the player whose contract page is open
  const [selectedReport, setSelectedReport] = useState(null);
  const [reportBusy, setReportBusy] = useState(false);

  const afterAction = async (message) => {
    notify(message);
    await Promise.all([data.reload(), players.reload(), market.reload(), reports.reload()]);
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
  const signContract = async ({ years, wageCr, feeCr, clause }) => {
    const playerId = contract.id;
    waiting.current = false;
    if (contract.listingType !== 'FREE_AGENT') {
      const offer = await api('/recruitment/offers', { body: { playerId, type: 'TRANSFER', feeCr, wageCr, years, clause } });
      waiting.current = offer.status !== 'ACCEPTED';
      return offer;
    }
    const agreement = await api('/recruitment/agreements', { body: { playerId, wageCr, years, clause } });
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
  const sectionTitle = SECTIONS.find(([id]) => id === section)?.[1];

  return (
    <View style={s.screen}>
      <Summary budget={budget} />
      {data.error ? <Card><Muted>{data.error}</Muted><Button label="TRY AGAIN" kind="quiet" onPress={data.reload} /></Card> : null}
      {budget && (budget.availableBalanceCr === 0 || budget.availableWageCr === 0) ? (
        <Muted style={s.budgetWarning}>Budget is fully committed. New signings and offers are blocked.</Muted>
      ) : null}
      <ScrollView style={{ flex: 1 }} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        {section === 'menu' ? <AgentFeed players={market.data?.players ?? []} onPick={pick} /> : null}
        {section === 'menu' ? (
          <Card style={{ gap: 0 }}>
            {SECTIONS.map(([id, title]) => {
              const offerCount = id === 'transfers' ? data.data?.offers.transfer.sent : undefined;
              const detail = id === 'players' ? 'Buy at once, or scout first'
                : id === 'auctions' ? 'Bid against other clubs, and sell for your own price'
                : id === 'reports' ? 'Scouted players and shortlist'
                  : id === 'negotiations' ? `${data.data?.negotiations.length ?? 0} active talks`
                    : id === 'agreements' ? `${data.data?.provisionalAgreements.length ?? 0} pending deals`
                      : id === 'loans' ? 'Borrow a player, or lend one out to play'
                    : id === 'transfers'
                      ? `Received ${data.data?.offers.transfer.received ?? 0} · Sent ${offerCount ?? 0}`
                        : id === 'history' ? 'Completed transfers and loans' : '';
              return <SectionRow key={id} title={title} detail={detail} onPress={() => setSection(id)} />;
            })}
          </Card>
        ) : section === 'players' ? (
          <Market key={section} players={players} source={playerType} position={position} onSource={setPlayerType} onPosition={setPosition}
            onPick={pick} onBuy={(player) => setContract({ ...player, seesFairValue: !!market.data?.seesFairValue })} onBack={() => setSection('menu')} />
        ) : section === 'auctions' ? (
          <Auctions onChanged={data.reload} onBack={() => setSection('menu')} />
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
          <Loans budget={budget} onChanged={(message) => afterAction(message)} onBack={() => setSection('menu')} />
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

      {selectedPlayer ? (
        <PlayerProfile player={selectedPlayer} onClose={() => setSelectedPlayer(null)}
          onScout={startScout} onContract={() => { setContract(selectedPlayer); setSelectedPlayer(null); }} />
      ) : null}
      {contract ? (
        <SigningContract player={contract} transfer={contract.listingType !== 'FREE_AGENT'} budget={budget} onSign={signContract}
          onClose={(signed) => { const { name } = contract; setContract(null); if (signed) afterAction(waiting.current ? 'Offer sent. See Negotiations.' : `${name} is in your squad now.`); }} />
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
  playerTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cardButton: { flex: 1, minHeight: 40, borderRadius: 9, borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center' },
  buy: { flex: 1.6, backgroundColor: C.lime, borderColor: C.lime },
  playerMain: { flex: 1, minWidth: 0 },
  playerName: { color: C.white, fontSize: 14, fontWeight: '700' },
  offerCounters: { alignItems: 'stretch' },
  counterCard: { flex: 1, alignItems: 'center', padding: 12 },
  counterValue: { color: C.lime, fontSize: 22, fontWeight: '700' },
  scrim: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.76)' },
  modal: { maxHeight: '88%', padding: 16, borderTopLeftRadius: 18, borderTopRightRadius: 18, backgroundColor: C.black, borderWidth: 1, borderColor: C.border },
  modalTitle: { color: C.white, fontSize: 19, fontWeight: '700' },
  close: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: C.charcoal },
  chip: { minWidth: 44, minHeight: 40, paddingHorizontal: 10, borderRadius: 999, borderWidth: 1, borderColor: C.border, backgroundColor: C.charcoal, alignItems: 'center', justifyContent: 'center' },
  chipOn: { borderColor: C.lime, backgroundColor: C.violet },
  agent: { width: 230, padding: 12, gap: 6, borderRadius: 14, backgroundColor: C.charcoal, borderWidth: 1, borderColor: C.violet },
  option: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 10, borderRadius: 8, backgroundColor: C.black, borderWidth: 1, borderColor: C.border },
  optionOn: { borderColor: C.lime },
  dropdown: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 10, backgroundColor: C.black, borderColor: C.border, borderWidth: 1 },
  duration: { minHeight: 42, flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 9, borderColor: C.border, borderWidth: 1, backgroundColor: C.black },
  durationOn: { borderColor: C.lime, backgroundColor: C.charcoal },
  attributeGrid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 8 },
  attribute: { width: '50%', gap: 3 },
});
