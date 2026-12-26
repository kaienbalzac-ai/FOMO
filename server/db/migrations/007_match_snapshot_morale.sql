-- Server-only snapshot (includes hidden attributes); needed with seed + inputs to replay
ALTER TABLE matches ADD COLUMN setup JSONB NOT NULL;
ALTER TABLE players ADD COLUMN morale NUMERIC(4,1) NOT NULL DEFAULT 50 CHECK (morale BETWEEN 0 AND 100);
