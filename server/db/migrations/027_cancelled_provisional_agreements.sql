ALTER TABLE provisional_agreements
  DROP CONSTRAINT provisional_agreements_status_check,
  ADD CONSTRAINT provisional_agreements_status_check
    CHECK (status IN ('PENDING','COMPLETED','CANCELLED'));

UPDATE provisional_agreements agreement
   SET status='CANCELLED'
  FROM players player
 WHERE agreement.player_id=player.id
   AND player.club_id IS NOT NULL
   AND agreement.status='PENDING';
