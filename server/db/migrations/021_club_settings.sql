ALTER TABLE clubs
  ADD COLUMN logo_data TEXT,
  ADD COLUMN country_code CHAR(2) NOT NULL DEFAULT 'GB'
    CHECK (country_code ~ '^[A-Z]{2}$');
