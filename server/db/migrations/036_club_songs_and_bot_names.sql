-- The tune a club walks out to, see shared/songs.js. NULL means it has not chosen one.
ALTER TABLE clubs ADD COLUMN song TEXT
  CHECK (song ~ '^(BRASS|ORGAN|SYNTH|CHOIR):[0-8]{16}$');

-- Or five seconds of the manager's own music: a small WAV file as base64
CREATE TABLE club_song_clips (
  club_id UUID PRIMARY KEY REFERENCES clubs(id) ON DELETE CASCADE,
  clip TEXT NOT NULL CHECK (length(clip) <= 230000)
);

-- Bots were called "Bot 1A2B3C". Counting through the two word lists keeps the new names different from each other.
WITH bots AS (
  SELECT id, row_number() OVER (ORDER BY id) - 1 AS n FROM clubs WHERE user_id IS NULL AND name ~ '^Bot [0-9A-F]{6}$'
)
UPDATE clubs SET name =
    (ARRAY['Amber','Birch','Cedar','Dawn','Elder','Falcon','Glen','Harbour','Iron','Juniper','Knoll','Lake','Maple','Nettle','Oak','Pine','Quarry','River','Saffron','Thorn','Upper','Vale','Willow','Yarrow'])[1 + (n % 24)::int]
    || (ARRAY['bridge','brook','cliff','crest','dale','field','ford','gate','haven','mere','moor','mouth','port','ridge','shore','side','stead','stone','ton','wick'])[1 + ((n / 24 + n % 24 * 7) % 20)::int]
    || ' ' || (ARRAY['FC','United','City','Town','Rovers','Athletic','Wanderers','Albion'])[1 + ((n / 480 + n / 24 + n % 24) % 8)::int]
    || ' (Bot)'
  FROM bots WHERE bots.id = clubs.id;
