UPDATE players p
   SET attributes = p.attributes || (
     SELECT jsonb_object_agg(attribute, COALESCE((p.attributes->>attribute)::int, p.ovr))
       FROM unnest(CASE WHEN p.position='GK'
         THEN ARRAY['agility','handling','kicking','reflexes','throwing','decisions','leadership','positioning','teamwork','strength']
         ELSE ARRAY['aerial','crossing','dribbling','passing','shooting','tackling','technique','aggression','creativity',
                    'decisions','leadership','movement','positioning','teamwork','pace','stamina','strength']
       END) AS position_attributes(attribute)
   );

UPDATE players
   SET potential = ovr + mod(abs(hashtext(id::text || ':potential')::bigint), LEAST(99 - ovr, 20) + 1)::int
 WHERE ovr BETWEEN 1 AND 99;

INSERT INTO player_hidden(player_id, consistency, important_matches, injury_proneness, dirtiness, versatility)
SELECT p.id,
       (20 + mod(abs(hashtext(p.id::text || ':consistency')::bigint), 61))::int,
       (20 + mod(abs(hashtext(p.id::text || ':important_matches')::bigint), 61))::int,
       (20 + mod(abs(hashtext(p.id::text || ':injury_proneness')::bigint), 61))::int,
       (20 + mod(abs(hashtext(p.id::text || ':dirtiness')::bigint), 61))::int,
       (20 + mod(abs(hashtext(p.id::text || ':versatility')::bigint), 61))::int
  FROM players p
 WHERE NOT EXISTS (SELECT 1 FROM player_hidden h WHERE h.player_id=p.id);
