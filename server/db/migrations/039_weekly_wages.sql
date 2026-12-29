-- Player wages build up each day and are paid every Monday (UTC). Nobody is charged for the time before this.
ALTER TABLE clubs
  ADD COLUMN wages_owed_cr BIGINT NOT NULL DEFAULT 0 CHECK (wages_owed_cr >= 0),
  ADD COLUMN wages_date DATE;
