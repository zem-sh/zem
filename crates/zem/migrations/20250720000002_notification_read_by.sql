-- Add per-user read status as JSON object
-- Format: NULL = unread by all, {"uuid1": true, "uuid2": true} = those users have read it
ALTER TABLE notifications ADD COLUMN read_by TEXT;
-- Migrate existing data
UPDATE notifications SET read_by = '{}';
