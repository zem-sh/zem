-- Per-session layout engine override for new tabs. NULL inherits the
-- server-wide default (`app_settings.default_layout_type`), which itself falls
-- back to the built-in tiling engine.

ALTER TABLE sessions ADD COLUMN default_layout_type TEXT;
