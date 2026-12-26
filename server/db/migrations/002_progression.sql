CREATE TABLE talent_unlocks (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  node_id INT NOT NULL CHECK (node_id BETWEEN 1 AND 200),
  unlocked_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, node_id)
);

CREATE TABLE stadium_stands (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  side VARCHAR(8) NOT NULL CHECK (side IN ('NORTH','SOUTH','EAST','WEST')),
  level INT NOT NULL DEFAULT 1 CHECK (level BETWEEN 1 AND 5),
  capacity INT NOT NULL DEFAULT 1250,
  upgrade_in_progress BOOLEAN NOT NULL DEFAULT FALSE,
  target_level INT CHECK (target_level BETWEEN 1 AND 5),
  construction_finish_utc TIMESTAMPTZ,
  PRIMARY KEY (user_id, side),
  CHECK (upgrade_in_progress = (target_level IS NOT NULL)),
  CHECK (upgrade_in_progress = (construction_finish_utc IS NOT NULL))
);

-- One claim of each kind per user per UTC day (backs test T4)
CREATE TABLE daily_claims (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  claim_date DATE NOT NULL,
  claim_type VARCHAR(16) NOT NULL CHECK (claim_type IN ('LOGIN','DISCORD','TRACK')),
  claimed_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, claim_date, claim_type)
);

CREATE TABLE idempotency_log (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  idempotency_key VARCHAR(128) NOT NULL,
  endpoint VARCHAR(64) NOT NULL,
  request_hash CHAR(64) NOT NULL,
  response_code INT NOT NULL,
  response_body JSONB NOT NULL,
  created_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, idempotency_key)
);

CREATE TABLE cr_ledger (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  club_id UUID NOT NULL REFERENCES clubs(id),
  amount BIGINT NOT NULL CHECK (amount <> 0),
  balance_after BIGINT NOT NULL CHECK (balance_after >= 0),
  reason VARCHAR(48) NOT NULL,
  created_at_utc TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX cr_ledger_club ON cr_ledger (club_id, id);
