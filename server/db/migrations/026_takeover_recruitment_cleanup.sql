DELETE FROM recruitment_market market
 USING players player, clubs club
 WHERE market.player_id=player.id
   AND player.club_id=club.id
   AND club.user_id IS NOT NULL
   AND market.listing_type='TRANSFER_LIST';

UPDATE recruitment_offers offer
   SET status='REJECTED'
  FROM players player
  JOIN clubs club ON club.id=player.club_id
 WHERE offer.player_id=player.id
   AND club.user_id IS NOT NULL
   AND offer.status='PENDING';
