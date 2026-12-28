ALTER TABLE players
  ADD COLUMN price_factor NUMERIC(4,3) NOT NULL
    DEFAULT (round((0.85 + random() * 0.30)::numeric, 3)),
  ADD CONSTRAINT players_price_factor_range CHECK (price_factor BETWEEN 0.85 AND 1.15);

UPDATE recruitment_market market
   SET asking_fee_cr = GREATEST(1000, ROUND(player.ovr * player.price_factor * 1000)::BIGINT)
  FROM players player
 WHERE player.id = market.player_id
   AND market.listing_type = 'TRANSFER_LIST';
