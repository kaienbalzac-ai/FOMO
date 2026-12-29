-- Every move between clubs. Names are kept as they were on the day, because clubs change hands.
CREATE TABLE transfers (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  player_id UUID REFERENCES players(id) ON DELETE SET NULL,
  player_name VARCHAR(64) NOT NULL,
  position VARCHAR(3) NOT NULL,
  kind VARCHAR(8) NOT NULL CHECK (kind IN ('TRANSFER','FREE','LOAN')),
  from_club_id UUID REFERENCES clubs(id) ON DELETE SET NULL,
  from_name VARCHAR(48),
  to_club_id UUID REFERENCES clubs(id) ON DELETE SET NULL,
  to_name VARCHAR(48) NOT NULL,
  fee_cr BIGINT NOT NULL CHECK (fee_cr >= 0),
  cost_cr BIGINT CHECK (cost_cr >= 0), -- what the selling club once paid; NULL if it never bought him
  jackpot BOOLEAN NOT NULL DEFAULT FALSE,
  deal_key VARCHAR(64) UNIQUE,
  at_utc TIMESTAMPTZ NOT NULL
);
CREATE INDEX transfers_time ON transfers (at_utc DESC, id DESC);
CREATE INDEX transfers_from ON transfers (from_club_id, at_utc);
CREATE INDEX transfers_to ON transfers (to_club_id, at_utc);

INSERT INTO transfers(player_id, player_name, position, kind, to_club_id, to_name, fee_cr, at_utc)
SELECT h.player_id, h.player_name, p.position,
       CASE h.event_type WHEN 'LOAN' THEN 'LOAN' WHEN 'SIGNING' THEN 'FREE' ELSE 'TRANSFER' END,
       c.id, c.name, h.fee_cr, h.completed_at_utc
  FROM recruitment_history h JOIN clubs c ON c.user_id=h.user_id JOIN players p ON p.id=h.player_id
 ORDER BY h.completed_at_utc, h.id;

-- Where official shots came from and where they crossed the goal line. hit_y is metres from the middle of the
-- goal as the shooter sees it (right is positive); NULL for blocked shots and matches played before this.
CREATE TABLE player_shots (
  fixture_id BIGINT NOT NULL REFERENCES fixtures(id) ON DELETE CASCADE,
  n SMALLINT NOT NULL,
  player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  keeper_id UUID REFERENCES players(id) ON DELETE SET NULL,
  kind VARCHAR(10),
  x NUMERIC(4,1) NOT NULL,
  y NUMERIC(4,1) NOT NULL,
  hit_y NUMERIC(5,2),
  hit_z NUMERIC(5,2),
  quality NUMERIC(3,2) NOT NULL,
  result VARCHAR(8) NOT NULL CHECK (result IN ('GOAL','SAVED','MISS','BLOCKED')),
  PRIMARY KEY (fixture_id, n)
);
CREATE INDEX player_shots_player ON player_shots (player_id, fixture_id DESC);
CREATE INDEX player_shots_keeper ON player_shots (keeper_id, fixture_id DESC);

INSERT INTO player_shots(fixture_id, n, player_id, x, y, quality, result)
SELECT f.id, s.n, p.id, (s.shot->>'x')::numeric, (s.shot->>'y')::numeric, (s.shot->>'quality')::numeric, s.shot->>'result'
  FROM fixtures f JOIN matches m ON m.fixture_id=f.id
  CROSS JOIN LATERAL jsonb_array_elements(
    CASE WHEN jsonb_typeof(m.data_hub->'shots')='array' THEN m.data_hub->'shots' ELSE '[]'::jsonb END) WITH ORDINALITY AS s(shot, n)
  JOIN players p ON p.id=(s.shot->>'playerId')::uuid
 WHERE f.status='FINISHED' AND f.competition<>'FRIENDLY' AND s.shot->>'result' IN ('GOAL','SAVED','MISS','BLOCKED');

-- The awards night of a finished season, across every club in the world
CREATE TABLE season_awards (
  season_id INT NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
  award VARCHAR(16) NOT NULL CHECK (award IN ('GOLDEN_BALL','TOP_SCORER','YOUNG_PLAYER','KEEPER')),
  place SMALLINT NOT NULL,
  player_id UUID REFERENCES players(id) ON DELETE SET NULL,
  line JSONB NOT NULL,
  PRIMARY KEY (season_id, award, place)
);

ALTER TABLE clubs ADD COLUMN manager_photo TEXT;
