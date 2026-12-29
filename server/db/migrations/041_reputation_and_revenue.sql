-- Reputation: the part a club earns with results. The stadium and the division add the rest (shared/reputation.js).
ALTER TABLE clubs ADD COLUMN prestige NUMERIC(5,2) NOT NULL DEFAULT 5 CHECK (prestige BETWEEN 0 AND 45);

-- What the fans and the sponsors brought in with each match
ALTER TABLE match_rewards
  ADD COLUMN jersey_cr BIGINT NOT NULL DEFAULT 0 CHECK (jersey_cr >= 0),
  ADD COLUMN sponsor_cr BIGINT NOT NULL DEFAULT 0 CHECK (sponsor_cr >= 0),
  ADD COLUMN fans_gained INT NOT NULL DEFAULT 0;

-- A better known club has room for more sponsors
ALTER TABLE sponsorship_contracts DROP CONSTRAINT sponsorship_contracts_slot_check;
ALTER TABLE sponsorship_contracts ADD CONSTRAINT sponsorship_contracts_slot_check CHECK (slot BETWEEN 1 AND 6);

-- Friendlies that gave XP, so that only the first few of a day do
CREATE TABLE friendly_xp (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day DATE NOT NULL,
  n SMALLINT NOT NULL,
  PRIMARY KEY (user_id, day, n)
);
