ALTER TABLE users
  ADD COLUMN role VARCHAR(16) NOT NULL DEFAULT 'PLAYER'
    CHECK (role IN ('PLAYER', 'ADMIN'));

ALTER TABLE seasons
  ADD COLUMN status VARCHAR(12) NOT NULL DEFAULT 'ACTIVE'
    CHECK (status IN ('DRAFT', 'ACTIVE', 'COMPLETE')),
  ADD COLUMN started_at_utc TIMESTAMPTZ,
  ADD COLUMN started_by_user_id UUID REFERENCES users(id);

UPDATE seasons SET status = 'COMPLETE' WHERE settled_at_utc IS NOT NULL;

CREATE TABLE admin_audit_log (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  admin_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  action_type VARCHAR(48) NOT NULL,
  target_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  target_player_id UUID REFERENCES players(id) ON DELETE SET NULL,
  season_id INT REFERENCES seasons(id) ON DELETE SET NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(metadata) = 'object'),
  created_at_utc TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX admin_audit_log_created ON admin_audit_log (created_at_utc DESC);
CREATE INDEX admin_audit_log_actor ON admin_audit_log (admin_user_id, id DESC);

CREATE TABLE admin_grants (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  granted_by_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  grant_type VARCHAR(32) NOT NULL
    CHECK (grant_type ~ '^[A-Z][A-Z0-9_]{0,31}$'),
  amount BIGINT CHECK (amount IS NULL OR amount > 0),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(payload) = 'object'),
  reason TEXT NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 500),
  idempotency_key VARCHAR(128) NOT NULL,
  created_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (grant_type NOT IN ('CR', 'XP') OR (amount IS NOT NULL AND amount > 0)),
  UNIQUE (granted_by_user_id, idempotency_key)
);
CREATE INDEX admin_grants_user ON admin_grants (user_id, id DESC);
