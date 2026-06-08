pub const MIGRATION_SQL: &str = r#"
CREATE TABLE IF NOT EXISTS servers (
    uuid TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    host TEXT NOT NULL DEFAULT '127.0.0.1',
    port INTEGER NOT NULL DEFAULT 50051,
    is_local INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'disconnected',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS workspaces (
    uuid TEXT PRIMARY KEY,
    server_uuid TEXT NOT NULL REFERENCES servers(uuid) ON DELETE CASCADE,
    name TEXT NOT NULL,
    cwd TEXT,
    icon TEXT,
    position INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS panes (
    uuid TEXT PRIMARY KEY,
    workspace_uuid TEXT NOT NULL REFERENCES workspaces(uuid) ON DELETE CASCADE,
    kind TEXT NOT NULL DEFAULT 'terminal',
    name TEXT NOT NULL DEFAULT '',
    icon TEXT,
    description TEXT,
    cwd TEXT,
    status TEXT NOT NULL DEFAULT 'idle',
    width REAL,
    height REAL,
    position INTEGER NOT NULL DEFAULT 0,
    tile_index INTEGER NOT NULL DEFAULT 0,
    pane_index INTEGER NOT NULL DEFAULT 0,
    extra TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS scrollback (
    pane_uuid TEXT PRIMARY KEY REFERENCES panes(uuid) ON DELETE CASCADE,
    content TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
    server_uuid TEXT PRIMARY KEY REFERENCES servers(uuid) ON DELETE CASCADE,
    data TEXT NOT NULL DEFAULT '{}',
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_workspaces_server ON workspaces(server_uuid);
CREATE INDEX IF NOT EXISTS idx_workspaces_position ON workspaces(server_uuid, position);
CREATE INDEX IF NOT EXISTS idx_panes_workspace ON panes(workspace_uuid);
CREATE INDEX IF NOT EXISTS idx_panes_tile ON panes(workspace_uuid, tile_index);
"#;
