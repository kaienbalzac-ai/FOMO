-- A player who wants something from his manager. Every talk has a deadline, and saying nothing is an answer too.
CREATE TABLE player_talks (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  club_id UUID NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  kind VARCHAR(10) NOT NULL CHECK (kind IN ('RAISE','CONTRACT','BENCHED','OFFER')),
  data JSONB NOT NULL,
  opened_at_utc TIMESTAMPTZ NOT NULL,
  expires_at_utc TIMESTAMPTZ NOT NULL,
  answer VARCHAR(12),            -- NULL while it is open; NONE when the time ran out
  result JSONB,
  answered_at_utc TIMESTAMPTZ,
  promise_until_utc TIMESTAMPTZ, -- a promise to let him play, still to be kept
  CHECK ((answer IS NULL) = (answered_at_utc IS NULL))
);
CREATE INDEX player_talks_club ON player_talks (club_id, opened_at_utc DESC);
CREATE UNIQUE INDEX player_talks_open ON player_talks (player_id) WHERE answer IS NULL;
ALTER TABLE clubs ADD COLUMN talks_date DATE; -- the last day somebody could knock on the door

-- What the East stand's television perk brings
ALTER TABLE match_rewards ADD COLUMN tv_cr BIGINT NOT NULL DEFAULT 0 CHECK (tv_cr >= 0);

-- A national team is a club of its own that owns no players: they are called up from their clubs (World Cup)
ALTER TABLE clubs ADD COLUMN nation CHAR(2) UNIQUE CHECK (nation ~ '^[A-Z]{2}$');
ALTER TABLE clubs ADD COLUMN coach_user_id UUID REFERENCES users(id) ON DELETE SET NULL;
