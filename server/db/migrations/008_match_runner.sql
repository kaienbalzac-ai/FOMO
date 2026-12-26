ALTER TABLE matches
  ADD COLUMN home_pens INT, ADD COLUMN away_pens INT,
  ADD COLUMN winner_club_id UUID REFERENCES clubs(id),
  ADD COLUMN stats JSONB NOT NULL DEFAULT '{}'::jsonb;
-- last UTC date for which the daily pull toward neutral has been applied
ALTER TABLE players ADD COLUMN morale_date DATE;
CREATE INDEX league_entries_club ON league_entries (club_id);
CREATE INDEX fixtures_home ON fixtures (home_club_id, kickoff_utc);
CREATE INDEX fixtures_away ON fixtures (away_club_id, kickoff_utc);
