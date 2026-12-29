-- One row per player per official match actually played. Rating and the newer counts are NULL for matches
-- played before the engine recorded them.
CREATE TABLE player_match_stats (
  fixture_id BIGINT NOT NULL REFERENCES fixtures(id) ON DELETE CASCADE,
  player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  club_id UUID NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  minutes NUMERIC(5,1) NOT NULL CHECK (minutes > 0),
  goals INT NOT NULL DEFAULT 0,
  shots INT NOT NULL DEFAULT 0,
  assists INT,
  tackles INT,
  saves INT,
  rating NUMERIC(3,1) CHECK (rating BETWEEN 3 AND 10),
  PRIMARY KEY (fixture_id, player_id)
);
CREATE INDEX player_match_stats_player ON player_match_stats (player_id);
CREATE INDEX player_match_stats_club ON player_match_stats (club_id);

CREATE TABLE club_match_stats (
  fixture_id BIGINT NOT NULL REFERENCES fixtures(id) ON DELETE CASCADE,
  club_id UUID NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  goals INT NOT NULL,
  conceded INT NOT NULL,
  on_target INT NOT NULL,
  possession_pct NUMERIC(4,1) NOT NULL,
  pass_pct NUMERIC(4,1) NOT NULL,
  chances NUMERIC(5,2),
  chances_against NUMERIC(5,2),
  tackles INT,
  PRIMARY KEY (fixture_id, club_id)
);

INSERT INTO player_match_stats(fixture_id, player_id, club_id, minutes, goals, shots, assists, tackles, saves, rating)
SELECT f.id, p.id, CASE WHEN x.side='home' THEN f.home_club_id ELSE f.away_club_id END,
       x."minutesPlayed", COALESCE(x.goals,0), COALESCE(x.shots,0), x.assists, x.tackles, x.saves, x.rating
  FROM fixtures f JOIN matches m ON m.fixture_id=f.id
  CROSS JOIN LATERAL jsonb_to_recordset(
    CASE WHEN jsonb_typeof(m.data_hub->'players')='array' THEN m.data_hub->'players' ELSE '[]'::jsonb END)
    AS x("playerId" uuid, side text, "minutesPlayed" numeric, goals int, shots int, assists int, tackles int, saves int, rating numeric)
  JOIN players p ON p.id=x."playerId"
 WHERE f.status='FINISHED' AND f.competition<>'FRIENDLY' AND x."minutesPlayed" > 0;

-- New young free agents are added once per season
ALTER TABLE seasons ADD COLUMN youth_added_at_utc TIMESTAMPTZ;
