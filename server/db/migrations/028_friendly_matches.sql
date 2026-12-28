-- Friendlies belong to no season, so nothing that works per season can ever count them
ALTER TABLE fixtures
  ALTER COLUMN season_id DROP NOT NULL,
  ALTER COLUMN matchday DROP NOT NULL,
  DROP CONSTRAINT fixtures_competition_check,
  ADD CONSTRAINT fixtures_competition_check
    CHECK (competition IN ('LEAGUE','PLAYOFF','LOC_CUP','ULC','WORLD_CUP','QUICK','FRIENDLY')),
  ADD CONSTRAINT fixtures_season_check CHECK (
    CASE WHEN competition = 'FRIENDLY' THEN season_id IS NULL AND matchday IS NULL AND league_id IS NULL
         ELSE season_id IS NOT NULL AND matchday IS NOT NULL END);

-- proposed_by_club_id is whoever named the current time; only the other club can accept or decline.
-- proposed_kickoff_utc NULL means "shortly after it is accepted".
CREATE TABLE friendly_challenges (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  challenger_club_id UUID NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  opponent_club_id UUID NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  proposed_by_club_id UUID NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  status VARCHAR(12) NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING','SCHEDULED','DECLINED','CANCELLED','COMPLETED')),
  proposed_kickoff_utc TIMESTAMPTZ,
  fixture_id BIGINT UNIQUE REFERENCES fixtures(id),
  created_at_utc TIMESTAMPTZ NOT NULL,
  updated_at_utc TIMESTAMPTZ NOT NULL,
  CHECK (challenger_club_id <> opponent_club_id),
  CHECK (proposed_by_club_id IN (challenger_club_id, opponent_club_id)),
  CHECK ((status IN ('SCHEDULED','COMPLETED')) = (fixture_id IS NOT NULL))
);
-- One open friendly per pair of clubs, whoever asked
CREATE UNIQUE INDEX friendly_challenges_open_pair ON friendly_challenges
  (LEAST(challenger_club_id, opponent_club_id), GREATEST(challenger_club_id, opponent_club_id))
  WHERE status IN ('PENDING','SCHEDULED');
CREATE INDEX friendly_challenges_challenger ON friendly_challenges (challenger_club_id, updated_at_utc DESC);
CREATE INDEX friendly_challenges_opponent ON friendly_challenges (opponent_club_id, updated_at_utc DESC);
