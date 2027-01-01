// Live text commentary, written from what really happened in the match. No React, so it can be tested alone.
import { FOUND, names } from './liveState.js';

const pick = (list, seq) => list[seq % list.length]; // the same event always reads the same
const MARK = { TIGHT_MARKING: 'marked tightly', ALWAYS_PRESS: 'closed down', TACKLE_HARDER: 'tackled hard' };
const ORDER = { PRESS_HARD: 'press hard', TAKE_RISKS: 'take risks', KEEP_SIMPLE: 'keep it simple' };
const words = (value) => value.replaceAll('_', ' ').toLowerCase();
const SHOUT = { ENCOURAGE: 'Come on, keep going!', DEMAND_MORE: 'I want more from you!', PRAISE: 'Well played, lads!', CALM_DOWN: 'Calm down and keep your heads!' };
const CHECK = { goal: 'the goal', penalty: 'the penalty', straightRed: 'a possible red card', secondYellow: 'the second yellow card', identity: 'who made the foul', retake: 'where the goalkeeper stood' };

const BECAUSE = { LAST_MAN: ', the last man in front of goal', SERIOUS: ' for a dangerous tackle', SECOND_YELLOW: ' with a second yellow card', TACTICAL: ' for stopping a fast attack', REPEATED: ' for one foul too many', RECKLESS: ' for a wild tackle', TIME_WASTING: ' for wasting time', GOAL_HAND: ' for stopping a goal with his hands', ELBOW: ' for an elbow in the face', SIMULATION: ' for diving', SCUFFLE: ' for pushing an opponent', SHIRT_OFF: ' for taking off his shirt' };

const LINES = {
  FIRST_HALF: () => ['Kick-off! The match is under way.'],
  HALF_TIME: (x) => [`Half time. ${x.scoreline}.`],
  SECOND_HALF: () => ['The second half begins.'],
  ET_BREAK: () => ['Still level. We go to extra time.'],
  ET_FIRST: () => ['Extra time begins.'],
  ET_SECOND: () => ['The last period of extra time begins.'],
  PENALTIES: () => ['It will be decided on penalties.'],
  FULL_TIME: (x) => [`Full time! ${x.scoreline}.`],
  GOAL: (x) => (x.kind === 'PENALTY' ? [`GOAL! ${x.who} scores the penalty for ${x.club}.`] : x.kind === 'FREE_KICK'
    ? [`GOAL! ${x.who} scores from the free kick! What a strike.`]
    : x.heard.header ? [`GOAL! A great header by ${x.who} for ${x.club}!`] : x.heard.deflected ? [`GOAL! It hits a defender and goes in. ${x.who} will not mind!`]
    : [`GOAL! ${x.who} scores for ${x.club}!`, `GOAL! ${x.who} finds the net! ${x.club} celebrate.`, `GOAL! ${x.club} score, and it is ${x.who}!`]),
  ASSIST: (x) => [`${x.who} made that goal with a fine pass.`, `Great work from ${x.who} to set it up.`],
  GOAL_DISALLOWED: (x) => [`No goal! It is ruled out, and ${x.club} cannot believe it.`],
  SAVE: (x) => [`Good save by ${x.who}!`, `${x.who} keeps it out for ${x.club}.`, `${x.who} gets down well and stops the shot.`],
  MISS: (x) => [`${x.who} shoots, but it goes wide.`, `A chance for ${x.who}, and he misses the target.`, `${x.who} tries his luck. Off target.`],
  OFFSIDE: (x) => [`Offside! ${x.who} was ${x.metres < 1 ? 'just ' : ''}behind the last defender.`, `The flag is up. ${x.who} went too early.`, `${x.who} is caught offside.`],
  GOAL_KICK: (x) => [`Behind for a goal kick to ${x.club}.`, `It goes over the line. Goal kick.`],
  THROW_IN: (x) => [`Out of play. Throw-in to ${x.club}.`],
  BLOCK: (x) => [`${x.who} throws himself in front of the shot!`, `Blocked by ${x.who}!`],
  REBOUND: () => ['The goalkeeper cannot hold it! The ball is loose in the box.'],
  CLAIM: (x) => [x.heard.held ? `${x.who} comes out and takes the corner.` : `${x.who} punches the corner away.`],
  ADVANTAGE: (x) => [`A foul on ${x.who}, but the referee lets ${x.club} play on.`],
  ADVANTAGE_OVER: (x) => [`No gain for ${x.club}. The referee goes back to the free kick.`],
  ADDED_TIME: (x) => [`${x.heard.minutes} ${x.heard.minutes === 1 ? 'minute' : 'minutes'} added.`],
  KNOCK: (x) => [`${x.who} takes a knock. He plays on, but he is slower.`],
  INJURY: (x) => [`${x.who} is hurt and cannot go on. ${x.club} must change him.`],
  OFF_HURT: (x) => [`${x.who} goes off, and ${x.club} have nobody left to bring on.`],
  HANDBALL: (x) => [x.heard.late ? `UNBELIEVABLE! ${x.who} stops the ball on the line with his hands! He gives up himself to save his team.` : `${x.who} stops it on the line with his hands!`],
  SCUFFLE: () => ['Tempers! Players from both sides run in and push each other.', 'They are all around each other now, and the referee has to step in.'],
  DIVE: (x) => [`${x.who} goes down in the box, but nobody touched him.`],
  WOODWORK: (x) => [x.heard.bar ? `Off the bar! ${x.who} was so close.` : `Off the post! ${x.who} cannot believe it.`],
  COUNTDOWN: (x) => [`${x.club} take too long, and the referee holds up five fingers.`],
  COUNTDOWN_OVER: (x) => [`Five seconds are over. The ${x.kind === 'GOAL_KICK' ? 'corner' : 'throw-in'} goes to ${x.club}.`],
  WALL_BLOCK: () => ['The free kick hits the wall.'],
  CORNER_AWARDED: (x) => [`Corner to ${x.club}.`, `${x.club} win a corner.`],
  FOUL: (x) => [`Foul by ${x.who}.`, `${x.who} brings his man down. Free kick.`, `The referee stops play for a foul by ${x.who}.`],
  YELLOW_CARD: (x) => [`Yellow card for ${x.who}${BECAUSE[x.heard.reason] ?? ''}.`, `${x.who} goes into the book${BECAUSE[x.heard.reason] ?? ''}.`],
  RED_CARD: (x) => [`RED CARD! ${x.who} is sent off${BECAUSE[x.heard.reason] ?? ''}. ${x.club} are a man down.`],
  VAR_CHECK: (x) => [`VAR is checking ${CHECK[x.kind] ?? 'the decision'}…`],
  VAR_DECISION: (x) => [`${x.heard.way === 'MONITOR' ? 'The referee has looked at the screen' : 'VAR tells the referee'}: ${(FOUND[x.heard.reason] ?? 'the decision stands').replace(/^./, (c) => c.toLowerCase())}. ${x.heard.overturned ? 'The decision changes.' : 'The decision stands.'}`],
  COIN_TOSS: (x) => [`${x.heard.face === 'HEADS' ? 'Heads' : 'Tails'}! ${x.club} win the toss and choose ${x.heard.choice === 'BALL' ? 'the ball' : 'their side of the pitch'}.`],
  PENALTY_AWARDED: (x) => [`PENALTY to ${x.club}! ${x.heard.hand ? 'The ball was stopped by a hand.' : `${x.who} was fouled in the box.`}`],
  PENALTY_READY: (x) => [`${x.who} puts the ball on the spot.`],
  PENALTY_OVERTURNED: () => ['No penalty. VAR changes the decision.'],
  SUBSTITUTION: (x) => [`${x.club} make a change: ${x.who} on, ${x.other} off.`],
  SHOOTOUT_GOAL: (x) => [`${x.who} scores his penalty.`],
  SHOOTOUT_MISS: (x) => [`${x.who} misses his penalty!`],
  PLAN_WAITING: (x) => [`You get a new plan ready: ${x.value.startsWith('grid:') ? 'a new shape' : words(x.value)}. It starts when the ball is next out of play.`],
  TWEAK: (x) => [`You change the plan: ${words(x.value)}.`],
  MENTALITY: (x) => [`You change the mentality: ${words(x.value)}.`],
  STRATEGY: (x) => [`You change the strategy: ${words(x.value)}.`],
  FORMATION: (x) => [`You change the shape to ${x.heard.name}.`],
  MOVE: (x) => [x.paired ? `${x.who} and ${x.swapped} swap places.` : `${x.who} moves to a new place.`],
  SWAP: (x) => [`${x.who} and ${x.swapped} swap places.`],
  ASSISTANT: () => ['Your assistant follows your orders:'],
  SHOUT: (x) => [`You shout: “${SHOUT[x.value]}” ${x.heard.up ? `${x.heard.up} ${x.heard.up === 1 ? 'player lifts' : 'players lift'} their game.` : 'It changes little.'}${x.heard.down ? ` ${x.heard.down} did not like it.` : ''}`],
  MARK: (x) => [x.heard.on ? `You want ${x.who} ${MARK[x.value]}.` : `${x.who} is no longer ${MARK[x.value]}.`],
  COVER: (x) => [`${x.who} drops back to fill the hole.`],
  PLAYER_ORDER: (x) => [`You tell ${x.who} to ${ORDER[x.value]}.`],
};
const BIG = new Set(['HANDBALL', 'GOAL', 'RED_CARD', 'PENALTY_AWARDED', 'FULL_TIME']);
const YOURS = new Set(['PLAN_WAITING', 'TWEAK', 'SHOUT', 'MENTALITY', 'STRATEGY', 'PLAYER_ORDER', 'FORMATION', 'SWAP', 'MOVE', 'ASSISTANT', 'MARK', 'COVER']);

// Newest first
export function commentary(state) {
  const people = names(state.lineups);
  const score = { home: 0, away: 0 };
  const lines = [];
  for (const e of [...state.events].sort((a, b) => a.seq - b.seq)) {
    if (e.type === 'GOAL') score[e.side] += 1;
    if (e.type === 'GOAL_DISALLOWED') score[e.side] -= 1;
    if (!LINES[e.type]) continue;
    const text = pick(LINES[e.type]({
      who: people.get(e.playerId) ?? 'the player', other: people.get(e.detail?.out) ?? 'a team-mate', paired: !!e.detail?.with, swapped: people.get(e.detail?.with) ?? 'a team-mate', club: state.clubs[e.side],
      kind: e.detail?.kind, heard: e.detail ?? {}, value: e.detail?.value, scoreline: `${state.clubs.home} ${score.home}, ${state.clubs.away} ${score.away}`,
    }), e.seq);
    lines.push({ key: `e${e.seq}`, minute: e.minute, order: e.seq, text, big: BIG.has(e.type), yours: YOURS.has(e.type), side: e.side });
  }
  // Every fifteen minutes, who has been on top, from the pressure the engine recorded
  const blocks = state.dataHub?.momentum ?? [];
  const now = state.minute ?? 0;
  for (let from = 0; from + 15 <= now && from < 90; from += 15) {
    const spell = blocks.filter((b) => b.minute >= from && b.minute < from + 15);
    const [home, away] = ['home', 'away'].map((side) => spell.reduce((t, b) => t + b[side], 0));
    if (home + away < 10) continue;
    const share = home / (home + away);
    const club = share > 0.5 ? state.clubs.home : state.clubs.away;
    const text = Math.abs(share - 0.5) < 0.1 ? 'It is even. Neither side is in control.'
      : Math.abs(share - 0.5) > 0.25 ? `${club} are pushing hard. The other side can hardly get out.` : `${club} have been the better side in this spell.`;
    lines.push({ key: `m${from}`, minute: from + 15, order: -1, text, big: false, yours: false, side: null });
  }
  return lines.sort((a, b) => b.minute - a.minute || b.order - a.order);
}
