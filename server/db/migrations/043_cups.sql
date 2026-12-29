-- Tournaments outside the league calendar: the daily Open, the Sunday Invitational and the World Cup.
CREATE TABLE cups (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind VARCHAR(8) NOT NULL CHECK (kind IN ('OPEN','INVITE','WORLD')),
  tier VARCHAR(8) NOT NULL DEFAULT 'ALL',      -- ROOKIE or PRO for the daily cups
  theme VARCHAR(10) NOT NULL DEFAULT 'KNOCKOUT' CHECK (theme IN ('KNOCKOUT','YOUTH','FORMATION','PENALTY','WORLD')),
  formation VARCHAR(16),                        -- the shape everyone plays in a FORMATION cup
  day DATE NOT NULL,
  status VARCHAR(8) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','PLAYING','DONE','SKIPPED')),
  winner_club_id UUID REFERENCES clubs(id) ON DELETE SET NULL,
  finished_at_utc TIMESTAMPTZ,
  announced_at_utc TIMESTAMPTZ,                 -- when Discord got the news
  UNIQUE (kind, tier, day)
);
CREATE TABLE cup_entries (
  cup_id BIGINT NOT NULL REFERENCES cups(id) ON DELETE CASCADE,
  club_id UUID NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  seed SMALLINT,
  group_no SMALLINT,
  place SMALLINT,                               -- 1, 2, 3 (both beaten semi-finalists), 5 for the quarter-finals...
  prize_cr BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY (cup_id, club_id)
);
CREATE INDEX cup_entries_club ON cup_entries (club_id);
CREATE TABLE cup_ties (
  fixture_id BIGINT PRIMARY KEY REFERENCES fixtures(id) ON DELETE CASCADE,
  cup_id BIGINT NOT NULL REFERENCES cups(id) ON DELETE CASCADE,
  stage VARCHAR(5) NOT NULL CHECK (stage IN ('GROUP','R16','QF','SF','FINAL')),
  slot SMALLINT NOT NULL,
  UNIQUE (cup_id, stage, slot)
);
-- Who may play the next Invitational: everyone who reached the last four of an Open that week
CREATE TABLE cup_invitations (
  club_id UUID NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  day DATE NOT NULL,
  PRIMARY KEY (club_id, day)
);

-- The players a nation has called up for one World Cup
CREATE TABLE nation_squads (
  cup_id BIGINT NOT NULL REFERENCES cups(id) ON DELETE CASCADE,
  club_id UUID NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  PRIMARY KEY (cup_id, player_id)
);
CREATE INDEX nation_squads_club ON nation_squads (club_id, cup_id);

-- These cups follow the calendar, not a season
ALTER TABLE fixtures DROP CONSTRAINT fixtures_season_check;
ALTER TABLE fixtures ADD CONSTRAINT fixtures_season_check CHECK (
  CASE WHEN competition = 'FRIENDLY' THEN season_id IS NULL AND matchday IS NULL AND league_id IS NULL
       WHEN competition IN ('QUICK','WORLD_CUP') THEN league_id IS NULL
       ELSE season_id IS NOT NULL AND matchday IS NOT NULL END);

-- Bot players come from all over the world, so every nation has players to choose from
UPDATE players p SET country_code = (ARRAY['MY','ID','TH','JP','KR','AU','SA','NZ','GB','IE','ES','FR','DE','IT','NL','PT','HR','BE','BR','AR','UY','CO','NG','GH','SN','MA','EG','CM','US','MX','CA','CR'])
    [1 + (('x' || substr(md5(p.id::text), 1, 7))::bit(28)::int % 32)]
  FROM clubs c WHERE c.id = p.club_id AND c.user_id IS NULL;

-- Diamonds: earned by playing, spent on looks
ALTER TABLE users ADD COLUMN diamonds INT NOT NULL DEFAULT 0 CHECK (diamonds >= 0);
CREATE TABLE diamond_ledger (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount INT NOT NULL CHECK (amount <> 0),
  reason VARCHAR(24) NOT NULL,
  deal_key VARCHAR(64),
  at_utc TIMESTAMPTZ NOT NULL,
  UNIQUE (user_id, deal_key)
);
