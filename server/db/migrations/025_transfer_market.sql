ALTER TABLE players ADD COLUMN minimum_wage_cr BIGINT;

UPDATE players
   SET minimum_wage_cr = GREATEST(5000, floor(ovr / 5.0) * 5000)::bigint;

ALTER TABLE players
  ALTER COLUMN minimum_wage_cr SET NOT NULL,
  ADD CONSTRAINT players_minimum_wage_positive CHECK (minimum_wage_cr > 0);

CREATE TABLE market_listings (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  player_id UUID NOT NULL UNIQUE REFERENCES players(id) ON DELETE CASCADE,
  season_id INT REFERENCES seasons(id) ON DELETE CASCADE,
  asking_fee_cr BIGINT NOT NULL CHECK (asking_fee_cr >= 0),
  listed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE transfer_offers (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  player_id UUID NOT NULL REFERENCES players(id),
  buyer_club_id UUID NOT NULL REFERENCES clubs(id),
  amount_cr BIGINT NOT NULL CHECK (amount_cr >= 0),
  status VARCHAR(12) NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING','ACCEPTED','WITHDRAWN','REJECTED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX transfer_offers_one_pending
  ON transfer_offers(player_id, buyer_club_id) WHERE status='PENDING';
CREATE INDEX transfer_offers_buyer_recent ON transfer_offers(buyer_club_id, created_at DESC);
