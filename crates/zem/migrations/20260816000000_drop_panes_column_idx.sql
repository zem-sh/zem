-- Drop the legacy `panes.column_idx` column.
--
-- The web client now speaks the layout API and reads column positions from the
-- `columns` table (`panes.column_id` → `columns.position`). The redundant
-- per-pane `column_idx` write-path is gone, so the column can go away too.
--
-- Same rebuild pattern as the layout migration: recreate `panes` without the
-- column, back up & restore the two tables that reference `panes(id)`
-- (`workspaces.focused_pane_id`, `pane_collections`), and recreate the
-- column_id indexes + updated_at trigger (the column_idx indexes die with the
-- old table).

CREATE TABLE panes_new (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tab_id INTEGER NOT NULL REFERENCES tabs(id) ON DELETE CASCADE,
    kind TEXT NOT NULL DEFAULT 'terminal',
    name TEXT NOT NULL DEFAULT '',
    icon TEXT,
    description TEXT,
    cwd TEXT,
    status TEXT NOT NULL DEFAULT 'idle'
        CHECK (status IN ('idle', 'running', 'working', 'blocked', 'done', 'error', 'success')),
    width REAL,
    height REAL,
    position INTEGER NOT NULL DEFAULT 0,
    column_id INTEGER REFERENCES columns(id) ON DELETE CASCADE,
    row_idx INTEGER NOT NULL DEFAULT 0,
    extra TEXT NOT NULL DEFAULT '{}',
    collection TEXT,
    pinned BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    temp_name TEXT,
    temp_icon TEXT
);

INSERT INTO panes_new (
    id, tab_id, kind, name, icon, description, cwd, status, width, height,
    position, column_id, row_idx, extra, collection, pinned,
    created_at, updated_at, temp_name, temp_icon
)
SELECT
    p.id, p.tab_id, p.kind, p.name, p.icon, p.description, p.cwd, p.status,
    p.width, p.height, p.position, p.column_id, p.row_idx, p.extra,
    p.collection, p.pinned, p.created_at, p.updated_at, p.temp_name, p.temp_icon
FROM panes p;

-- workspaces.focused_pane_id references panes(id): back up & restore.
CREATE TABLE workspaces_focus_backup (
    workspace_id INTEGER PRIMARY KEY,
    focused_pane_id INTEGER
);
INSERT INTO workspaces_focus_backup (workspace_id, focused_pane_id)
    SELECT id, focused_pane_id FROM workspaces WHERE focused_pane_id IS NOT NULL;

-- pane_collections references panes(id) with ON DELETE CASCADE: back up & restore.
CREATE TABLE pane_collections_backup (
    pane_id INTEGER,
    collection_id TEXT
);
INSERT INTO pane_collections_backup (pane_id, collection_id)
    SELECT pane_id, collection_id FROM pane_collections;

DROP TABLE panes;
ALTER TABLE panes_new RENAME TO panes;

INSERT INTO pane_collections (pane_id, collection_id)
    SELECT pane_id, collection_id FROM pane_collections_backup;
DROP TABLE pane_collections_backup;

UPDATE workspaces
SET focused_pane_id = (
    SELECT b.focused_pane_id
    FROM workspaces_focus_backup b
    WHERE b.workspace_id = workspaces.id
)
WHERE id IN (SELECT workspace_id FROM workspaces_focus_backup);
DROP TABLE workspaces_focus_backup;

INSERT OR REPLACE INTO sqlite_sequence (name, seq)
    SELECT 'panes', MAX(id) FROM panes;

CREATE INDEX IF NOT EXISTS idx_panes_tab_column_id ON panes(tab_id, column_id);
CREATE INDEX IF NOT EXISTS idx_panes_tab_column_id_row ON panes(tab_id, column_id, row_idx);
CREATE INDEX IF NOT EXISTS idx_panes_tab_position ON panes(tab_id, position);

CREATE TRIGGER IF NOT EXISTS panes_updated_at
AFTER UPDATE ON panes FOR EACH ROW
BEGIN
    UPDATE panes SET updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = NEW.id;
END;
