-- Preserve a distinct `done` pane status so completed work in an unfocused
-- pane remains visible until the user checks that pane.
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
    position, column_idx, row_idx, extra, collection, pinned, created_at,
    updated_at, temp_name, temp_icon
)
SELECT
    id, tab_id, kind, name, icon, description, cwd, status, width, height,
    position, column_idx, row_idx, extra, collection, pinned, created_at,
    updated_at, temp_name, temp_icon
FROM panes;

DROP TABLE panes;
ALTER TABLE panes_new RENAME TO panes;

INSERT OR REPLACE INTO sqlite_sequence (name, seq)
    SELECT 'panes', MAX(id) FROM panes;
