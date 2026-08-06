-- The auto/dynamically-set working directory for a project (e.g. the cwd
-- reported by a terminal pane). When the user has set a manual cwd, that wins;
-- otherwise consumers fall back to temp_cwd.
ALTER TABLE projects ADD COLUMN temp_cwd TEXT;
