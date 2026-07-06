-- Rename kind to key in addon_data table
ALTER TABLE addon_data RENAME COLUMN kind TO key;

-- Recreate indexes with new column name
DROP INDEX IF EXISTS idx_addon_data_addon_kind;
DROP INDEX IF EXISTS idx_addon_data_addon_pane;

CREATE INDEX IF NOT EXISTS idx_addon_data_addon_key ON addon_data(addon_id, key);
CREATE INDEX IF NOT EXISTS idx_addon_data_addon_pane ON addon_data(addon_id, pane_id, key) WHERE pane_id IS NOT NULL;
