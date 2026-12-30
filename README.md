# FOMO - Phase 3: playoffs, streak payout and ULC (backend approved)

Done: authentication, XP and leveling, daily streaks and freezes, daily claims.
Match engine in engine/, live server, scheduler and rewards in server/. No game screens yet.

## Run (PostgreSQL 13+, Node 20+)
    npm test      # throwaway database, migrations, constraint checks, all tests
    npm install && DATABASE_URL=postgres:///fomo scripts/migrate.sh
    DATABASE_URL=postgres:///fomo DISCORD_HMAC_SECRET=change-me npm start

`npm test` uses `initdb` and starts a temporary local PostgreSQL cluster, then removes it.
Install PostgreSQL server tools and run `npm install` before running the suite; the suite
uses the real `pg` driver when available.

## Online (Render)
`render.yaml` describes the whole setup: one always-on server and one database, both in Singapore.
Before each new version starts, `npm run prepare-host` applies new migrations; on a brand-new database
it also opens the current season and plays the matches already missed. A push goes live only after the
tests pass. Keep it at ONE instance: viewers must reach the process that hosts their match.

## API
| Route | Notes |
|---|---|
| POST /auth/register | username, password, clubName, continent |
| POST /auth/login, /auth/logout | 30-day token; 5 bad passwords lock for 15 min |
| GET /me | Bearer token |
| GET /squad | players and staff, no hidden attributes |
| POST /daily/claim | X-Idempotency-Key required; choice = cr, fans or xp |
| GET /fixtures | your next and live matches, with your side |
| GET /me also returns | club name, XP needed, claim and streak status, next reward |
| POST /squad/players/:id/contract | renew: years, raisePct, bonus, plus the current wage and months so a double tap pays once |
| GET /friendlies | challenges to you, sent by you, agreed and recently played friendlies |
| GET /friendlies/opponents?search= | clubs you can challenge, managers first |
| POST /friendlies/challenges | opponentClubId, optional kickoffUtc; bots accept at once |
| POST /friendlies/:id/accept, /decline, /cancel, /schedule | schedule takes kickoffUtc and needs the other club's yes again |
| GET /squad also returns | morale, grades, injury and suspension |
| GET /lineup | the XI and bench the server would field (4-3-3) |
| GET /league | your group table with promotion, playoff and relegation zones |
| GET /cup | your continent's LoC Cup rounds and results |
| GET /ulc | ULC groups and knockout |
| GET /competitions | one-line league, cup and ULC status for Home |
| GET /results | last 20 finished matches and what they paid |
| GET /admin/access | Admin-only; private signal to show the Admin view toggle |
| GET /admin/seasons | Admin-only season status |
| POST /admin/seasons | Admin-only; create a Season 1 draft with `{ "year": 2040 }` before launch |
| POST /admin/seasons/:id/start | Admin-only; atomically activate the draft and schedule leagues and cups |
| PATCH /admin/users/:id/role | Admin-only; set the same account to `PLAYER` or `ADMIN` |
| POST /admin/users/:id/funds | Admin-only; inject CR with `X-Idempotency-Key`, amount and reason |
| POST /admin/users/:id/grants | Admin-only; grant CR, XP, or a custom typed payload with `X-Idempotency-Key` and reason |
| GET /admin/users/:id/grants | Admin-only; latest 100 personal grants |
| GET /admin/players/:id/hidden-abilities | Admin-only; view hidden abilities without scouting |
| GET /admin/users?q=... | Admin-only; search accounts by username or club |
| GET /admin/players?q=... | Admin-only; search players by player, club, or manager name |
| WS /live | live match feed and tactics, see below |
| POST /discord/link | called by a Discord bot, HMAC signed |

Admin routes require a valid session and `users.role = 'ADMIN'`; the role is not exposed in
player profile responses. Bootstrap the first Admin out of band after registering that
operator's account, for example:

    UPDATE users SET role = 'ADMIN' WHERE username = 'operator';

After bootstrap, an Admin can change account roles through the role endpoint. The last
Admin cannot be demoted.

Season 1 stays in `DRAFT` until the Admin start request. Starting it does not clear or
replace pre-launch users, clubs, or players. Currency and XP grants also write their normal
ledgers; other grant types are recorded in `admin_grants` for future inventory/reward
integration. Admin grants and privileged reads are recorded in `admin_audit_log`.

## Admin dashboard

The standalone Admin dashboard is served separately from the game client on port 4173.
Run the API and dashboard in separate terminals:

    DATABASE_URL=postgres:///fomo npm start
    npm run admin

Open **http://localhost:4173** (or the forwarded port 4173 in Codespaces). The dashboard
proxies its API requests to `http://127.0.0.1:3000`, so no browser CORS setup is needed.
Set `ADMIN_API_URL` to use a different API address, or `ADMIN_PORT` to change the dashboard
port. Sign in with an existing account; only accounts with the `ADMIN` role can enter.
Bootstrap the first Admin using the SQL command above.

## Test powers for your own account

In the server's terminal: `bash scripts/power.sh` makes a ready account and shows its login. `bash scripts/power.sh USERNAME`
gives the same powers to an account that exists. The account becomes an admin with
1,000,000,000 CR, 10,000 diamonds, 1,000 assistant matches, level 200, every look and every pass; building work finishes
and players are rested. Run it again to refill. It cannot be reached from the web.

## Daily cup news on Discord

Set `DISCORD_WEBHOOK_URL` to a channel's webhook address (Discord: channel settings, Integrations, Webhooks). The top
three of every daily cup are posted with their badges when the final ends. Keep the address out of the repository:
anyone who has it can post in the channel.

## The app (app/)
React Native with Expo SDK 58. Screens: Login, Register, Home, Squad / Tactics / Staff, Live match, League / LoC Cup / ULC,
and Talent / Stadium / Shop as "Coming soon". Lineups are read-only.

**Checked so far:** the screen code was drawn in a browser with a small stand-in for React Native, against the real server.
It has **not** yet been built by Expo or run on a phone.

**Check both on GitHub (works from a phone):** push this folder to a repository. The `test` workflow (Actions tab) runs the
server tests on the real `pg` driver and builds the app with Expo.

**Play it in Codespaces:** open a Codespace on the repository, wait for setup, run `bash scripts/preview.sh`, then open the
forwarded port 3000. Matches kick off at fixed times (Asia: 11:00 UTC), and the Codespace must be running then.

**On a phone with Expo Go:** `cd app && npm run setup`, then `EXPO_PUBLIC_API_URL=<server address> npx expo start --tunnel`.
The server address must be reachable from the phone (in Codespaces, set port 3000 to public).

## Not built yet
- Buying freezes (needs store payments)
- Daily talent reset refill, talent unlocking
- General rate limiting; paying for diamonds

## Starter kit (my choices)
3 GK, 5 CB, 4 FB, 2 DM, 4 CM, 2 AM, 2 W, 3 ST. OVR is the average of visible attributes.
One staff member per role. Names are generated from invented parts.

## Match engine
    node scripts/simulate.js 1000      # match statistics
`createMatch(setup)` then `step()` at 20Hz, `submit(side, command)`, `snapshot()`.
`replay(setup, inputs)` rebuilds a match. Replay is promised only on the same
engineVersion and Node version. Commands: STRATEGY, TWEAK, SUB.

## Running matches
    npm run season -- 2027 1     # leagues for all continents and LoC Cup round 1
    npm start                    # API plus live match server: plays matches at kickoff
`npm run matches` plays due fixtures instantly instead. Use it for backfill only,
never while the live server is running.

## Bot takeover
A new club takes over the lowest-placed free Terra bot in the running season and keeps its
fixtures and table record (register returns `joinedLeague: true`). If no bot is free, the club
waits for the next season.

## Season rollover
The live server checks every minute (`npm run rollover` does it by hand).
1. Day 27, once league matches are done: playoffs are drawn (lower club hosts).
2. Once playoffs are done: rank prizes (5+ matches in charge), promotion and relegation,
   next season, LoC Cup round 1 and the ULC draw.
3. After day 28: streak leaderboard payout.

## ULC
Top 4 human Apex managers per continent from the season before. 24 entrants: 6 groups of 4,
then knockout on days 22, 25, 28. 16-23: knockout of 16 (best seeds). 8-15: knockout of 8.
Fewer: not held. 450 XP a win.

## WebSocket protocol (/live, JSON text)
Send: `{type:"AUTH",token}`, `{type:"SUBSCRIBE",fixtureId}`,
`{type:"COMMAND",fixtureId,command:{type:"STRATEGY"|"TWEAK",value}}` or `{type:"SUB",out,in}`.
Receive: AUTHED, JOINED, FRAME (10 per second), EVENT, ACCEPTED, FULL_TIME, ERROR.
Your side comes from your club, never from the message. Nothing is released during a VAR check.

## Rewards
League: division match CR and XP. LoC Cup: 300 XP a round and the approved prizes.
Home club gets ticket income; the cup final gate is split.

## Limits
- ONE server instance only. A restart resumes live matches from the input log.
- `server/realtime/ws.js` is a small in-house WebSocket server. Consider the `ws`
  package and a TLS proxy before going public.
- Not load-tested with many simultaneous matches or viewers.
- `npm start` and the jobs were run here only with a test-only client, not `pg`.

## Not built
- World Cup, Quick Tourney, betting, transfers
- User lineups, suspensions, injuries, offside, corners, throw-ins
