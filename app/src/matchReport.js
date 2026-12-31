// Turns the saved match data into what the report page draws. No React, so it can be tested alone.
export const STRUGGLING = 6.3;
export const isStruggling = (rating) => typeof rating === 'number' && rating < STRUGGLING; // no rating before kick-off
export const ratingColor = (rating) => (rating >= 7.5 ? '#C6FF34' : rating >= STRUGGLING ? '#FFFFFF' : '#FACC15');

const SIDES = ['home', 'away'];
const sum = (list, key) => list.reduce((total, p) => total + (p[key] ?? 0), 0);

// Two numbers per line, and how much of the bar the home side fills
export function statLines(hub) {
  const stats = hub?.teamStats;
  if (!stats) return []; // matches from before reports were recorded
  const of = (side) => hub.players.filter((p) => p.side === side);
  const accuracy = (side) => {
    const tried = sum(of(side), 'passesAttempted');
    return tried ? Math.round(sum(of(side), 'passesCompleted') / tried * 100) : 0;
  };
  const ball = stats.home.possessionTicks + stats.away.possessionTicks;
  const homeBall = ball ? Math.round(stats.home.possessionTicks / ball * 100) : 50;
  const chances = (side) => Math.round(hub.shots.filter((x) => x.side === side).reduce((t, x) => t + x.quality, 0) * 10) / 10;
  const lines = [
    ['Possession', homeBall, 100 - homeBall, '%'],
    ['Shots', stats.home.shots, stats.away.shots],
    ['On target', stats.home.onTarget, stats.away.onTarget],
    ['Expected goals', chances('home'), chances('away')],
    ['Pass accuracy', accuracy('home'), accuracy('away'), '%'],
    ['Tackles won', sum(of('home'), 'tackles'), sum(of('away'), 'tackles')],
    ['Offsides', stats.home.offsides ?? 0, stats.away.offsides ?? 0],
    ['Fouls', stats.home.fouls, stats.away.fouls],
    ['Yellow cards', stats.home.yellows, stats.away.yellows],
    ['Red cards', stats.home.reds, stats.away.reds],
  ];
  return lines.map(([label, home, away, unit = '']) => ({
    label, home: `${home}${unit}`, away: `${away}${unit}`, share: home + away ? Math.round(home / (home + away) * 100) : 50,
  }));
}

// One bar per five minutes: above zero the home side was on top, below zero the away side
export function momentumBars(hub) {
  const known = new Map((hub?.momentum ?? []).map((b) => [b.minute, b]));
  if (!known.size) return [];
  // Quiet spells have no entry; keep their place on the timeline
  const blocks = Array.from({ length: Math.max(...known.keys()) / 5 + 1 }, (_, i) => known.get(i * 5) ?? { minute: i * 5, home: 0, away: 0 });
  const most = Math.max(1, ...blocks.map((b) => Math.abs(b.home - b.away)));
  return blocks.map((b) => ({ minute: b.minute, value: Math.round((b.home - b.away) / most * 100) }));
}

export function ratingsList(hub, lineups, side) {
  const people = new Map((lineups?.[side] ?? []).map((p) => [p.id, p]));
  return (hub?.players ?? [])
    .filter((p) => p.side === side && typeof p.rating === 'number' && people.has(p.playerId))
    .map((p) => ({ ...p, ...people.get(p.playerId) }))
    .sort((a, b) => b.rating - a.rating || b.goals - a.goals || a.name.localeCompare(b.name));
}

export function playerOfTheMatch(hub, lineups) {
  return SIDES.flatMap((side) => ratingsList(hub, lineups, side)).sort((a, b) => b.rating - a.rating || b.goals - a.goals)[0] ?? null;
}

const SHOWN = { GOAL: '⚽', RED_CARD: '🟥', YELLOW_CARD: '🟨', SUBSTITUTION: '⇄', INJURY: '✚' };
// Goals carry their assist; a goal ruled out by VAR is left out
export function storyLines(hub, lineups) {
  const names = new Map(SIDES.flatMap((side) => lineups?.[side] ?? []).map((p) => [p.id, p.name]));
  const events = hub?.keyEvents ?? [];
  return events.filter((e, i) => SHOWN[e.type] && !(e.type === 'GOAL' && events[i + 1]?.type === 'GOAL_DISALLOWED')).map((e) => {
    const next = events[events.indexOf(e) + 1];
    const extra = e.type === 'GOAL' && next?.type === 'ASSIST' ? `Assist: ${names.get(next.playerId) ?? 'Unknown'}`
      : e.type === 'GOAL' && e.detail?.kind === 'PENALTY' ? 'Penalty'
        : e.type === 'SUBSTITUTION' ? `For ${names.get(e.detail?.out) ?? 'Unknown'}` : null;
    return { seq: e.seq, minute: e.minute, side: e.side, icon: SHOWN[e.type], name: names.get(e.playerId) ?? 'Unknown', extra };
  });
}

// One honest sentence about how the match went
export function headline(score, hub, clubs) {
  const lines = statLines(hub);
  if (!lines.length) return null;
  const quality = lines.find((x) => x.label === 'Expected goals');
  const better = Number(quality.home) - Number(quality.away);
  const lead = score.home - score.away;
  const name = (home) => (home ? clubs.home : clubs.away);
  if (Math.abs(better) < 0.4) return lead ? `An even match. ${name(lead > 0)} took their chances better.` : 'An even match, and a fair draw.';
  if (!lead) return `${name(better > 0)} made the better chances but could not win it.`;
  return Math.sign(lead) === Math.sign(better) ? `${name(lead > 0)} made the better chances and deserved the win.`
    : `${name(better > 0)} made the better chances, but ${name(lead > 0)} won.`;
}
