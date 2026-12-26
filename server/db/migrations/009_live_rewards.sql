ALTER TABLE matches ADD COLUMN lease_owner VARCHAR(64), ADD COLUMN lease_until_utc TIMESTAMPTZ;

-- One row per club per match: proof that rewards were paid exactly once
CREATE TABLE match_rewards (
  fixture_id BIGINT NOT NULL REFERENCES fixtures(id),
  club_id UUID NOT NULL REFERENCES clubs(id),
  match_cr BIGINT NOT NULL CHECK (match_cr >= 0),
  ticket_cr BIGINT NOT NULL CHECK (ticket_cr >= 0),
  prize_cr BIGINT NOT NULL CHECK (prize_cr >= 0),
  xp INT NOT NULL CHECK (xp >= 0),
  attendance INT NOT NULL CHECK (attendance >= 0),
  PRIMARY KEY (fixture_id, club_id)
);
