-- The table is from 005; until now nothing read it. A key stops the same news being posted twice.
ALTER TABLE inbox_messages
  ADD COLUMN message_key VARCHAR(80),
  ADD COLUMN read_at_utc TIMESTAMPTZ,
  ADD CONSTRAINT inbox_messages_once UNIQUE (user_id, message_key);
CREATE INDEX inbox_messages_latest ON inbox_messages (user_id, created_at_utc DESC, id DESC);

-- What the board thinks of the manager. It changes how big the next bonuses are.
ALTER TABLE clubs ADD COLUMN board_confidence INT NOT NULL DEFAULT 50 CHECK (board_confidence BETWEEN 0 AND 100);

CREATE TABLE board_goals (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  season_id INT NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
  goal VARCHAR(16) NOT NULL CHECK (goal IN ('LEAGUE_RANK','HOME_WINS','YOUTH')),
  target INT NOT NULL CHECK (target > 0),
  reward_cr BIGINT NOT NULL CHECK (reward_cr >= 0),
  status VARCHAR(8) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','MET','MISSED')),
  from_utc TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (user_id, season_id, goal)
);

CREATE TABLE match_highlights (
  fixture_id BIGINT PRIMARY KEY REFERENCES fixtures(id) ON DELETE CASCADE,
  clips JSONB NOT NULL
);
