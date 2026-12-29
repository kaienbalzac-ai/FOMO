'use strict';
// The 32 nations of the World Cup. The same list is in migration 043, which spreads the bot players over them.
const NATIONS = [
  ['MY', 'Malaysia', 'ASIA'], ['ID', 'Indonesia', 'ASIA'], ['TH', 'Thailand', 'ASIA'], ['JP', 'Japan', 'ASIA'], ['KR', 'South Korea', 'ASIA'], ['AU', 'Australia', 'OCEANIA'],
  ['SA', 'Saudi Arabia', 'ASIA'], ['NZ', 'New Zealand', 'OCEANIA'], ['GB', 'Great Britain', 'EUROPE'], ['IE', 'Ireland', 'EUROPE'], ['ES', 'Spain', 'EUROPE'], ['FR', 'France', 'EUROPE'],
  ['DE', 'Germany', 'EUROPE'], ['IT', 'Italy', 'EUROPE'], ['NL', 'Netherlands', 'EUROPE'], ['PT', 'Portugal', 'EUROPE'], ['HR', 'Croatia', 'EUROPE'], ['BE', 'Belgium', 'EUROPE'],
  ['BR', 'Brazil', 'SOUTH_AMERICA'], ['AR', 'Argentina', 'SOUTH_AMERICA'], ['UY', 'Uruguay', 'SOUTH_AMERICA'], ['CO', 'Colombia', 'SOUTH_AMERICA'], ['NG', 'Nigeria', 'AFRICA'], ['GH', 'Ghana', 'AFRICA'],
  ['SN', 'Senegal', 'AFRICA'], ['MA', 'Morocco', 'AFRICA'], ['EG', 'Egypt', 'AFRICA'], ['CM', 'Cameroon', 'AFRICA'], ['US', 'United States', 'NORTH_AMERICA'], ['MX', 'Mexico', 'NORTH_AMERICA'],
  ['CA', 'Canada', 'NORTH_AMERICA'], ['CR', 'Costa Rica', 'NORTH_AMERICA'],
].map(([code, name, continent]) => ({ code, name, continent }));
const SQUAD = { GK: 3, CB: 4, FB: 4, DM: 2, CM: 3, AM: 2, W: 3, ST: 2 };
module.exports = { NATIONS, SQUAD };
