ALTER TABLE players
  ADD COLUMN energy INT NOT NULL DEFAULT 100 CHECK (energy BETWEEN 0 AND 100);

CREATE TABLE player_tasks (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  task_type VARCHAR(8) NOT NULL CHECK (task_type IN ('TRAIN','REST')),
  attribute VARCHAR(32),
  started_at TIMESTAMPTZ NOT NULL,
  finishes_at TIMESTAMPTZ NOT NULL,
  status VARCHAR(12) NOT NULL DEFAULT 'IN_PROGRESS' CHECK (status IN ('IN_PROGRESS','COMPLETED')),
  completed_at TIMESTAMPTZ,
  CHECK (finishes_at > started_at),
  CHECK ((task_type = 'TRAIN') = (attribute IS NOT NULL)),
  CHECK ((status = 'COMPLETED') = (completed_at IS NOT NULL))
);
CREATE UNIQUE INDEX player_tasks_one_active ON player_tasks(player_id) WHERE status = 'IN_PROGRESS';
CREATE INDEX player_tasks_owner_recent ON player_tasks(player_id, started_at DESC);
