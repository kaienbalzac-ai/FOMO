ALTER TABLE seasons ADD COLUMN settled_at_utc TIMESTAMPTZ;

-- Final standing of every club, and proof that prizes were paid once
CREATE TABLE season_results (
  season_id INT NOT NULL REFERENCES seasons(id),
  club_id UUID NOT NULL REFERENCES clubs(id),
  rank INT NOT NULL CHECK (rank BETWEEN 1 AND 14),
  division_from division NOT NULL,
  division_to division NOT NULL,
  prize_cr BIGINT NOT NULL CHECK (prize_cr >= 0),
  PRIMARY KEY (season_id, club_id)
);
