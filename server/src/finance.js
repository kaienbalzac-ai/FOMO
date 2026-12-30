'use strict';

const DAY_MS = 24 * 60 * 60 * 1000;
const asNumber = (value) => Number(value ?? 0);
const { HttpError } = require('./db');
const { nextPayday } = require('./wages');

function utcDay(date) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function dayKey(date) {
  return date.toISOString().slice(0, 10);
}

async function getFinance(db, userId, now = new Date()) {
  const club = (await db.query(
    `SELECT c.id, c.club_balance_cash AS balance, c.wages_owed_cr AS owed, COALESCE(sum(p.wage_cr), 0) AS daily_wage
       FROM clubs c LEFT JOIN players p ON p.club_id=c.id
      WHERE c.user_id=$1 GROUP BY c.id`, [userId])).rows[0];
  if (!club) throw new HttpError(404, 'CLUB_NOT_FOUND');

  const today = utcDay(now);
  const firstDay = new Date(today.getTime() - 6 * DAY_MS);
  const nextDay = new Date(today.getTime() + DAY_MS);
  const [ledger, history, wages] = await Promise.all([
    db.query(
      `SELECT amount, reason, created_at_utc AS "createdAt"
         FROM cr_ledger WHERE club_id=$1 AND created_at_utc >= $2 AND created_at_utc < $3
        ORDER BY created_at_utc`, [club.id, firstDay, nextDay]),
    db.query(
      `SELECT amount, reason, created_at_utc AS "createdAt"
         FROM cr_ledger WHERE club_id=$1 ORDER BY created_at_utc DESC, id DESC LIMIT 100`, [club.id]),
    db.query(
      `SELECT p.id, p.name, p.wage_cr AS "wageCr"
         FROM players p WHERE p.club_id=$1 AND p.wage_cr > 0 ORDER BY p.name`, [club.id]),
  ]);

  const amountsByDay = new Map();
  const reasons = new Map();
  for (const entry of ledger.rows) {
    const key = dayKey(new Date(entry.createdAt));
    amountsByDay.set(key, (amountsByDay.get(key) ?? 0) + asNumber(entry.amount));
    const bucket = asNumber(entry.amount) >= 0 ? 'income' : 'expenses';
    const reason = entry.reason;
    const detail = reasons.get(`${bucket}:${reason}`) ?? { reason, amountCr: 0 };
    detail.amountCr += Math.abs(asNumber(entry.amount));
    reasons.set(`${bucket}:${reason}`, detail);
  }

  // A bid that came back was never spent
  const bid = reasons.get('expenses:AUCTION_BID'), back = reasons.get('income:AUCTION_BID');
  if (bid && back) {
    const same = Math.min(bid.amountCr, back.amountCr);
    for (const [side, item] of [['expenses', bid], ['income', back]]) { item.amountCr -= same; if (!item.amountCr) reasons.delete(`${side}:AUCTION_BID`); }
  }

  const dailyWageCr = asNumber(club.daily_wage);
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(firstDay.getTime() + index * DAY_MS);
    const key = dayKey(date);
    const activityCr = amountsByDay.get(key) ?? 0;
    const futureLedgerActivity = [...amountsByDay.entries()]
      .filter(([day]) => day > key)
      .reduce((sum, [, amount]) => sum + amount, 0);
    return {
      date: key,
      label: date.toLocaleDateString('en', { timeZone: 'UTC', weekday: 'narrow' }),
      activityCr,
      balanceCr: asNumber(club.balance) - futureLedgerActivity,
    };
  });

  const grouped = { income: [], expenses: [] };
  for (const [key, value] of reasons) {
    const [bucket] = key.split(':');
    grouped[bucket].push(value);
  }

  return {
    balanceCr: asNumber(club.balance),
    dailyWageCr,
    wagesOwedCr: asNumber(club.owed),
    nextPaydayUtc: nextPayday(now).toISOString(),
    wageCommitments: wages.rows.map((row) => ({ ...row, wageCr: asNumber(row.wageCr) })),
    days,
    analytics: {
      income: grouped.income,
      expenses: grouped.expenses,
      dailyNet: days.map(({ date, activityCr }) => ({ date, amountCr: activityCr })),
    },
    history: history.rows.map((row) => ({
      ...row,
      amount: asNumber(row.amount),
      reason: row.reason,
      createdAt: new Date(row.createdAt).toISOString(),
    })),
  };
}

module.exports = { getFinance };
