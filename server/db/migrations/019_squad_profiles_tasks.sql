ALTER TABLE players
  ADD COLUMN experience INT NOT NULL DEFAULT 0 CHECK (experience >= 0),
  ADD COLUMN personality VARCHAR(24) NOT NULL DEFAULT 'PROFESSIONAL'
    CHECK (personality IN ('PROFESSIONAL','LEADER','AMBITIOUS','LOYAL','CALM','FIERY')),
  ADD COLUMN preferred_foot_rating INT NOT NULL DEFAULT 3 CHECK (preferred_foot_rating BETWEEN 1 AND 5),
  ADD COLUMN contract_months INT NOT NULL DEFAULT 12 CHECK (contract_months >= 0);

CREATE TABLE player_awards (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  award_name VARCHAR(64) NOT NULL,
  category VARCHAR(24) NOT NULL CHECK (category IN ('TEAM','INDIVIDUAL')),
  season_label VARCHAR(24) NOT NULL,
  awarded_at_utc TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX player_awards_player ON player_awards(player_id, awarded_at_utc DESC);

CREATE TABLE squad_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  club_id UUID NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  task_type VARCHAR(8) NOT NULL CHECK (task_type IN ('TRAINING','REST')),
  duration_hours INT NOT NULL CHECK (duration_hours IN (1,3,7)),
  completed_at_utc TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE squad_task_players (
  task_id UUID NOT NULL REFERENCES squad_tasks(id) ON DELETE CASCADE,
  player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  PRIMARY KEY (task_id, player_id)
);
