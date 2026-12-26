CREATE TABLE seasons (
  id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  year INT NOT NULL,
  number INT NOT NULL CHECK (number BETWEEN 1 AND 13),
  starts_utc TIMESTAMPTZ NOT NULL,
  days INT NOT NULL DEFAULT 28 CHECK (days > 0),
  UNIQUE (year, number)
);

CREATE TABLE leagues (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  season_id INT NOT NULL REFERENCES seasons(id),
  continent continent NOT NULL,
  division division NOT NULL,
  group_no INT NOT NULL CHECK (group_no > 0),
  UNIQUE (season_id, continent, division, group_no),
  UNIQUE (id, season_id, continent)
);

-- slot 1..14 caps group size; one league per club per season, same continent only
CREATE TABLE league_entries (
  league_id BIGINT NOT NULL,
  season_id INT NOT NULL,
  continent continent NOT NULL,
  club_id UUID NOT NULL,
  slot INT NOT NULL CHECK (slot BETWEEN 1 AND 14),
  wins INT NOT NULL DEFAULT 0, draws INT NOT NULL DEFAULT 0, losses INT NOT NULL DEFAULT 0,
  goals_for INT NOT NULL DEFAULT 0, goals_against INT NOT NULL DEFAULT 0,
  points INT NOT NULL DEFAULT 0,
  PRIMARY KEY (league_id, club_id),
  UNIQUE (league_id, slot),
  UNIQUE (season_id, club_id),
  FOREIGN KEY (league_id, season_id, continent) REFERENCES leagues (id, season_id, continent),
  FOREIGN KEY (club_id, continent) REFERENCES clubs (id, continent)
);

CREATE TABLE fixtures (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  season_id INT NOT NULL REFERENCES seasons(id),
  competition VARCHAR(12) NOT NULL
    CHECK (competition IN ('LEAGUE','PLAYOFF','LOC_CUP','ULC','WORLD_CUP','QUICK')),
  league_id BIGINT,
  matchday INT NOT NULL CHECK (matchday BETWEEN 1 AND 28),
  home_club_id UUID NOT NULL REFERENCES clubs(id),
  away_club_id UUID NOT NULL REFERENCES clubs(id),
  kickoff_utc TIMESTAMPTZ NOT NULL,
  status VARCHAR(12) NOT NULL DEFAULT 'SCHEDULED'
    CHECK (status IN ('SCHEDULED','LIVE','FINISHED','VOID')),
  CHECK (home_club_id <> away_club_id),
  CHECK (competition <> 'LEAGUE' OR (league_id IS NOT NULL AND matchday <= 26)),
  FOREIGN KEY (league_id, home_club_id) REFERENCES league_entries (league_id, club_id),
  FOREIGN KEY (league_id, away_club_id) REFERENCES league_entries (league_id, club_id)
);
CREATE UNIQUE INDEX fixtures_league_pair ON fixtures (league_id, home_club_id, away_club_id)
  WHERE competition = 'LEAGUE';
CREATE UNIQUE INDEX fixtures_league_home_day ON fixtures (league_id, matchday, home_club_id)
  WHERE competition = 'LEAGUE';
CREATE UNIQUE INDEX fixtures_league_away_day ON fixtures (league_id, matchday, away_club_id)
  WHERE competition = 'LEAGUE';
CREATE INDEX fixtures_due ON fixtures (kickoff_utc) WHERE status = 'SCHEDULED';
