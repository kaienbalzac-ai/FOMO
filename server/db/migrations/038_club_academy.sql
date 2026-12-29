-- A young player from a club's own academy. Only that club can see and sign him until the next season,
-- when anyone may.
ALTER TABLE recruitment_market ADD COLUMN academy_club_id UUID REFERENCES clubs(id) ON DELETE SET NULL;
CREATE INDEX recruitment_market_academy ON recruitment_market (academy_club_id) WHERE academy_club_id IS NOT NULL;
