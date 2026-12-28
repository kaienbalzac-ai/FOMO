ALTER TABLE clubs
  ADD COLUMN wage_budget_cr BIGINT NOT NULL DEFAULT 20000 CHECK (wage_budget_cr >= 0);

ALTER TABLE players
  ADD COLUMN age INT NOT NULL DEFAULT 22 CHECK (age BETWEEN 15 AND 45),
  ADD COLUMN country_code CHAR(2) NOT NULL DEFAULT 'GB' CHECK (country_code ~ '^[A-Z]{2}$'),
  ADD COLUMN energy NUMERIC(4,1) NOT NULL DEFAULT 100 CHECK (energy BETWEEN 0 AND 100),
  ADD COLUMN potential INT NOT NULL DEFAULT 60 CHECK (potential BETWEEN 1 AND 100),
  ADD COLUMN wage_cr BIGINT NOT NULL DEFAULT 100 CHECK (wage_cr >= 0);

UPDATE players SET potential = LEAST(99, GREATEST(ovr, ovr + 8));

CREATE TABLE recruitment_market (
  player_id UUID PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
  listing_type VARCHAR(16) NOT NULL CHECK (listing_type IN ('FREE_AGENT','TRANSFER_LIST')),
  asking_fee_cr BIGINT NOT NULL DEFAULT 0 CHECK (asking_fee_cr >= 0),
  listed_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((listing_type = 'FREE_AGENT') = (asking_fee_cr = 0))
);

INSERT INTO recruitment_market(player_id, listing_type, asking_fee_cr)
SELECT p.id, 'TRANSFER_LIST', GREATEST(1000, p.ovr * 1000)
  FROM players p
  JOIN clubs c ON c.id = p.club_id
 WHERE c.user_id IS NULL;

INSERT INTO players(name, position, is_goalkeeper, ovr, attributes, age, country_code, potential, wage_cr)
VALUES
  ('Aren Valewick', 'ST', FALSE, 56, '{"shooting":58,"movement":57,"pace":55}', 20, 'GB', 77, 350),
  ('Cato Nordby', 'W', FALSE, 60, '{"pace":64,"dribbling":62,"crossing":58}', 22, 'NO', 76, 420),
  ('Luko Vantovan', 'CM', FALSE, 58, '{"passing":61,"stamina":60,"decisions":59}', 19, 'IE', 79, 380),
  ('Sefa Kestmont', 'CB', FALSE, 55, '{"tackling":60,"aerial":59,"strength":58}', 24, 'GH', 68, 300),
  ('Mavi Orvix', 'GK', TRUE, 57, '{"handling":60,"reflexes":61,"agility":58}', 21, 'SE', 75, 330),
  ('Pax Drayford', 'AM', FALSE, 62, '{"creativity":66,"passing":63,"technique":64}', 23, 'FR', 78, 500),
  ('Yaro Pellaby', 'FB', FALSE, 54, '{"pace":58,"crossing":56,"tackling":55}', 18, 'NG', 76, 280),
  ('Rafe Solwyn', 'DM', FALSE, 59, '{"tackling":63,"positioning":62,"stamina":61}', 25, 'ES', 69, 440);

INSERT INTO recruitment_market(player_id, listing_type, asking_fee_cr)
SELECT id, 'FREE_AGENT', 0 FROM players WHERE club_id IS NULL;

CREATE TABLE scouting_reports (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  scout_id UUID REFERENCES staff(id) ON DELETE SET NULL,
  duration_hours INT NOT NULL CHECK (duration_hours BETWEEN 1 AND 4),
  scouted_percent INT NOT NULL CHECK (scouted_percent BETWEEN 25 AND 100),
  status VARCHAR(16) NOT NULL DEFAULT 'SCOUTED' CHECK (status IN ('SCOUTED','SHORTLISTED','REJECTED')),
  updated_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, player_id)
);

CREATE TABLE recruitment_offers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  offer_type VARCHAR(8) NOT NULL CHECK (offer_type IN ('TRANSFER','LOAN')),
  fee_cr BIGINT NOT NULL CHECK (fee_cr >= 0),
  wage_cr BIGINT NOT NULL CHECK (wage_cr > 0),
  status VARCHAR(12) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','ACCEPTED','REJECTED','WITHDRAWN')),
  created_at_utc TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX recruitment_offers_active ON recruitment_offers(user_id, status);

CREATE TABLE provisional_agreements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  fee_cr BIGINT NOT NULL CHECK (fee_cr >= 0),
  wage_cr BIGINT NOT NULL CHECK (wage_cr > 0),
  status VARCHAR(12) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','COMPLETED')),
  created_at_utc TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX provisional_agreements_pending ON provisional_agreements(user_id, player_id) WHERE status = 'PENDING';

CREATE TABLE recruitment_history (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  player_id UUID REFERENCES players(id) ON DELETE SET NULL,
  player_name VARCHAR(64) NOT NULL,
  event_type VARCHAR(16) NOT NULL CHECK (event_type IN ('SIGNING','TRANSFER','LOAN')),
  fee_cr BIGINT NOT NULL CHECK (fee_cr >= 0),
  wage_cr BIGINT NOT NULL CHECK (wage_cr >= 0),
  completed_at_utc TIMESTAMPTZ NOT NULL DEFAULT now()
);
