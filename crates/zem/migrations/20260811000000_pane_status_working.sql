-- The terminal addon drives a pane's own `status` field with the coding
-- agent's state. Agents report `working` while actively working so they are
-- distinguishable from a generic command's `running`. SQLite cannot alter a
-- CHECK constraint, so recreate the table with the updated whitelist.
--
-- Foreign keys are ON on every connection and migrations run inside a
-- transaction (PRAGMA foreign_keys cannot be toggled in-transaction), so
-- dropping `panes` cascades `pane_collections` rows and nulls
-- `workspaces.focused_pane_id`. Both are backed up and restored below.

CREATE TABLE panes_new (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tab_id INTEGER NOT NULL REFERENCES tabs(id) ON DELETE CASCADE,
    kind TEXT NOT NULL DEFAULT 'terminal',
    name TEXT NOT NULL DEFAULT '',
    icon TEXT,
    description TEXT,
    cwd TEXT,
    status TEXT NOT NULL DEFAULT 'idle'
        CHECK (status IN ('idle', 'running', 'working', 'blocked', 'error', 'success')),
    width REAL,
    height REAL,
    position INTEGER NOT NULL DEFAULT 0,
    column_idx INTEGER NOT NULL DEFAULT 0,
    row_idx INTEGER NOT NULL DEFAULT 0,
    extra TEXT NOT NULL DEFAULT '{}',
    collection TEXT,
    pinned BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

INSERT INTO panes_new (
    id, tab_id, kind, name, icon, description, cwd, status, width, height,
    position, column_idx, row_idx, extra, collection, pinned, created_at, updated_at
)
SELECT
    id, tab_id, kind, name, icon, description, cwd, status, width, height,
    position, column_idx, row_idx, extra, collection, pinned, created_at, updated_at
FROM panes;

-- Back up rows the panes drop would cascade/null out.
CREATE TABLE pane_collections_backup (
    pane_id INTEGER,
    collection_id TEXT
);
INSERT INTO pane_collections_backup (pane_id, collection_id)
    SELECT pane_id, collection_id FROM pane_collections;

CREATE TABLE workspaces_focus_backup (
    workspace_id INTEGER PRIMARY KEY,
    focused_pane_id INTEGER
);
INSERT INTO workspaces_focus_backup (workspace_id, focused_pane_id)
    SELECT id, focused_pane_id FROM workspaces WHERE focused_pane_id IS NOT NULL;

DROP TABLE panes;
ALTER TABLE panes_new RENAME TO panes;

-- Restore.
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

-- The DROP removed the AUTOINCREMENT sequence row for panes; restore it from
-- the copied rows so ids stay monotonic (never reused after a delete).
INSERT OR REPLACE INTO sqlite_sequence (name, seq)
    SELECT 'panes', MAX(id) FROM panes;
