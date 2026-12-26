CREATE DOMAIN continent AS VARCHAR(16)
  CHECK (VALUE IN ('OCEANIA','ASIA','AFRICA','EUROPE','SOUTH_AMERICA','NORTH_AMERICA'));
CREATE DOMAIN division AS VARCHAR(16)
  CHECK (VALUE IN ('DIV_TERRA','DIV_ALLOY','DIV_COBALT','DIV_AETHER','DIV_APEX'));

CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  username VARCHAR(32) NOT NULL UNIQUE,
  level INT NOT NULL DEFAULT 1 CHECK (level BETWEEN 1 AND 200),
  current_xp INT NOT NULL DEFAULT 0 CHECK (current_xp >= 0),
  streak_count INT NOT NULL DEFAULT 0 CHECK (streak_count >= 0),
  last_streak_date DATE,
  freezes_earned INT NOT NULL DEFAULT 0 CHECK (freezes_earned BETWEEN 0 AND 5),
  freezes_bought INT NOT NULL DEFAULT 0 CHECK (freezes_bought BETWEEN 0 AND 5),
  streak_used_freeze BOOLEAN NOT NULL DEFAULT FALSE,
  discord_id VARCHAR(32) UNIQUE,
  talent_resets_left INT NOT NULL DEFAULT 3 CHECK (talent_resets_left BETWEEN 0 AND 3),
  talent_resets_date DATE,
  status_flags JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at_utc TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE auth_identities (
  provider VARCHAR(16) NOT NULL,
  subject VARCHAR(255) NOT NULL,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (provider, subject)
);

-- user_id NULL means a bot club
CREATE TABLE clubs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID UNIQUE REFERENCES users(id) ON DELETE SET NULL,
  name VARCHAR(48) NOT NULL,
  continent continent NOT NULL,
  current_division division NOT NULL DEFAULT 'DIV_TERRA',
  club_balance_cash BIGINT NOT NULL DEFAULT 1000000 CHECK (club_balance_cash >= 0),
  squad_slots_max INT NOT NULL DEFAULT 25 CHECK (squad_slots_max BETWEEN 25 AND 35),
  watchlist_slots_max INT NOT NULL DEFAULT 20 CHECK (watchlist_slots_max BETWEEN 20 AND 50),
  UNIQUE (id, continent)
);

CREATE TABLE players (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  club_id UUID REFERENCES clubs(id) ON DELETE SET NULL,
  name VARCHAR(64) NOT NULL,
  is_goalkeeper BOOLEAN NOT NULL DEFAULT FALSE,
  ovr INT NOT NULL CHECK (ovr BETWEEN 1 AND 100),
  attributes JSONB NOT NULL,
  injured_until_utc TIMESTAMPTZ,
  suspended_matches INT NOT NULL DEFAULT 0 CHECK (suspended_matches >= 0)
);
CREATE INDEX players_club_ovr ON players (club_id, ovr DESC);

-- Separate table so hidden attributes are never selected into client JSON by accident
CREATE TABLE player_hidden (
  player_id UUID PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
  consistency INT NOT NULL CHECK (consistency BETWEEN 1 AND 100),
  important_matches INT NOT NULL CHECK (important_matches BETWEEN 1 AND 100),
  injury_proneness INT NOT NULL CHECK (injury_proneness BETWEEN 1 AND 100),
  dirtiness INT NOT NULL CHECK (dirtiness BETWEEN 1 AND 100),
  versatility INT NOT NULL CHECK (versatility BETWEEN 1 AND 100)
);
