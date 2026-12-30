-- Players sold to the highest bidder. The money of the highest bid is taken at once and given back when somebody bids more.
CREATE TABLE auctions (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  seller_club_id UUID NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  start_cr BIGINT NOT NULL CHECK (start_cr > 0),
  wage_cr BIGINT NOT NULL CHECK (wage_cr >= 0), -- what he will earn at the club that wins
  top_cr BIGINT CHECK (top_cr >= start_cr),
  top_club_id UUID REFERENCES clubs(id) ON DELETE SET NULL,
  bids INT NOT NULL DEFAULT 0,
  status VARCHAR(9) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','SOLD','UNSOLD','CANCELLED')),
  opened_at_utc TIMESTAMPTZ NOT NULL,
  ends_at_utc TIMESTAMPTZ NOT NULL,
  closed_at_utc TIMESTAMPTZ,
  CHECK (top_club_id IS NULL OR top_club_id <> seller_club_id)
);
CREATE UNIQUE INDEX auctions_one_open ON auctions (player_id) WHERE status = 'OPEN';
CREATE INDEX auctions_open_end ON auctions (ends_at_utc) WHERE status = 'OPEN';
CREATE INDEX auctions_seller ON auctions (seller_club_id, status);
CREATE INDEX auctions_top ON auctions (top_club_id) WHERE status = 'OPEN';

CREATE TABLE auction_bids (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  auction_id BIGINT NOT NULL REFERENCES auctions(id) ON DELETE CASCADE,
  club_id UUID REFERENCES clubs(id) ON DELETE SET NULL,
  club_name VARCHAR(48) NOT NULL,
  amount_cr BIGINT NOT NULL CHECK (amount_cr > 0),
  at_utc TIMESTAMPTZ NOT NULL
);
CREATE INDEX auction_bids_latest ON auction_bids (auction_id, id DESC);
