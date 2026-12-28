-- The server checks style names against the balance file, so new styles need no migration
ALTER TABLE club_tactic_slots
  DROP CONSTRAINT club_tactic_slots_style_id_check,
  ADD CONSTRAINT club_tactic_slots_style_id_check CHECK (style_id ~ '^[A-Z][A-Z_]{2,31}$');
