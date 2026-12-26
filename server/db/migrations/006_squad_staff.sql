ALTER TABLE players
  ADD COLUMN position VARCHAR(3) NOT NULL CHECK (position IN ('GK','CB','FB','DM','CM','AM','W','ST')),
  ADD COLUMN avatar JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD CONSTRAINT players_gk_position CHECK (is_goalkeeper = (position = 'GK'));

CREATE TABLE staff (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  club_id UUID NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  role VARCHAR(20) NOT NULL CHECK (role IN ('TACTICAL_COACH','MEDICAL_OFFICER','SCOUT','FACILITY_ENGINEER')),
  tier INT NOT NULL CHECK (tier BETWEEN 1 AND 5),
  name VARCHAR(64) NOT NULL,
  salary_cr BIGINT NOT NULL CHECK (salary_cr > 0),
  UNIQUE (club_id, role)
);
