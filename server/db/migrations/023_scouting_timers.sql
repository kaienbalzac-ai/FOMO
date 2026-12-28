ALTER TABLE scouting_reports
  DROP CONSTRAINT scouting_reports_status_check,
  ADD COLUMN started_at_utc TIMESTAMPTZ,
  ADD COLUMN finishes_at_utc TIMESTAMPTZ,
  ADD COLUMN completed_at_utc TIMESTAMPTZ;

UPDATE scouting_reports
   SET started_at_utc = updated_at_utc - duration_hours * INTERVAL '1 hour',
       finishes_at_utc = updated_at_utc,
       completed_at_utc = updated_at_utc;

ALTER TABLE scouting_reports
  ALTER COLUMN started_at_utc SET NOT NULL,
  ALTER COLUMN finishes_at_utc SET NOT NULL,
  ADD CONSTRAINT scouting_reports_status_check
    CHECK (status IN ('SCOUTING','SCOUTED','SHORTLISTED','REJECTED')),
  ADD CONSTRAINT scouting_reports_valid_timer CHECK (finishes_at_utc > started_at_utc);

CREATE UNIQUE INDEX scouting_reports_one_job_per_scout
  ON scouting_reports(scout_id) WHERE status='SCOUTING';
