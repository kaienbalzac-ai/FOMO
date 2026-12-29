'use strict';
// Names the fans give a player. They come from what he has won and how he plays this season, so he can lose one too.
const WON = [
  ['World Cup Winner', 'World Champion'],  ['FOMO Golden Ball', 'The Chosen One'], ['World Young Player', 'The Prodigy'], ['World Goalkeeper', 'The Wall'], ['World Top Scorer', 'The Goal Machine'],
  ['Player of the Season', 'The Main Man'], ['Top Scorer', 'The Sharpshooter'],
];
const MIN_APPS = 5;

// `season`: { apps, goals, assists, rating } of this season; `awards`: the names of what he has won
function playerTitle({ age, position, season = null, awards = [] }) {
  for (const [award, title] of WON) if (awards.some((a) => a.startsWith(award))) return title;
  if (!season || season.apps < MIN_APPS || season.rating === null) return null;
  const { rating, apps } = season, goals = season.goals / apps, assists = season.assists / apps;
  if (age <= 19 && rating >= 6.7) return 'Wonderkid';
  if (age <= 22 && rating >= 6.65) return 'Rising Star';
  if (rating >= 7.4) return 'The Superstar';
  if (goals >= 0.6) return 'The Finisher';
  if (assists >= 0.3) return 'The Maestro';
  if (position === 'GK' && rating >= 6.7) return 'Safe Hands';
  if (['CB', 'FB', 'DM'].includes(position) && rating >= 6.8) return 'The Rock';
  if (age >= 32 && rating >= 6.6) return 'The Evergreen';
  return rating >= 7 ? 'The Star' : null;
}

module.exports = { playerTitle, MIN_APPS };
