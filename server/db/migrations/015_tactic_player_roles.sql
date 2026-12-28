ALTER TABLE club_tactic_slots
  ADD COLUMN player_tactics JSONB NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(player_tactics) = 'object');
