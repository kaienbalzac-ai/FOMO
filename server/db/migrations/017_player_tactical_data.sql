ALTER TABLE players
  ADD COLUMN traits JSONB NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(traits) = 'array');

UPDATE players
   SET traits = CASE
     WHEN position IN ('W', 'AM') AND COALESCE((attributes->>'dribbling')::int, 0) >= 60
       THEN '["CUTS_INSIDE"]'::jsonb
     WHEN position IN ('CM', 'AM', 'W') AND COALESCE((attributes->>'creativity')::int, 0) >= 60
       THEN '["TRIES_KILLER_BALLS"]'::jsonb
     WHEN position IN ('W', 'ST') AND COALESCE((attributes->>'movement')::int, 0) >= 60
       THEN '["BEATS_OFFSIDE_TRAP"]'::jsonb
     WHEN position IN ('DM', 'CM') AND COALESCE((attributes->>'decisions')::int, 0) >= 60
       THEN '["DICTATES_TEMPO"]'::jsonb
     WHEN position IN ('CB', 'FB', 'DM', 'CM') AND COALESCE((attributes->>'positioning')::int, 0) >= 60
       THEN '["STAYS_BACK"]'::jsonb
     ELSE '[]'::jsonb
   END;

ALTER TABLE matches
  ADD COLUMN data_hub JSONB NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(data_hub) = 'object');

CREATE TABLE club_player_partnerships (
  club_id UUID NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  player_a_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  player_b_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  adjacent_appearances INT NOT NULL DEFAULT 0 CHECK (adjacent_appearances >= 0),
  adjacent_minutes INT NOT NULL DEFAULT 0 CHECK (adjacent_minutes >= 0),
  PRIMARY KEY (club_id, player_a_id, player_b_id),
  CHECK (player_a_id < player_b_id)
);
