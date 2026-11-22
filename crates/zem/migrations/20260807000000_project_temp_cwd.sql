-- The auto/dynamically-set working directory for a session (e.g. the cwd
-- reported by a terminal pane). When the user has set a manual cwd, that wins;
-- otherwise consumers fall back to temp_cwd.
ALTER TABLE sessions ADD COLUMN temp_cwd TEXT;
