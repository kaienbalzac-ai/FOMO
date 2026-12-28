CREATE TABLE scouting_jobs (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  scout_id UUID NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  started_at TIMESTAMPTZ NOT NULL,
  finishes_at TIMESTAMPTZ NOT NULL,
  status VARCHAR(12) NOT NULL DEFAULT 'IN_PROGRESS' CHECK (status IN ('IN_PROGRESS','COMPLETED')),
  completed_at TIMESTAMPTZ,
  CHECK (finishes_at > started_at),
  CHECK ((status = 'COMPLETED') = (completed_at IS NOT NULL))
);
CREATE UNIQUE INDEX scouting_one_active_job ON scouting_jobs(scout_id) WHERE status = 'IN_PROGRESS';
CREATE INDEX scouting_reports_by_scout ON scouting_jobs(scout_id, started_at DESC);
