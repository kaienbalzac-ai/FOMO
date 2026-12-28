ALTER TABLE squad_tasks
  ALTER COLUMN completed_at_utc DROP DEFAULT,
  ALTER COLUMN completed_at_utc DROP NOT NULL,
  ADD COLUMN started_at_utc TIMESTAMPTZ,
  ADD COLUMN finishes_at_utc TIMESTAMPTZ;

UPDATE squad_tasks
   SET started_at_utc = completed_at_utc - duration_hours * INTERVAL '1 hour',
       finishes_at_utc = completed_at_utc;

ALTER TABLE squad_tasks
  ALTER COLUMN started_at_utc SET DEFAULT now(),
  ALTER COLUMN started_at_utc SET NOT NULL,
  ALTER COLUMN finishes_at_utc SET DEFAULT now(),
  ALTER COLUMN finishes_at_utc SET NOT NULL,
  ADD CONSTRAINT squad_tasks_valid_timer CHECK (finishes_at_utc > started_at_utc);

CREATE INDEX squad_tasks_pending_by_club
  ON squad_tasks(club_id, finishes_at_utc) WHERE completed_at_utc IS NULL;
