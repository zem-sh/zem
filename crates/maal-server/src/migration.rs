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

CREATE TABLE IF NOT EXISTS dev_tools (
    uuid TEXT PRIMARY KEY,
    workspace_uuid TEXT NOT NULL REFERENCES workspaces(uuid) ON DELETE CASCADE,
    name TEXT NOT NULL,
    version TEXT NOT NULL DEFAULT '',
    installed INTEGER NOT NULL DEFAULT 0,
    source TEXT NOT NULL DEFAULT 'mise',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(workspace_uuid, name)
);

CREATE TABLE IF NOT EXISTS env_vars (
    uuid TEXT PRIMARY KEY,
    workspace_uuid TEXT NOT NULL REFERENCES workspaces(uuid) ON DELETE CASCADE,
    key TEXT NOT NULL,
    value TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(workspace_uuid, key)
);

CREATE TABLE IF NOT EXISTS tasks (
    uuid TEXT PRIMARY KEY,
    workspace_uuid TEXT NOT NULL REFERENCES workspaces(uuid) ON DELETE CASCADE,
    name TEXT NOT NULL,
    command TEXT NOT NULL,
    description TEXT DEFAULT '',
    depends TEXT NOT NULL DEFAULT '[]',
    cwd TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(workspace_uuid, name)
);

CREATE TABLE IF NOT EXISTS terminal_snapshots (
    uuid TEXT PRIMARY KEY,
    pane_uuid TEXT NOT NULL REFERENCES panes(uuid) ON DELETE CASCADE,
    workspace_uuid TEXT NOT NULL REFERENCES workspaces(uuid) ON DELETE CASCADE,
    name TEXT NOT NULL,
    screen_data BLOB NOT NULL,
    scrollback_data BLOB NOT NULL,
    cursor_row INTEGER NOT NULL,
    cursor_col INTEGER NOT NULL,
    cursor_visible INTEGER NOT NULL,
    cols INTEGER NOT NULL,
    rows INTEGER NOT NULL,
    cwd TEXT,
    env_vars TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    metadata TEXT NOT NULL DEFAULT '{}'
);

CREATE INDEX IF NOT EXISTS idx_workspaces_server ON workspaces(server_uuid);
CREATE INDEX IF NOT EXISTS idx_workspaces_position ON workspaces(server_uuid, position);
CREATE INDEX IF NOT EXISTS idx_panes_workspace ON panes(workspace_uuid);
CREATE INDEX IF NOT EXISTS idx_panes_tile ON panes(workspace_uuid, tile_index);
CREATE INDEX IF NOT EXISTS idx_dev_tools_workspace ON dev_tools(workspace_uuid);
CREATE INDEX IF NOT EXISTS idx_env_vars_workspace ON env_vars(workspace_uuid);
CREATE INDEX IF NOT EXISTS idx_tasks_workspace ON tasks(workspace_uuid);
CREATE INDEX IF NOT EXISTS idx_snapshots_pane ON terminal_snapshots(pane_uuid);
CREATE INDEX IF NOT EXISTS idx_snapshots_workspace ON terminal_snapshots(workspace_uuid);
CREATE INDEX IF NOT EXISTS idx_snapshots_created ON terminal_snapshots(created_at);
"#;
