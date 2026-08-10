-- Layout engine groundwork: real columns + per-tab engine selection.
--
-- * `columns` becomes the authoritative tiling column (id, position, width).
-- * `tabs.layout_type` selects the layout engine for the tab ('tiling' for now).
-- * `panes.column_id` links a pane to its column (nullable so a future
--   floating engine can place panes without a column).
--
-- `panes.column_idx` is kept during the rollout so the legacy web client keeps
-- working; the layout engine writes both consistently (column_idx = the
-- pane's column position). It is dropped once the client migrates to the
-- layout API.

CREATE TABLE IF NOT EXISTS columns (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tab_id INTEGER NOT NULL REFERENCES tabs(id) ON DELETE CASCADE,
    position INTEGER NOT NULL DEFAULT 0,
    width REAL NOT NULL DEFAULT 0.5,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_columns_tab_position ON columns(tab_id, position);

ALTER TABLE tabs ADD COLUMN layout_type TEXT NOT NULL DEFAULT 'tiling';

-- Backfill one column per distinct (tab, column_idx). Column width is the
-- width of the panes in that column (they all share it today).
INSERT INTO columns (tab_id, position, width)
SELECT
    p.tab_id,
    p.column_idx,
    COALESCE(
        (SELECT MIN(width) FROM panes p2
         WHERE p2.tab_id = p.tab_id AND p2.column_idx = p.column_idx
           AND p2.width IS NOT NULL),
        0.5
    )
FROM panes p
GROUP BY p.tab_id, p.column_idx
ORDER BY p.tab_id, p.column_idx;

-- Rebuild panes with a real column_id FK.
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
    column_idx INTEGER NOT NULL DEFAULT 0,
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
    position, column_idx, column_id, row_idx, extra, collection, pinned,
    created_at, updated_at, temp_name, temp_icon
)
SELECT
    p.id, p.tab_id, p.kind, p.name, p.icon, p.description, p.cwd, p.status,
    p.width, p.height, p.position, p.column_idx, c.id, p.row_idx, p.extra,
    p.collection, p.pinned, p.created_at, p.updated_at, p.temp_name, p.temp_icon
FROM panes p
LEFT JOIN columns c ON c.tab_id = p.tab_id AND c.position = p.column_idx;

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

CREATE INDEX IF NOT EXISTS idx_panes_tab_column ON panes(tab_id, column_idx);
CREATE INDEX IF NOT EXISTS idx_panes_tab_column_row ON panes(tab_id, column_idx, row_idx);
CREATE INDEX IF NOT EXISTS idx_panes_tab_column_id ON panes(tab_id, column_id);
CREATE INDEX IF NOT EXISTS idx_panes_tab_column_id_row ON panes(tab_id, column_id, row_idx);

CREATE TRIGGER IF NOT EXISTS panes_updated_at
AFTER UPDATE ON panes FOR EACH ROW
BEGIN
    UPDATE panes SET updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = NEW.id;
END;
