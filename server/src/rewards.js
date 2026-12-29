'use strict';
// Match CR, XP, ticket income and LoC Cup prizes. Human clubs only. Runs in the finishing transaction.
const { config } = require('../../shared/rules');
const { creditClub, awardXp } = require('./progression');
const { cupDay } = require('./schedule');
const { fansGained } = require('../../shared/reputation');
const { loadStanding, gateOf, jerseysOf, activeSponsors, perk, addPrestige } = require('./reputation');
const { headToHead } = require('./rivals');

const PRESTIGE = config.reputation.prestige;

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
    clubs[side] = await loadStanding(db, id);
  }
  const stage = f.competition === 'LOC_CUP' ? await cupStage(db, f) : null;
  const homeGate = gateOf(clubs.home, f.id);
  // A derby is two real managers who have met before, this match not counted
  const derby = clubs.home.user_id && clubs.away.user_id ? (await headToHead(db, clubs.home.id, clubs.away.id)).derby : false;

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
    const jerseyCr = jerseysOf(club, f.id, attendance);
    const sponsorCr = Math.round((await activeSponsors(db, club.user_id)).reduce((t, x) => t + x.matchCr, 0) * (1 + perk(club, 'WEST', 'SPONSOR') / 100));
    const tvCr = Math.round(matchCr * perk(club, 'EAST', 'TV_REVENUE') / 100);
    const fans = fansGained(club.reputation, outcome, perk(club, 'SOUTH', 'FAN_GAIN'), derby);
    const cup = f.competition === 'LOC_CUP', ulc = f.competition === 'ULC', final = stage === 'final' || f.stage === 'FINAL';
    await addPrestige(db, club.id, outcome === 'win'
      ? (cup ? PRESTIGE.cupWin : ulc ? PRESTIGE.ulcWin : PRESTIGE.win) + (final && cup ? PRESTIGE.cupTitle : final && ulc ? PRESTIGE.ulcTitle : 0) + (derby ? PRESTIGE.derbyWin : 0)
      : PRESTIGE[outcome]);
    await db.query(
      `INSERT INTO match_rewards(fixture_id, club_id, match_cr, ticket_cr, prize_cr, xp, attendance, jersey_cr, sponsor_cr, fans_gained, tv_cr)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`, [f.id, club.id, matchCr, ticketCr, prizeCr, xp, attendance, jerseyCr, sponsorCr, fans, tvCr]);
    await creditClub(db, club.user_id, matchCr, 'MATCH_RESULT');
    await creditClub(db, club.user_id, ticketCr, 'TICKETS');
    await creditClub(db, club.user_id, prizeCr, f.competition === 'ULC' ? 'ULC_PRIZE' : 'CUP_PRIZE');
    await creditClub(db, club.user_id, jerseyCr, 'JERSEYS', fans);
    await creditClub(db, club.user_id, sponsorCr, 'SPONSOR_MATCH');
    await creditClub(db, club.user_id, tvCr, 'TV');
    if (xp) await awardXp(db, club.user_id, xp, 'MATCH');
  }
}

// A friendly brings no money and no fans: only XP for the manager, a few times a day, and experience for the players
async function payFriendly(db, clubs, result, now) {
  const day = now.toISOString().slice(0, 10);
  const played = (result.dataHub?.players ?? []).filter((p) => p.minutesPlayed > 0);
  for (const [side, club] of Object.entries(clubs)) {
    if (!club.user_id) continue;
    await db.query('UPDATE players SET experience=experience+$2 WHERE id = ANY($1::uuid[])',
      [played.filter((p) => p.side === side).map((p) => p.playerId), config.friendlies.playerExperience]);
    const [{ n }] = (await db.query("SELECT count(*)::int AS n FROM friendly_xp WHERE user_id=$1 AND day=$2", [club.user_id, day])).rows;
    if (n >= config.friendlies.paidPerDay) continue;
    const xp = config.xp.match[!result.winner ? 'friendlyDraw' : result.winner === side ? 'friendlyWin' : 'friendlyLoss'];
    await db.query('INSERT INTO friendly_xp(user_id, day, n) VALUES ($1,$2,$3)', [club.user_id, day, n + 1]);
    await awardXp(db, club.user_id, xp, 'FRIENDLY');
  }
}

module.exports = { payRewards, payFriendly, cupStage };
