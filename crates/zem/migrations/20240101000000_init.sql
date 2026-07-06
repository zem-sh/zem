-- Users table (updated: removed focus fields, added active_session_id)
CREATE TABLE IF NOT EXISTS users (
    uuid TEXT PRIMARY KEY,
    username TEXT NOT NULL UNIQUE,
    active_session_id INTEGER REFERENCES sessions(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

-- Sessions table (NEW)
CREATE TABLE IF NOT EXISTS sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    owner_user_id TEXT NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
    focused_workspace_id INTEGER REFERENCES workspaces(id) ON DELETE SET NULL,
    focused_tab_id INTEGER REFERENCES tabs(id) ON DELETE SET NULL,
    focused_pane_id INTEGER REFERENCES panes(id) ON DELETE SET NULL,
    locked BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    last_active_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

-- Session users table (NEW) - for sharing
CREATE TABLE IF NOT EXISTS session_users (
    session_id INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
    role TEXT NOT NULL DEFAULT 'editor' CHECK (role IN ('owner', 'editor', 'viewer')),
    joined_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    PRIMARY KEY (session_id, user_id)
);

-- Workspaces table (updated: added session_id as required)
CREATE TABLE IF NOT EXISTS workspaces (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    session_id INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    cwd TEXT,
    icon TEXT,
    position INTEGER NOT NULL DEFAULT 0,
    pinned BOOLEAN NOT NULL DEFAULT FALSE,
    active_environment_id INTEGER REFERENCES environments(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE TABLE IF NOT EXISTS environments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    workspace_id INTEGER NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    UNIQUE(workspace_id, name)
);

CREATE TABLE IF NOT EXISTS env (
    environment_id INTEGER NOT NULL REFERENCES environments(id) ON DELETE CASCADE,
    key TEXT NOT NULL,
    value TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    PRIMARY KEY (environment_id, key)
);

CREATE TABLE IF NOT EXISTS tasks (
    workspace_id INTEGER NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    command TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    depends TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    PRIMARY KEY (workspace_id, name)
);

CREATE TABLE IF NOT EXISTS tabs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    workspace_id INTEGER NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    name TEXT NOT NULL DEFAULT 'Tab',
    icon TEXT,
    position INTEGER NOT NULL DEFAULT 0,
    pinned BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE TABLE IF NOT EXISTS panes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tab_id INTEGER NOT NULL REFERENCES tabs(id) ON DELETE CASCADE,
    kind TEXT NOT NULL DEFAULT 'terminal',
    name TEXT NOT NULL DEFAULT '',
    icon TEXT,
    description TEXT,
    cwd TEXT,
    status TEXT NOT NULL DEFAULT 'idle'
        CHECK (status IN ('idle', 'running', 'error', 'success')),
    width REAL,
    height REAL,
    position INTEGER NOT NULL DEFAULT 0,
    column_idx INTEGER NOT NULL DEFAULT 0,
    row_idx INTEGER NOT NULL DEFAULT 0,
    extra TEXT NOT NULL DEFAULT '{}',
    collection TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE TABLE IF NOT EXISTS addon_data (
    addon_id TEXT NOT NULL,
    pane_id INTEGER,
    kind TEXT NOT NULL DEFAULT 'data',
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    data BLOB NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    body TEXT NOT NULL DEFAULT '',
    level TEXT NOT NULL DEFAULT 'info'
        CHECK (level IN ('info', 'success', 'warning', 'error')),
    source TEXT NOT NULL DEFAULT '',
    scope_type TEXT NOT NULL DEFAULT 'global',
    scope_id INTEGER,
    read BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_sessions_owner ON sessions(owner_user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_last_active ON sessions(last_active_at DESC);
CREATE INDEX IF NOT EXISTS idx_sessions_locked ON sessions(locked);
CREATE INDEX IF NOT EXISTS idx_session_users_user ON session_users(user_id);
CREATE INDEX IF NOT EXISTS idx_workspaces_session ON workspaces(session_id);
CREATE INDEX IF NOT EXISTS idx_addon_data_addon_kind ON addon_data(addon_id, kind);
CREATE INDEX IF NOT EXISTS idx_addon_data_addon_pane ON addon_data(addon_id, pane_id, kind) WHERE pane_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_workspaces_position ON workspaces(position);
CREATE INDEX IF NOT EXISTS idx_environments_workspace ON environments(workspace_id);
CREATE INDEX IF NOT EXISTS idx_env_environment ON env(environment_id);
CREATE INDEX IF NOT EXISTS idx_tasks_workspace ON tasks(workspace_id);
CREATE INDEX IF NOT EXISTS idx_tabs_workspace_position ON tabs(workspace_id, position);
CREATE INDEX IF NOT EXISTS idx_panes_tab_position ON panes(tab_id, position);
CREATE INDEX IF NOT EXISTS idx_panes_tab_column ON panes(tab_id, column_idx);
CREATE INDEX IF NOT EXISTS idx_panes_tab_column_row ON panes(tab_id, column_idx, row_idx);
CREATE INDEX IF NOT EXISTS idx_notifications_scope ON notifications(scope_type, scope_id);
CREATE INDEX IF NOT EXISTS idx_notifications_unread ON notifications(created_at DESC) WHERE read = FALSE;

-- Triggers
CREATE TRIGGER IF NOT EXISTS sessions_updated_at
AFTER UPDATE ON sessions FOR EACH ROW
WHEN NEW.last_active_at = OLD.last_active_at
BEGIN
    UPDATE sessions SET last_active_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS workspaces_updated_at
AFTER UPDATE ON workspaces FOR EACH ROW
BEGIN
    UPDATE workspaces SET updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS tabs_updated_at
AFTER UPDATE ON tabs FOR EACH ROW
BEGIN
    UPDATE tabs SET updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS environments_updated_at
AFTER UPDATE ON environments FOR EACH ROW
BEGIN
    UPDATE environments SET updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS env_updated_at
AFTER UPDATE ON env FOR EACH ROW
BEGIN
    UPDATE env SET updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
    WHERE environment_id = OLD.environment_id AND key = OLD.key;
END;

CREATE TRIGGER IF NOT EXISTS tasks_updated_at
AFTER UPDATE ON tasks FOR EACH ROW
BEGIN
    UPDATE tasks SET updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
    WHERE workspace_id = OLD.workspace_id AND name = OLD.name;
END;

CREATE TRIGGER IF NOT EXISTS panes_updated_at
AFTER UPDATE ON panes FOR EACH ROW
BEGIN
    UPDATE panes SET updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = NEW.id;
END;
