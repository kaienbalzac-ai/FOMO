-- One opponent report per club and match. It is ready once finishes_at_utc has passed.
CREATE TABLE match_preparations (
  club_id UUID NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  fixture_id BIGINT NOT NULL REFERENCES fixtures(id) ON DELETE CASCADE,
  started_at_utc TIMESTAMPTZ NOT NULL,
  finishes_at_utc TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (club_id, fixture_id),
  CHECK (finishes_at_utc >= started_at_utc)
);
