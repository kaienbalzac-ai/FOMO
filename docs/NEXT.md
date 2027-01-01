# Next

Built on 30 December 2026: player talks, daily cups with Discord news, the World Cup, diamonds with stadium looks, passes, and the assistant that follows written orders.

The owner's review of 30 December: real offside with a VAR that measures it, one shirt colour, sheets over the live match, roles with an effect, dragging players, a shorter Club Hub, a new trophy room and whistle. The game is in English only.

The owner's second review of 30 December: a new page before the match (one minute, drag to any place), BUY without scouting, auctions with the seller's own price, and three rows of midfield (AMF, CMF, DMF).

The owner's videos of 31 December: new players that run, slide, fall and cheer, words over the pitch, big pictures for goals, cards, flags, penalties and changes, a match day and a full-time scene, and a VAR that follows the real rules.

The owner's engine notes of 31 December (engine 0.20.0): throw-ins, balls cut out in the lane, loose touches, blocks and deflections, rebounds, corners claimed or punched, keepers who come out, advantage, knocks and injuries, added time, cards for time wasting, a home edge from the stadium, wind, fresh legs, teams unsettled by a new formation, and bots that change their plan (`assistant.bots` in `config/balance.json`). An injury in a league or cup match costs one to three daily matches (`knock.missMatches`). Corners and goal kicks from every ball behind, pauses for fouls and cards, men who fall and get up, a referee who whistles and points, players who wait for the VAR, team celebrations (and a bigger one for a goal at the end), and added time from what stopped the match.  Full replays from an earlier engine are gone; finals are kept.

After his test on 31 December (engine 0.22.0): the ball is really dead at a restart (`engine/deadBall.js`: who stands where, by the laws), gestures while they wait, a linesman's flag, arguing with the referee. Unexpected things (`play.drama`): a hand on the line, elbows, dives, scuffles, shirts off, the post, the goalkeeper up for the last corner, five seconds for time wasters (laws of 2026/27). Players judge better (`play.sense`): clear in front of goal they shoot, near their own goal they do not play a marked man. Spacing (`play.shape`): three stay behind the ball, two offer a pass, nobody shares a spot; a side that does not press high waits in its block. A match lasts about eight minutes.

His 19-part specification of 1 January (engine 0.23.0). It asked for a second engine in TypeScript; what was missing was built into the one that exists, which already ran without a screen and from a seed. New: the plain view with the whole pitch (`app/src/screens/ClassicPitch.js`, `MatchStage.js`, helpers in `app/src/matchView.js`), full screen on its side, ends that change at half time (the picture is turned, the engine keeps one direction), highlights only (`engine.highlight()`, `live.fast`), a match against a bot that waits while a panel is open (`live.holdSeconds`), everyone frozen at a check, room between players, a goalkeeper who comes out only one against one (`play.sweep`), marking on the goal side in the box, ten men who close the hole, up to three opponents to watch (`MARK`), width, energy that depends on running, expected goals by his table, a timeline, momentum, and a test layer for the test account. His checklist is `tests/spec.test.js`.
Left out of it: 60 steps a second (20, with the picture smoothed between them), a list of three takers for each kick (one is chosen, and the best man on the pitch is next), a medical building (there is none in the game), and a throw-in taker who is always a full-back (it is the nearest man).

Built from his notes on 31 December: **ranked matches** (`shared/ranked.js`, `server/src/ranked.js`, `ranked` in `config/balance.json`: six tiers, four-week seasons, prizes and a softer start), **bonuses in contracts** (`contracts.clauses`), **special auctions** every four hours (`auctions.special`), a pitch that gets muddy in the rain, and six more player roles.
In ranked a player above the ability cap (75) plays at the cap. His notes asked for a limit on what a whole squad is worth; this keeps strong clubs in and still makes it fair.

To decide with the owner:
- A minute before each match: enough, or longer?
- Auctions: the time choices (5 minutes to a day), the steps of 5% and the limit of ten times a player's worth.
- Selling is still limited to three players a season and 14 days after signing, in auctions too. Test accounts have no limit.
- What a manager changes before a match counts for that match only. Should there be a SAVE button?

Waiting for the owner:
1. **Passes**: what the Client, Staff and Founder passes give. The types, the badge in the shop and `POST /admin/users/:id/passes/:pass` are ready.
2. **Discord**: the address of the channel's webhook, set as `DISCORD_WEBHOOK_URL` on the server. Without it nothing is posted.
3. **Sponsor names**: his own list for `config/sponsors.json`.
4. **Buying diamonds**: a payment service and prices. The shop says it is not open yet.

Known limits:
- The assistant reads orders with its own rules (`shared/orders.js`), not with an outside AI service. It gives back what it cannot read.
- Sound works only in the browser.
