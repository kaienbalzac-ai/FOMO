-- Everyone starts with a small gift of diamonds
ALTER TABLE users ALTER COLUMN diamonds SET DEFAULT 60;
UPDATE users SET diamonds = diamonds + 60;

-- The looks a manager owns. Whoever already wears one keeps it.
CREATE TABLE user_looks (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  look VARCHAR(24) NOT NULL,
  got_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, look)
);
INSERT INTO user_looks(user_id, look) SELECT user_id, stadium_skin FROM clubs WHERE user_id IS NOT NULL AND stadium_skin <> 'MIDNIGHT';

-- Passes are given by an administrator
CREATE TABLE user_passes (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  pass VARCHAR(8) NOT NULL CHECK (pass IN ('CLIENT','STAFF','FOUNDER')),
  given_by UUID REFERENCES users(id) ON DELETE SET NULL,
  given_at_utc TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (user_id, pass)
);

-- The assistant: what the manager wrote, and how many more matches it will help in
ALTER TABLE clubs
  ADD COLUMN assistant_text VARCHAR(600),
  ADD COLUMN assistant_on BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN assistant_matches INT NOT NULL DEFAULT 10 CHECK (assistant_matches >= 0);
