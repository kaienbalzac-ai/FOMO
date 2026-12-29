-- How well a squad knows each way of playing it has used. Areas are listed in shared/understanding.js.
CREATE TABLE club_understanding (
  club_id UUID NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  area VARCHAR(16) NOT NULL,
  choice VARCHAR(200) NOT NULL,
  level NUMERIC(4,1) NOT NULL CHECK (level BETWEEN 0 AND 100),
  PRIMARY KEY (club_id, area, choice)
);
ALTER TABLE clubs ADD COLUMN last_drill_date DATE;

-- While a loan is ACTIVE the player's club_id is the borrower; he goes back when the season is settled
CREATE TABLE player_loans (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  owner_club_id UUID NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  borrower_club_id UUID NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  season_id INT NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
  fee_cr BIGINT NOT NULL DEFAULT 0 CHECK (fee_cr >= 0),
  owner_wage_cr BIGINT NOT NULL CHECK (owner_wage_cr >= 0),
  started_at_utc TIMESTAMPTZ NOT NULL,
  ended_at_utc TIMESTAMPTZ,
  CHECK (owner_club_id <> borrower_club_id)
);
CREATE UNIQUE INDEX player_loans_active ON player_loans (player_id) WHERE ended_at_utc IS NULL;
CREATE INDEX player_loans_owner ON player_loans (owner_club_id) WHERE ended_at_utc IS NULL;
CREATE INDEX player_loans_borrower ON player_loans (borrower_club_id) WHERE ended_at_utc IS NULL;
