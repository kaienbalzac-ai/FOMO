-- A formation is now either a preset name or GRID: plus the ten outfield cells it uses.
-- The server checks the cells; the database only keeps the shape of the text honest.
ALTER TABLE club_tactic_slots
  DROP CONSTRAINT club_tactic_slots_formation_ip_id_check,
  DROP CONSTRAINT club_tactic_slots_formation_oop_id_check,
  ALTER COLUMN formation_ip_id TYPE VARCHAR(80),
  ALTER COLUMN formation_oop_id TYPE VARCHAR(80),
  ADD CONSTRAINT club_tactic_slots_formation_ip_id_check CHECK (formation_ip_id ~ '^([0-9A-Z-]{5,24}|GRID:[A-Z]{2,4}(,[A-Z]{2,4}){9})$'),
  ADD CONSTRAINT club_tactic_slots_formation_oop_id_check CHECK (formation_oop_id ~ '^([0-9A-Z-]{5,24}|GRID:[A-Z]{2,4}(,[A-Z]{2,4}){9})$');

-- Length agreed when a player signs
ALTER TABLE provisional_agreements ADD COLUMN contract_years INT NOT NULL DEFAULT 1 CHECK (contract_years BETWEEN 1 AND 3);
ALTER TABLE recruitment_offers ADD COLUMN contract_years INT NOT NULL DEFAULT 1 CHECK (contract_years BETWEEN 1 AND 3);
