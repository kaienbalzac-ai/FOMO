-- Run on an empty migrated database. Rolls back at the end.
BEGIN;
CREATE FUNCTION must_fail(q TEXT, label TEXT) RETURNS TEXT LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE q; EXCEPTION WHEN integrity_constraint_violation THEN RETURN 'PASS ' || label; END;
  RAISE EXCEPTION 'FAIL %', label;
END $$;

INSERT INTO users(id, username) VALUES ('00000000-0000-0000-0000-000000000001','t');
INSERT INTO clubs(id, name, continent) VALUES
 ('00000000-0000-0000-0000-00000000000a','A','ASIA'),
 ('00000000-0000-0000-0000-00000000000b','B','ASIA'),
 ('00000000-0000-0000-0000-00000000000e','E','EUROPE');
INSERT INTO seasons(year, number, starts_utc) VALUES (2027,1,'2027-01-01Z');
INSERT INTO leagues(season_id, continent, division, group_no) VALUES (1,'ASIA','DIV_TERRA',1);
INSERT INTO league_entries(league_id, season_id, continent, club_id, slot) VALUES
 (1,1,'ASIA','00000000-0000-0000-0000-00000000000a',1),
 (1,1,'ASIA','00000000-0000-0000-0000-00000000000b',2);
INSERT INTO daily_claims VALUES ('00000000-0000-0000-0000-000000000001','2027-01-01','LOGIN');

SELECT must_fail($q$INSERT INTO daily_claims VALUES ('00000000-0000-0000-0000-000000000001','2027-01-01','LOGIN')$q$, 'double daily claim');
SELECT must_fail($q$UPDATE clubs SET club_balance_cash = -1$q$, 'negative CR');
SELECT must_fail($q$UPDATE users SET talent_resets_left = 5$q$, '5 resets');
SELECT must_fail($q$INSERT INTO league_entries(league_id, season_id, continent, club_id, slot) VALUES (1,1,'ASIA','00000000-0000-0000-0000-00000000000e',3)$q$, 'club from another continent');
SELECT must_fail($q$UPDATE league_entries SET slot = 15 WHERE slot = 2$q$, '15th slot');
SELECT must_fail($q$INSERT INTO fixtures(season_id, competition, league_id, matchday, home_club_id, away_club_id, kickoff_utc) VALUES (1,'LEAGUE',1,1,'00000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-00000000000e',now())$q$, 'league fixture with outsider');
ROLLBACK;
