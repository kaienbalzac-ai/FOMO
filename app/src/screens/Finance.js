import { useState } from 'react';
import { View } from 'react-native';
import { useLoad } from '../context';
import { num, when } from '../format';
import { C } from '../theme';
import SeasonReport from './SeasonReport';
import { Card, Empty, Muted, Row, Screen, T, Tabs, Title, Waiting } from '../ui';

const LABELS = {
  STARTER_KIT: 'Club starter funds',
  MATCH_RESULT: 'Match reward',
  TICKETS: 'Ticket income',
  JERSEYS: 'Jersey sales',
  TV: 'Television money',
  PLAYER_BONUS: 'Bonuses to players',
  DAILY_CUP: 'Daily cup prize',
  RANKED: 'Ranked matches',
  WORLD_CUP: 'World Cup prize',
  SPONSOR_MATCH: 'Sponsors, per match',
  CUP_PRIZE: 'Cup prize',
  ULC_PRIZE: 'Tournament prize',
  DAILY_TRACK: 'Daily mission reward',
  RECRUITMENT_SIGNING: 'Player signing',
  LOAN_FEE: 'Loan fee',
  PLAYER_SALE: 'Player sold',
  AUCTION_BID: 'Auction bids',
  BOT_TRANSFER_OUT: 'Player bought',
  RANK_PRIZE: 'League prize money',
  BOARD_BONUS: 'Board goals bonus',
  SHOP_PURCHASE: 'Shop purchase',
  STADIUM_UPGRADE: 'Stadium upgrade',
  SPONSOR_SIGNING: 'Sponsor signing bonus',
  SPONSOR_MISSION: 'Sponsorship mission reward',
  PLAYER_WAGES: 'Player wages',
  XP_OVERFLOW: 'XP conversion',
  ADMIN_GRANT: 'Club grant',
  ADMIN_FUND_INJECTION: 'Club funds',
};
const reasonLabel = (value) => LABELS[value] ?? value.replaceAll('_', ' ').toLowerCase()
  .replace(/\b\w/g, (letter) => letter.toUpperCase());

function ActivityChart({ days, values, valueKey, height = 104 }) {
  const maximum = Math.max(1, ...values.map((day) => Math.abs(day[valueKey] ?? 0)));
  return (
    <Row style={{ height: height + 24, justifyContent: 'space-between', alignItems: 'flex-end', gap: 4 }}>
      {days.map((day, index) => {
        const amount = values[index]?.[valueKey] ?? 0;
        const barHeight = Math.max(amount ? 6 : 2, Math.abs(amount) / maximum * height);
        return (
          <View key={day.date} style={{ flex: 1, height: height + 24, alignItems: 'center', justifyContent: 'flex-end', gap: 4 }}>
            <View accessibilityLabel={`${day.date}: ${num(amount)} CR`}
              style={{ width: '72%', height: barHeight, minHeight: 2, borderRadius: 4,
                backgroundColor: amount < 0 ? C.red : C.lime }} />
            <Muted>{day.label}</Muted>
          </View>
        );
      })}
    </Row>
  );
}

function Breakdown({ title, items, positive }) {
  return (
    <Card>
      <T style={{ fontWeight: '700' }}>{title}</T>
      {items.length ? items.map((item) => (
        <Row key={item.reason} style={{ justifyContent: 'space-between' }}>
          <Muted style={{ flex: 1 }}>{reasonLabel(item.reason)}</Muted>
          <T style={{ color: positive ? C.lime : C.redSoft }}>
            {positive ? '+' : '−'}{num(item.amountCr)} CR
          </T>
        </Row>
      )) : <Muted>No activity in the last 7 days.</Muted>}
    </Card>
  );
}

export default function Finance() {
  const finance = useLoad('/finance');
  const [tab, setTab] = useState('overview');

  if (!finance.data) return <Screen><Waiting {...finance} /></Screen>;
  const data = finance.data;
  return (
    <Screen>
      <Tabs value={tab} onChange={setTab} items={[
        ['overview', 'OVERVIEW'], ['analytics', 'ANALYTICS'], ['history', 'HISTORY'], ['season', 'SEASONS'],
      ]} />

      {tab === 'season' ? <SeasonReport label={reasonLabel} /> : null}
      {tab === 'overview' ? (
        <>
          <Card style={{ alignItems: 'center', borderColor: C.violet }}>
            <Muted>OVERALL BALANCE</Muted>
            <T style={{ color: C.lime, fontSize: 32, fontWeight: '800' }}>{num(data.balanceCr)} CR</T>
            <Muted>{num(data.dailyWageCr)} CR /day · current player wages</Muted>
          </Card>
          <Card>
            <Row style={{ justifyContent: 'space-between' }}>
              <T style={{ fontWeight: '700' }}>7-DAY CASH ACTIVITY</T>
              <Muted>Net transactions</Muted>
            </Row>
            <ActivityChart days={data.days} values={data.days} valueKey="activityCr" />
          </Card>
          <Card>
            <T style={{ fontWeight: '700' }}>CURRENT PLAYER WAGES</T>
            <Row style={{ justifyContent: 'space-between' }}><Muted>Next payday</Muted><T style={{ fontWeight: '700' }}>{when(data.nextPaydayUtc)}</T></Row>
            <Row style={{ justifyContent: 'space-between' }}><Muted>Built up so far</Muted><T style={{ fontWeight: '700', color: data.wagesOwedCr > data.balanceCr ? C.redSoft : C.white }}>{num(data.wagesOwedCr)} CR</T></Row>
            <Muted>Wages build up every day and are paid once a week. If you cannot pay, your players lose morale.</Muted>
            {data.wageCommitments.slice(0, 5).map((player) => (
              <Row key={player.id} style={{ justifyContent: 'space-between' }}>
                <Muted>{player.name}</Muted><T>{num(player.wageCr)} CR/day</T>
              </Row>
            ))}
            {data.wageCommitments.length > 5 ? <Muted>And {data.wageCommitments.length - 5} more players</Muted> : null}
          </Card>
        </>
      ) : null}

      {tab === 'analytics' ? (
        <>
          <Card style={{ borderColor: C.violet }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <T style={{ fontWeight: '700' }}>LAST 7 DAYS</T><Muted>Money in and out</Muted>
            </Row>
            <ActivityChart days={data.days} values={data.analytics.dailyNet} valueKey="amountCr" height={82} />
          </Card>
          <Breakdown title="INCOME" items={data.analytics.income} positive />
          <Breakdown title="EXPENSES" items={data.analytics.expenses} />
        </>
      ) : null}

      {tab === 'history' ? (
        <>
          <Title>Transactions</Title>
          {data.history.length ? data.history.map((item) => (
            <Card key={`${item.createdAt}-${item.reason}-${item.amount}`} style={{ paddingVertical: 10 }}>
              <Row style={{ justifyContent: 'space-between' }}>
                <View style={{ flex: 1 }}>
                  <T style={{ fontWeight: '600' }}>{reasonLabel(item.reason)}</T>
                  <Muted>{new Date(item.createdAt).toLocaleString()}</Muted>
                </View>
                <T style={{ color: item.amount >= 0 ? C.lime : C.redSoft, fontWeight: '700' }}>
                  {item.amount >= 0 ? '+' : '−'}{num(Math.abs(item.amount))} CR
                </T>
              </Row>
            </Card>
          )) : <Empty>No club transactions yet.</Empty>}
          <Card>
            <T style={{ fontWeight: '700' }}>PLAYER WAGE COMMITMENTS</T>
            <Muted>What each player costs you a day.</Muted>
            {data.wageCommitments.map((player) => (
              <Row key={player.id} style={{ justifyContent: 'space-between' }}>
                <Muted>{player.name}</Muted><T>−{num(player.wageCr)} CR/day</T>
              </Row>
            ))}
          </Card>
        </>
      ) : null}
    </Screen>
  );
}
