// Pure helpers, no React.
export const num = (n) => String(Math.round(Number(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
export const short = (n) => (n >= 1e6 ? `${n / 1e6}M` : n >= 1e3 ? `${n / 1e3}k` : String(n));
const two = (n) => String(n).padStart(2, '0');

export function countdown(ms) {
  if (ms <= 0) return '00:00:00';
  const s = Math.floor(ms / 1000);
  const days = Math.floor(s / 86400);
  const clock = `${two(Math.floor(s / 3600) % 24)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
  return days ? `${days}d ${clock}` : clock;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// Shown in the phone's own time zone
export function when(iso, now = new Date()) {
  const d = new Date(iso);
  const time = `${two(d.getHours())}:${two(d.getMinutes())}`;
  if (d.toDateString() === now.toDateString()) return `Today ${time}`;
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${time}`;
}

export const utcToLocal = (hhmm, now = new Date()) => {
  const d = new Date(`${now.toISOString().slice(0, 10)}T${hhmm}:00Z`);
  return `${two(d.getHours())}:${two(d.getMinutes())}`;
};

export const rewardText = (r) => [r.cr && `${num(r.cr)} CR`, r.fans && `${num(r.fans)} fans`, r.xp && `${r.xp} XP`,
  r.freezes && `${r.freezes} freeze`].filter(Boolean).join(' + ');

const ERRORS = {
  BAD_CREDENTIALS: 'Wrong username or password.',
  TRY_LATER: 'Too many tries. Wait 15 minutes.',
  USERNAME_TAKEN: 'That username is taken.',
  BAD_USERNAME: 'Username: 3-32 letters, numbers or _.',
  BAD_PASSWORD: 'Password needs at least 8 characters.',
  BAD_CLUB_NAME: 'Club name needs 3-48 characters.',
  ALREADY_CLAIMED: 'Already claimed today.',
  NETWORK: 'Cannot reach the server. Check your connection.',
  NOT_LIVE: 'This match is not live.',
  NOT_YOUR_MATCH: 'You are watching this match.',
  MATCH_OVER: 'The match is over.',
  TOO_MANY_COMMANDS: 'Command limit reached for this match.',
  COOLDOWN: 'That tweak is still cooling down.',
  NO_SUBS_LEFT: 'No substitutions left.',
  PLAYER_NOT_AVAILABLE: 'That player is not available.',
  KEEPER_MUST_REPLACE_KEEPER: 'A goalkeeper can only replace a goalkeeper.',
  MIN_SQUAD_SIZE: 'Keep at least 18 players in your squad.',
  MIN_GOALKEEPERS: 'Keep at least 2 goalkeepers in your squad.',
  PLAYER_BUSY: 'This player is busy with a task.',
  SCOUT_BUSY: 'Your scout is already working on a report.',
  NO_SCOUT: 'Your club does not have a scout.',
  SQUAD_FULL: 'Release a player before signing another.',
  INSUFFICIENT_FUNDS: 'Your club does not have enough CR for this offer.',
  BAD_OFFER_AMOUNT: 'Enter a valid offer amount.',
  PLAYER_NOT_LISTED: 'This player is no longer on the market.',
  OFFER_ALREADY_PENDING: 'You already have a pending offer for this player.',
};
export const errorText = (code) => ERRORS[code] ?? 'Something went wrong. Try again.';
