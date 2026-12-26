-- seed is server-only; never send it to clients
CREATE TABLE matches (
  fixture_id BIGINT PRIMARY KEY REFERENCES fixtures(id),
  seed BYTEA NOT NULL,
  engine_version VARCHAR(16) NOT NULL,
  config_version VARCHAR(32) NOT NULL,
  home_goals INT NOT NULL DEFAULT 0 CHECK (home_goals >= 0),
  away_goals INT NOT NULL DEFAULT 0 CHECK (away_goals >= 0),
  started_at_utc TIMESTAMPTZ,
  finished_at_utc TIMESTAMPTZ
);

CREATE TABLE match_lineups (
  fixture_id BIGINT NOT NULL REFERENCES fixtures(id),
  club_id UUID NOT NULL REFERENCES clubs(id),
  player_id UUID NOT NULL REFERENCES players(id),
  is_starter BOOLEAN NOT NULL,
  controlled_by VARCHAR(4) NOT NULL CHECK (controlled_by IN ('USER','BOT')),
  PRIMARY KEY (fixture_id, player_id)
);

-- Live tactic changes, needed with the seed to replay a match
CREATE TABLE match_inputs (
  fixture_id BIGINT NOT NULL REFERENCES matches(fixture_id),
  seq INT NOT NULL,
  tick INT NOT NULL CHECK (tick >= 0),
  club_id UUID NOT NULL REFERENCES clubs(id),
  command JSONB NOT NULL,
  PRIMARY KEY (fixture_id, seq)
);

CREATE TABLE match_events (
  fixture_id BIGINT NOT NULL REFERENCES matches(fixture_id),
  seq INT NOT NULL,
  tick INT NOT NULL CHECK (tick >= 0),
  event_type VARCHAR(24) NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  PRIMARY KEY (fixture_id, seq)
);
