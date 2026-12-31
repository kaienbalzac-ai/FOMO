-- A lower wage in exchange for money when he does his job. The amount is fixed when he signs.
ALTER TABLE players ADD COLUMN clause_type VARCHAR(12) CHECK (clause_type IN ('GOAL','CLEAN_SHEET','APPEARANCE','CUP')), ADD COLUMN clause_cr BIGINT NOT NULL DEFAULT 0;
ALTER TABLE provisional_agreements ADD COLUMN clause_type VARCHAR(12), ADD COLUMN clause_cr BIGINT NOT NULL DEFAULT 0;
ALTER TABLE recruitment_offers ADD COLUMN clause_type VARCHAR(12), ADD COLUMN clause_cr BIGINT NOT NULL DEFAULT 0;

-- Every four hours a few special players are sold for an hour. They belong to nobody, so there is no seller.
ALTER TABLE auctions ALTER COLUMN seller_club_id DROP NOT NULL, ADD COLUMN special VARCHAR(10) CHECK (special IN ('WONDERKID','STAR'));
ALTER TABLE auctions ADD CONSTRAINT auctions_seller_check CHECK (seller_club_id IS NOT NULL OR special IS NOT NULL);
CREATE TABLE auction_drops (slot_utc TIMESTAMPTZ PRIMARY KEY);
