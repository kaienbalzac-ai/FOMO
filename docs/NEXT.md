# Next

Built on 30 December 2026: player talks, daily cups with Discord news, the World Cup, diamonds with stadium looks, passes, and the assistant that follows written orders.

The owner's review of 30 December: real offside with a VAR that measures it, one shirt colour, sheets over the live match, roles with an effect, dragging players, a shorter Club Hub, a new trophy room and whistle. The game is in English only.

The owner's second review of 30 December: a new page before the match (one minute, drag to any place), BUY without scouting, auctions with the seller's own price, and three rows of midfield (AMF, CMF, DMF).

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
