-- NULL means managed since before the season (or a bot)
ALTER TABLE clubs ADD COLUMN managed_since_utc TIMESTAMPTZ;
ALTER TABLE season_results ADD COLUMN matches_managed INT NOT NULL DEFAULT 0;
ALTER TABLE seasons ADD COLUMN playoffs_drawn_at_utc TIMESTAMPTZ, ADD COLUMN streak_paid_at_utc TIMESTAMPTZ;

CREATE TABLE playoff_ties (
  fixture_id BIGINT PRIMARY KEY REFERENCES fixtures(id),
  season_id INT NOT NULL REFERENCES seasons(id),
  upper_club_id UUID NOT NULL REFERENCES clubs(id),
  lower_club_id UUID NOT NULL REFERENCES clubs(id),
  UNIQUE (season_id, upper_club_id),
  UNIQUE (season_id, lower_club_id)
);

-- Streak state as it stood at each claim, so a late payout job still ranks day 28 exactly
ALTER TABLE daily_claims ADD COLUMN streak_after INT, ADD COLUMN used_bought BOOLEAN, ADD COLUMN freezes_after INT;

CREATE TABLE streak_payouts (
  season_id INT NOT NULL REFERENCES seasons(id),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rank INT NOT NULL CHECK (rank BETWEEN 1 AND 100),
  streak INT NOT NULL,
  cr BIGINT NOT NULL CHECK (cr >= 0),
  PRIMARY KEY (season_id, user_id),
  UNIQUE (season_id, rank)
);
CREATE TABLE user_cosmetics (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  season_id INT NOT NULL REFERENCES seasons(id),
  cosmetic VARCHAR(32) NOT NULL,
  PRIMARY KEY (user_id, season_id, cosmetic)
);

CREATE TABLE ulc_entries (
  season_id INT NOT NULL REFERENCES seasons(id),
  club_id UUID NOT NULL REFERENCES clubs(id),
  seed INT NOT NULL,
  group_no INT,
  exit_prize_cr BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY (season_id, club_id),
  UNIQUE (season_id, seed)
);
CREATE TABLE ulc_fixtures (
  fixture_id BIGINT PRIMARY KEY REFERENCES fixtures(id),
  season_id INT NOT NULL REFERENCES seasons(id),
  stage VARCHAR(8) NOT NULL CHECK (stage IN ('GROUP','R16','QF','SF','FINAL')),
  slot INT NOT NULL,
  UNIQUE (season_id, stage, slot)
);
