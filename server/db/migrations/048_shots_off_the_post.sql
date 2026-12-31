-- A shot can now hit the post or the bar
ALTER TABLE player_shots DROP CONSTRAINT player_shots_result_check;
ALTER TABLE player_shots ADD CONSTRAINT player_shots_result_check CHECK (result IN ('GOAL','SAVED','MISS','BLOCKED','POST'));
