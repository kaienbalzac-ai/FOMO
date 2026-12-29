// Wording and shapes for the club stats page. No React, so it can be tested alone.
export const METRIC = {
  goals: { name: 'Goals', per: 'per match', good: 'You score a lot.', bad: 'You do not score enough.' },
  chances: { name: 'Expected goals', per: 'per match', good: 'You create good chances.', bad: 'You create few good chances.' },
  onTarget: { name: 'Shots on target', per: 'per match', good: 'Your shots test the goalkeeper.', bad: 'Too few shots hit the target.' },
  possession: { name: 'Possession', per: '%', good: 'You keep the ball well.', bad: 'You do not see much of the ball.' },
  passing: { name: 'Pass accuracy', per: '%', good: 'Your passing is safe.', bad: 'You lose the ball with bad passes.' },
  tackles: { name: 'Tackles won', per: 'per match', good: 'You win the ball back often.', bad: 'You rarely win the ball back.' },
  conceded: { name: 'Goals conceded', per: 'per match', good: 'Your defence is hard to beat.', bad: 'You let in too many goals.' },
  chancesAgainst: { name: 'Chances allowed', per: 'per match', good: 'Opponents find few openings.', bad: 'Opponents get too many good chances.' },
};
// Six corners, so attack sits on one side and defence on the other
export const RADAR = [['goals', 'Goals'], ['chances', 'Chances'], ['possession', 'Ball'], ['passing', 'Passing'], ['tackles', 'Tackles'], ['conceded', 'Defence']];

// 100 for the best club in the league, 0 for the last
export const standing = (m) => (m.of > 1 ? Math.round((m.of - m.rank) / (m.of - 1) * 100) : 50);

// Points as percentages of a square; the first corner is at the top
export function radarPoints(values, size = 50) {
  return values.map((value, i) => {
    const angle = i / values.length * 2 * Math.PI - Math.PI / 2;
    return [size + Math.cos(angle) * size * value / 100, size + Math.sin(angle) * size * value / 100];
  });
}

export const MIN_MATCHES = 3; // fewer say too little to call anything a strength

// The two strongest and two weakest numbers; nothing is called a strength from the middle of the table
export function findings(metrics) {
  const list = metrics.map((m) => ({ ...m, score: standing(m) })).sort((a, b) => b.score - a.score);
  const text = (m, good) => ({ id: m.id, good, text: METRIC[m.id][good ? 'good' : 'bad'], rank: m.rank, of: m.of });
  return [...list.filter((m) => m.score >= 60).slice(0, 2).map((m) => text(m, true)),
    ...list.filter((m) => m.score <= 40).slice(-2).reverse().map((m) => text(m, false))];
}

export function leaders(squad) {
  const top = (list, key) => [...list].sort((a, b) => b[key] - a[key] || a.apps - b.apps || a.name.localeCompare(b.name)).slice(0, 3);
  return [
    ['Goals', top(squad.filter((p) => p.goals > 0), 'goals').map((p) => [p, p.goals])],
    ['Assists', top(squad.filter((p) => p.assists > 0), 'assists').map((p) => [p, p.assists])],
    ['Average rating', top(squad.filter((p) => p.rating !== null), 'rating').map((p) => [p, p.rating.toFixed(1)])],
  ];
}
