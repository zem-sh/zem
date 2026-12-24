-- Inactive engine documents, keyed by layout_type. Switching engines restores
-- the last document for that engine instead of rebuilding from pane ids.
ALTER TABLE tabs ADD COLUMN layout_stash TEXT NOT NULL DEFAULT '{}';
