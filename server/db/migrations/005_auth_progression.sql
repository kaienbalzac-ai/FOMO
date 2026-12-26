ALTER TABLE users RENAME COLUMN streak_used_freeze TO streak_used_bought_freeze;
CREATE UNIQUE INDEX users_username_ci ON users (lower(username));
ALTER TABLE auth_identities ADD COLUMN password_hash TEXT;
ALTER TABLE clubs ADD COLUMN fans BIGINT NOT NULL DEFAULT 0 CHECK (fans >= 0);

CREATE TABLE sessions (
  token_hash CHAR(64) PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at_utc TIMESTAMPTZ NOT NULL
);
CREATE TABLE login_failures (
  username_lower VARCHAR(32) PRIMARY KEY,
  failures INT NOT NULL,
  locked_until_utc TIMESTAMPTZ
);
CREATE TABLE xp_ledger (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount INT NOT NULL CHECK (amount > 0),
  source VARCHAR(32) NOT NULL,
  created_at_utc TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE inbox_messages (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind VARCHAR(32) NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at_utc TIMESTAMPTZ NOT NULL DEFAULT now()
);
