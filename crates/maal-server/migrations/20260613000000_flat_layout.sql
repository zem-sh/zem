-- Rename tile_index → column_idx, pane_index → row_idx for flat column layout
ALTER TABLE panes RENAME COLUMN tile_index TO column_idx;
ALTER TABLE panes RENAME COLUMN pane_index TO row_idx;

-- Add focused_pane_id to workspaces
ALTER TABLE workspaces ADD COLUMN IF NOT EXISTS focused_pane_id INTEGER REFERENCES panes(id) ON DELETE SET NULL;

-- Update indexes
DROP INDEX IF EXISTS idx_panes_workspace_tile;
CREATE INDEX IF NOT EXISTS idx_panes_workspace_column ON panes(workspace_id, column_idx);
