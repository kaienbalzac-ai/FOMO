-- The day the saved energy was last brought up to date. Energy comes back a little every day.
ALTER TABLE players ADD COLUMN energy_date DATE;
