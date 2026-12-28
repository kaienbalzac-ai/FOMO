CREATE TABLE club_tactic_slots (
  club_id UUID NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  slot_index SMALLINT NOT NULL CHECK (slot_index BETWEEN 1 AND 3),
  formation_ip_id VARCHAR(24) NOT NULL
    CHECK (formation_ip_id IN ('3-4-3','3-5-2','3-4-2-1','4-3-3','4-4-2','4-4-2-DIAMOND','4-1-2-2-1','4-2-3-1','4-5-1','5-3-2','5-4-1')),
  formation_oop_id VARCHAR(24) NOT NULL
    CHECK (formation_oop_id IN ('3-4-3','3-5-2','3-4-2-1','4-3-3','4-4-2','4-4-2-DIAMOND','4-1-2-2-1','4-2-3-1','4-5-1','5-3-2','5-4-1')),
  style_id VARCHAR(32) NOT NULL
    CHECK (style_id IN ('TIKI_TAKA','GEGENPRESS','WING_PLAY','DIRECT_COUNTER_ATTACK','LOW_BLOCK')),
  instructions JSONB NOT NULL DEFAULT
    '{"inPossession":{"passingStyle":"MIXED","passingFocus":"MIXED","finalThird":[],"gkDistribution":"MIXED"},"outOfPossession":{"defensiveLine":"BALANCED","lineEngagement":"OWN_HALF","tackling":"NORMAL","offsideTrap":false,"timeWasting":false}}'::jsonb,
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (club_id, slot_index)
);

CREATE UNIQUE INDEX club_tactic_slots_one_primary
  ON club_tactic_slots (club_id) WHERE is_primary;

INSERT INTO club_tactic_slots(club_id, slot_index, formation_ip_id, formation_oop_id, style_id, is_primary)
SELECT club_id, 1, formation_id, formation_id, style_id, TRUE FROM club_tactics;

ALTER TABLE club_lineup_slots
  DROP CONSTRAINT club_lineup_slots_club_id_fkey,
  DROP CONSTRAINT club_lineup_slots_pkey,
  DROP CONSTRAINT club_lineup_slots_club_id_player_id_key,
  ADD COLUMN slot_index SMALLINT NOT NULL DEFAULT 1 CHECK (slot_index BETWEEN 1 AND 3),
  ADD COLUMN phase VARCHAR(3) NOT NULL DEFAULT 'IP' CHECK (phase IN ('IP','OOP'));

INSERT INTO club_lineup_slots(club_id, slot_id, player_id, x, y, slot_index, phase)
SELECT club_id, slot_id, player_id, x, y, slot_index, 'OOP'
  FROM club_lineup_slots WHERE phase='IP';

ALTER TABLE club_lineup_slots
  ADD PRIMARY KEY (club_id, slot_index, phase, slot_id),
  ADD UNIQUE (club_id, slot_index, phase, player_id),
  ADD CONSTRAINT club_lineup_slots_tactic_slot_fkey
    FOREIGN KEY (club_id, slot_index) REFERENCES club_tactic_slots(club_id, slot_index) ON DELETE CASCADE;

DROP TABLE club_tactics;
