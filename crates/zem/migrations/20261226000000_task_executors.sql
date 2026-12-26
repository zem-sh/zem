ALTER TABLE tasks
    ADD COLUMN executor_json TEXT NOT NULL DEFAULT '{"type":"script"}';
