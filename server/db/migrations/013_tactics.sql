CREATE TABLE club_tactics (
  club_id UUID PRIMARY KEY REFERENCES clubs(id) ON DELETE CASCADE,
  formation_id VARCHAR(24) NOT NULL DEFAULT '4-3-3'
    CHECK (formation_id IN ('3-4-3','3-5-2','3-4-2-1','4-3-3','4-4-2','4-4-2-DIAMOND','4-1-2-2-1','4-2-3-1','4-5-1','5-3-2','5-4-1')),
  style_id VARCHAR(32) NOT NULL DEFAULT 'TIKI_TAKA'
    CHECK (style_id IN ('TIKI_TAKA','GEGENPRESS','WING_PLAY','DIRECT_COUNTER_ATTACK','LOW_BLOCK')),
  updated_at_utc TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE club_lineup_slots (
  club_id UUID NOT NULL REFERENCES club_tactics(club_id) ON DELETE CASCADE,
  slot_id VARCHAR(8) NOT NULL,
  player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  x NUMERIC(5,2) NOT NULL CHECK (x BETWEEN 0 AND 105),
  y NUMERIC(5,2) NOT NULL CHECK (y BETWEEN 0 AND 68),
  PRIMARY KEY (club_id, slot_id),
  UNIQUE (club_id, player_id)
);
