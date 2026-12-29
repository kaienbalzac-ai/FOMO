'use strict';
// Match CR, XP, ticket income and LoC Cup prizes. Human clubs only. Runs in the finishing transaction.
const { config } = require('../../shared/rules');
const { creditClub, awardXp } = require('./progression');
const { cupDay } = require('./schedule');

const ticketPrice = (divisionId) => config.pyramid.divisions.find((d) => d.id === divisionId).ticketCr;

async function gate(db, club) {
  const { rows } = await db.query('SELECT COALESCE(SUM(capacity),0)::int AS capacity FROM stadium_stands WHERE user_id=$1', [club.user_id]);
  const capacity = rows[0].capacity || config.stadium.levels[0].capacity; // bot clubs have the starter stadium
  const t = config.ticketing;
  const attendance = Math.round(capacity * Math.min(1, t.baseFillRate + Number(club.fans) * t.extraFillPerFan));
  return { attendance, cr: attendance * ticketPrice(club.current_division) };
}

async function cupStage(db, f) {
  const n = (await db.query('SELECT count(*)::int AS n FROM league_entries WHERE season_id=$1 AND continent=$2',
    [f.season_id, f.continent])).rows[0].n;
  const rounds = Math.ceil(Math.log2(n));
  if (f.matchday === cupDay(rounds, rounds)) return 'final';
  return rounds > 1 && f.matchday === cupDay(rounds - 1, rounds) ? 'semiFinal' : 'earlier';
}

async function payRewards(db, f, result) {
  const sides = { home: f.home_club_id, away: f.away_club_id };
  const clubs = {};
  for (const [side, id] of Object.entries(sides)) {
    clubs[side] = (await db.query('SELECT id, user_id, fans, current_division FROM clubs WHERE id=$1', [id])).rows[0];
  }
  const stage = f.competition === 'LOC_CUP' ? await cupStage(db, f) : null;
  const homeGate = await gate(db, clubs.home);

  for (const [side, club] of Object.entries(clubs)) {
    if (!club.user_id) continue;
    const outcome = !result.winner ? 'draw' : result.winner === side ? 'win' : 'loss';
    let matchCr = 0, prizeCr = 0, xp = 0, ticketCr = side === 'home' ? homeGate.cr : 0;
    if (f.competition === 'LEAGUE') {
      matchCr = config.pyramid.divisions.find((d) => d.id === f.division).matchCr[outcome];
      xp = config.xp.match[{ win: 'leagueWin', draw: 'leagueDraw', loss: 'leagueLoss' }[outcome]];
    } else if (f.competition === 'LOC_CUP') {
      xp = config.xp.match.locPerRound;
      const prizes = config.locCup.prizesCr;
      if (stage === 'final') {
        prizeCr = outcome === 'win' ? prizes.winner : prizes.runnerUp;
        ticketCr = Math.round(homeGate.cr * config.ticketing.cupFinalSplit); // neutral: shared gate
      } else if (stage === 'semiFinal' && outcome === 'loss') prizeCr = prizes.semiFinal;
    } else if (f.competition === 'ULC') {
      const prizes = config.ulc.prizesCr;
      if (outcome === 'win') xp = config.xp.match.ulcWin;
      if (f.stage === 'FINAL') {
        prizeCr = outcome === 'win' ? prizes.winner : prizes.runnerUp;
        ticketCr = Math.round(homeGate.cr * config.ticketing.cupFinalSplit);
      } else if (f.stage !== 'GROUP' && outcome === 'loss') {
        prizeCr = { SF: prizes.semiFinal, QF: prizes.quarterFinal, R16: prizes.groupExit }[f.stage];
      }
    }
    const attendance = ticketCr ? homeGate.attendance : 0;
    await db.query(
      `INSERT INTO match_rewards(fixture_id, club_id, match_cr, ticket_cr, prize_cr, xp, attendance)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`, [f.id, club.id, matchCr, ticketCr, prizeCr, xp, attendance]);
    await creditClub(db, club.user_id, matchCr, 'MATCH_RESULT');
    await creditClub(db, club.user_id, ticketCr, 'TICKETS');
    await creditClub(db, club.user_id, prizeCr, f.competition === 'ULC' ? 'ULC_PRIZE' : 'CUP_PRIZE');
    if (xp) await awardXp(db, club.user_id, xp, 'MATCH');
  }
}

module.exports = { payRewards, cupStage, gate };
