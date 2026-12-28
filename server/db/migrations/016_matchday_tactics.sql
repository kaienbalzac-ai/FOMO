ALTER TABLE players
  ADD COLUMN preferred_foot VARCHAR(5) NOT NULL DEFAULT 'RIGHT'
    CHECK (preferred_foot IN ('LEFT', 'RIGHT'));

UPDATE players
   SET preferred_foot = CASE WHEN get_byte(uuid_send(id), 15) % 2 = 0 THEN 'LEFT' ELSE 'RIGHT' END;

ALTER TABLE club_tactic_slots
  ADD COLUMN opposition_instructions JSONB NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(opposition_instructions) = 'array'
      AND jsonb_array_length(opposition_instructions) <= 12),
  ADD COLUMN set_piece_plan JSONB NOT NULL DEFAULT
    '{"attackingCorner":["AERIAL_THREAT","CREATOR","EDGE_OF_BOX","STAY_BACK"],"defendingCorner":["AERIAL_THREAT","STAY_BACK","EDGE_OF_BOX","CREATOR"],"cornerTaker":"CREATOR","freeKickTaker":"CREATOR","penaltyTaker":"EDGE_OF_BOX"}'::jsonb
    CHECK (jsonb_typeof(set_piece_plan) = 'object'),
  ADD COLUMN captain_priority JSONB NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(captain_priority) = 'array' AND jsonb_array_length(captain_priority) <= 4);
