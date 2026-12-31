-- Ranked matches: a ladder of its own with points (RP), seasons of four weeks and prizes at the end.
ALTER TABLE fixtures DROP CONSTRAINT fixtures_competition_check;
ALTER TABLE fixtures ADD CONSTRAINT fixtures_competition_check
  CHECK (competition IN ('LEAGUE','PLAYOFF','LOC_CUP','ULC','WORLD_CUP','QUICK','FRIENDLY','RANKED'));
ALTER TABLE fixtures DROP CONSTRAINT fixtures_season_check;
ALTER TABLE fixtures ADD CONSTRAINT fixtures_season_check CHECK (
  CASE WHEN competition IN ('FRIENDLY','RANKED') THEN season_id IS NULL AND matchday IS NULL AND league_id IS NULL
       WHEN competition IN ('QUICK','WORLD_CUP') THEN league_id IS NULL
       ELSE season_id IS NOT NULL AND matchday IS NOT NULL END);

CREATE TABLE ranked_seasons (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  number INT NOT NULL UNIQUE,
  starts_utc TIMESTAMPTZ NOT NULL,
  ends_utc TIMESTAMPTZ NOT NULL,
  settled_at_utc TIMESTAMPTZ
);
CREATE TABLE ranked_profiles (
  season_id BIGINT NOT NULL REFERENCES ranked_seasons(id) ON DELETE CASCADE,
  club_id UUID NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  rp INT NOT NULL DEFAULT 0 CHECK (rp >= 0),
  peak_rp INT NOT NULL DEFAULT 0,
  wins INT NOT NULL DEFAULT 0,
  draws INT NOT NULL DEFAULT 0,
  losses INT NOT NULL DEFAULT 0,
  streak INT NOT NULL DEFAULT 0,
  reached_at_utc TIMESTAMPTZ NOT NULL,          -- when he got to these points: the first one there is ahead
  place INT,                                    -- set when the season is over
  prize_cr BIGINT,
  prize_diamonds INT,
  PRIMARY KEY (season_id, club_id)
);
CREATE INDEX ranked_profiles_table ON ranked_profiles (season_id, rp DESC, reached_at_utc);
CREATE TABLE ranked_queue (
  club_id UUID PRIMARY KEY REFERENCES clubs(id) ON DELETE CASCADE,
  queued_at_utc TIMESTAMPTZ NOT NULL,
  seen_at_utc TIMESTAMPTZ NOT NULL              -- the app is still open and waiting
);
CREATE TABLE ranked_matches (
  fixture_id BIGINT PRIMARY KEY REFERENCES fixtures(id) ON DELETE CASCADE,
  season_id BIGINT NOT NULL REFERENCES ranked_seasons(id) ON DELETE CASCADE,
  bot BOOLEAN NOT NULL,
  home_before INT,                              -- NULL for a bot
  away_before INT,
  home_delta INT,
  away_delta INT,
  home_cr INT NOT NULL DEFAULT 0,
  away_cr INT NOT NULL DEFAULT 0
);
CREATE INDEX ranked_matches_season ON ranked_matches (season_id);
