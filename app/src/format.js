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

// "20:30", `days` from today on this phone, as UTC. Null if the time is not valid.
export function localKickoff(days, hhmm, now = new Date()) {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(hhmm.trim());
  return m ? new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, Number(m[1]), Number(m[2])).toISOString() : null;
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
  BAD_COUNTRY_CODE: 'Choose a country from the list.',
  BAD_CLUB_LOGO: 'Choose a valid PNG or JPEG image.',
  TOO_LARGE: 'That image is too large. Choose a smaller PNG or JPEG.',
  EMPTY_SETTINGS: 'Change a club setting before saving.',
  SPONSOR_SLOT_OCCUPIED: 'That sponsor slot is already in use.',
  BAD_SPONSOR_CONTRACT: 'Choose an available sponsor and slot.',
  SPONSOR_MISSION_INCOMPLETE: 'Complete the football mission before claiming.',
  SPONSOR_MISSION_ALREADY_CLAIMED: 'This mission reward has already been claimed.',
  SPONSOR_MISSION_NOT_FOUND: 'That sponsorship mission is no longer available.',
  ALREADY_CLAIMED: 'Already claimed today.',
  NETWORK: 'Cannot reach the server. Check your connection.',
  NOT_LIVE: 'This match is not live.',
  BAD_OPPONENT: 'Choose an opponent from the list.',
  OPPONENT_NOT_FOUND: 'That club no longer exists.',
  CANNOT_CHALLENGE_SELF: 'You cannot challenge your own club.',
  BAD_KICKOFF: 'Choose a valid kickoff time.',
  KICKOFF_IN_PAST: 'That kickoff time has already passed.',
  KICKOFF_TOO_FAR: 'Choose a kickoff within the next 28 days.',
  FRIENDLY_CLASHES_OFFICIAL: 'Too close to a league or cup match for one of the clubs. Choose another time.',
  FRIENDLY_CLASHES_FRIENDLY: 'One of the clubs already has a friendly around then. Choose another time.',
  FRIENDLY_ALREADY_OPEN: 'You already have an open friendly with this club.',
  TOO_MANY_FRIENDLIES: 'You have too many open friendlies. Play or cancel one first.',
  FRIENDLY_NOT_FOUND: 'This friendly could not be found.',
  FRIENDLY_NOT_PENDING: 'This challenge has already been answered.',
  FRIENDLY_NOT_YOURS_TO_ANSWER: 'The other club has to answer this challenge.',
  REPLAY_GONE: 'This replay is no longer available. Full replays last until the next season, and only finals are kept.',
  MATCH_NOT_FINISHED: 'This match is not over yet.',
  MATCH_NOT_FOUND: 'This match cannot be watched.',
  REPUTATION_TOO_LOW: 'Your club is not well known enough yet. Raise your reputation first.',
  TALK_OVER: 'This talk is over.',
  TALK_NOT_FOUND: 'This talk is over.',
  BAD_ANSWER: 'Choose one of the answers.',
  ROLE_NOT_FOR_POSITION: 'This role does not fit where he is playing.',
  LOOK_NOT_OWNED: 'Buy this look with diamonds first.',
  LOOK_OWNED: 'You already own this look.',
  NOT_ENOUGH_DIAMONDS: 'Not enough diamonds. Win daily cups and log in every day to earn more.',
  BAD_ORDERS: 'Your orders can be up to 600 letters long.',
  CUP_CLOSED: 'Entry for this cup is closed.',
  CUP_FULL: 'This cup is full. Join tomorrow’s.',
  FIXED_FORMATION: 'Everyone plays the same shape in this cup.',
  BAD_SKIN: 'Choose a stadium look from the list.',
  BAD_NUMBER: 'Choose a number from 1 to 99.',
  BAD_FILTER: 'Choose a competition from the list.',
  RANKED_SEASON_ENDING: 'This ranked season is about to end. The new one starts in a few minutes.',
  RANKED_MATCH_SOON: 'You have a match now or very soon. Search again after it.',
  RANKED_NEEDS_ELEVEN: 'You need eleven players and a goalkeeper to play ranked.',
  FRIENDLY_CLOSED: 'This friendly can no longer be changed.',
  FRIENDLY_LOCKED: 'This friendly is about to start and can no longer be changed.',
  BAD_CONTRACT_TERMS: 'Choose the contract terms again.',
  CONTRACT_CHANGED: 'This contract has already changed. Open it again.',
  CONTRACT_TOO_SHORT: 'That is shorter than the current contract.',
  CONTRACT_REFUSED: 'The player wants a better offer.',
  NOT_YOUR_MATCH: 'You are watching this match.',
  TOO_MANY_MARKS: 'You already watch three of them. Let one go first.',
  TOO_MANY_ORDERS: 'Three players already have an order. Wait for one to end.',
  MATCH_NOT_SCHEDULED: 'This match has started or was cancelled.',
  BAD_FIXTURE: 'This match could not be found.',
  NO_SCOUT: 'You have no scout.',
  TOO_LATE_TO_SCOUT: 'It is too close to kick-off to scout.',
  NO_HIGHLIGHTS: 'There are no highlights saved for this match.',
  INSTANT_BOTS_ONLY: 'Only friendlies against bots can be played at once.',
  MATCH_OVER: 'The match is over.',
  TOO_MANY_COMMANDS: 'Command limit reached for this match.',
  PLAYER_IN_AUCTION: 'He is up for auction now. Wait until it ends, or take him back if nobody has bid.',
  BAD_AUCTION: 'Choose a price and a time.',
  PRICE_TOO_HIGH: 'That price is too high for him.',
  AUCTION_NOT_FOUND: 'This auction is gone.',
  AUCTION_OVER: 'The auction is over.',
  AUCTION_HAS_BIDS: 'Somebody has bid, so you cannot take him back.',
  YOUR_OWN_AUCTION: 'You cannot bid on your own player.',
  ALREADY_LEADING: 'You already have the highest bid.',
  BID_TOO_LOW: 'Somebody has bid more. Look at the new price.',
  JUST_SIGNED: 'He has only just joined. You can sell a player after 14 days.',
  SALES_LIMIT: 'You can sell three players in a season.',
  OFFER_GONE: 'That club has taken its offer back.',
  BAD_OFFER: 'That offer is not valid.',
  BAD_SONG: 'That tune is not in the list.',
  BAD_SONG_CLIP: 'That song could not be used. Try another file.',
  NO_SONG_CLIP: 'That club has no song of its own.',
  SONG_FILE: 'This phone cannot read that file. Try an MP3 or M4A song.',
  COOLDOWN: 'That tweak is still cooling down.',
  NO_SUBS_LEFT: 'No substitutions left.',
  DEFENDERS_NEEDED: 'At least two players must stay in defence.',
  PLAYER_NOT_AVAILABLE: 'That player is not available.',
  KEEPER_MUST_REPLACE_KEEPER: 'A goalkeeper can only replace a goalkeeper.',
  BAD_TALENT_NODE: 'That talent node is not valid.',
  TALENT_LEVEL_REQUIRED: 'You do not meet the level requirement for this talent.',
  TALENT_ALREADY_UNLOCKED: 'That talent node is already unlocked.',
  NO_TALENT_POINTS: 'You do not have an available talent point.',
  TALENT_PREREQUISITE_REQUIRED: 'Unlock the prerequisite node first.',
  NO_TALENTS_TO_RESET: 'There are no unlocked talents to reset.',
  NO_TALENT_RESETS: 'You have used all talent resets for today.',
  BAD_SHOP_ITEM: 'That shop item is not available.',
  FREEZE_CAP_REACHED: 'You already have the maximum number of bought freezes.',
  INSUFFICIENT_CR: 'Not enough CR.',
  INSUFFICIENT_BUDGET: 'Not enough club balance for this signing or offer.',
  INSUFFICIENT_WAGE_BUDGET: 'The wage budget cannot cover this player.',
  CLUB_NOT_FOUND: 'Your club could not be found. Try signing in again.',
  RECRUITMENT_PLAYER_NOT_AVAILABLE: 'This player is no longer available.',
  PLAYER_NOT_FOUND: 'This player could not be found.',
  SCOUT_NOT_FOUND: 'Choose a scouting staff member from your club.',
  SCOUT_BUSY: 'This scout is already working on a report.',
  SCOUTING_REPORT_NOT_FOUND: 'This scouting report is no longer available.',
  AGREEMENT_ALREADY_EXISTS: 'A provisional agreement already exists for this player.',
  PROVISIONAL_AGREEMENT_NOT_FOUND: 'This provisional agreement is no longer available.',
  AGREEMENT_NOT_PENDING: 'This agreement is no longer pending.',
  OFFER_BELOW_ASKING_PRICE: 'The transfer offer is below the asking price.',
  WAGE_BELOW_MINIMUM: "The wage offer is below this player's minimum demand.",
  LOANS_UNAVAILABLE: 'Loans have their own page under Recruitment.',
  LOANS_CLOSED: 'Loans are closed this late in the season. They open again next season.',
  LOAN_NOT_AVAILABLE: 'This player is not available on loan any more.',
  TOO_MANY_LOANS: 'You already have three players on loan.',
  PLAYER_ON_LOAN: 'This player is on loan, so his own club decides.',
  NO_LOAN_CLUB: 'No club has a place for him in the first eleven right now.',
  BAD_LOAN: 'Choose a player first.',
  BAD_DRILL: 'Choose what to practise first.',
  DRILLED_TODAY: 'The team has already had a drill today. Try again tomorrow.',
  RECRUITMENT_OFFER_NOT_FOUND: 'This transfer offer could not be found.',
  OFFER_NOT_PENDING: 'This offer is no longer pending.',
  SQUAD_FULL: 'Your squad has reached its player limit.',
  BAD_SQUAD_TASK: 'Choose a task, duration, and at least one valid player.',
  BAD_SQUAD_PLAYER: 'That squad player request is invalid.',
  SQUAD_PLAYER_NOT_FOUND: 'One or more selected players are no longer in your squad.',
  PLAYER_TASK_IN_PROGRESS: 'This player is already training or resting.',
  INSUFFICIENT_ENERGY: 'This player needs more energy to train.',
  SQUAD_MINIMUM_PLAYERS: 'Your squad must keep at least 18 players.',
  SQUAD_MINIMUM_GOALKEEPERS: 'Your squad must keep at least two goalkeepers.',
  BAD_RECRUITMENT_REQUEST: 'Check the scouting or offer details and try again.',
  BAD_STADIUM_SIDE: 'That stand is not valid.',
  STADIUM_LEVEL_MAX: 'That stand is already at maximum level.',
  STADIUM_UPGRADE_IN_PROGRESS: 'That stand is already being upgraded.',
  STADIUM_DATA_INVALID: 'Stadium data is unavailable. Try again later.',
  BAD_TACTICS: 'Check your formation and make sure eleven unique players are assigned.',
  MAX_OPPOSITION_INSTRUCTIONS: 'The maximum number of opposition instructions is active.',
  KEEP_DEFENDERS: 'Keep at least two players in the back line.',
  PLAYER_UNAVAILABLE: 'A selected player is unavailable for the next match.',
  IDEMPOTENCY_KEY_REQUIRED: 'Please retry the upgrade.',
  IDEMPOTENCY_KEY_REUSED: 'That request was already used. Please try again.',
};
export const errorText = (code) => ERRORS[code] ?? 'Something went wrong. Try again.';
