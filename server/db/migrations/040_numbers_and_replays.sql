-- Shirt numbers: one to 99, each once in a club. A player who changes club leaves his number behind.
ALTER TABLE players ADD COLUMN shirt_number SMALLINT CHECK (shirt_number BETWEEN 1 AND 99);
CREATE UNIQUE INDEX players_shirt_number ON players (club_id, shirt_number) WHERE shirt_number IS NOT NULL;
CREATE FUNCTION leave_shirt_number() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.club_id IS DISTINCT FROM OLD.club_id THEN NEW.shirt_number := NULL; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER players_leave_shirt_number BEFORE UPDATE OF club_id ON players
  FOR EACH ROW EXECUTE FUNCTION leave_shirt_number();

-- Finals are kept for ever, as they were played: compressed positions, base64. Every other match is played
-- again from its seed when somebody watches it, and only during its own season.
CREATE TABLE match_replays (
  fixture_id BIGINT PRIMARY KEY REFERENCES fixtures(id) ON DELETE CASCADE,
  data TEXT NOT NULL
);
CREATE INDEX fixtures_by_competition ON fixtures (season_id, competition, matchday);

-- The look of a club's stadium. Every look exists for every stadium level.
ALTER TABLE clubs ADD COLUMN stadium_skin VARCHAR(16) NOT NULL DEFAULT 'MIDNIGHT';
