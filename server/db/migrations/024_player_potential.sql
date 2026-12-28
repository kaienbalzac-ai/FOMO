ALTER TABLE players ADD COLUMN potential INT;

UPDATE players
   SET potential = LEAST(99, ovr + floor(random() * 21)::int);

ALTER TABLE players
  ALTER COLUMN potential SET NOT NULL,
  ADD CONSTRAINT players_potential_range CHECK (potential BETWEEN 1 AND 99);
