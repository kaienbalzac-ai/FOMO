CREATE TABLE sponsorship_contracts (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  slot SMALLINT NOT NULL CHECK (slot BETWEEN 1 AND 2),
  sponsor_id VARCHAR(24) NOT NULL,
  activated_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, slot),
  UNIQUE (user_id, sponsor_id)
);

CREATE TABLE sponsorship_mission_claims (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mission_id VARCHAR(32) NOT NULL,
  period_start DATE NOT NULL,
  claimed_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, mission_id, period_start)
);
