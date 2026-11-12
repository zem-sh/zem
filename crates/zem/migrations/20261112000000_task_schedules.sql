ALTER TABLE tasks
    ADD COLUMN schedule_json TEXT NOT NULL DEFAULT '{"type":"manual"}';

ALTER TABLE tasks
    ADD COLUMN schedule_user_id TEXT NOT NULL DEFAULT '';
