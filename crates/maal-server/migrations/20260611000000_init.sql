CREATE TABLE IF NOT EXISTS servers (
    uuid UUID PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    host TEXT NOT NULL DEFAULT '127.0.0.1',
    port INTEGER NOT NULL DEFAULT 50051 CHECK (port BETWEEN 1 AND 65535),
    is_local BOOLEAN NOT NULL DEFAULT TRUE,
    status TEXT NOT NULL DEFAULT 'disconnected'
        CHECK (status IN ('connected', 'connecting', 'disconnected', 'error')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS workspaces (
    uuid UUID PRIMARY KEY,
    server_uuid UUID NOT NULL REFERENCES servers(uuid) ON DELETE CASCADE,
    name TEXT NOT NULL,
    cwd TEXT,
    icon TEXT,
    position INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(server_uuid, name)
);

CREATE TABLE IF NOT EXISTS panes (
    uuid UUID PRIMARY KEY,
    workspace_uuid UUID NOT NULL REFERENCES workspaces(uuid) ON DELETE CASCADE,
    kind TEXT NOT NULL DEFAULT 'terminal'
        CHECK (kind IN ('terminal', 'editor', 'browser', 'log')),
    name TEXT NOT NULL DEFAULT '',
    icon TEXT,
    description TEXT,
    cwd TEXT,
    status TEXT NOT NULL DEFAULT 'idle'
        CHECK (status IN ('idle', 'running', 'stopped', 'error', 'exited')),
    width DOUBLE PRECISION,
    height DOUBLE PRECISION,
    position INTEGER NOT NULL DEFAULT 0,
    tile_index INTEGER NOT NULL DEFAULT 0,
    pane_index INTEGER NOT NULL DEFAULT 0,
    extra JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS scrollback (
    pane_uuid UUID PRIMARY KEY REFERENCES panes(uuid) ON DELETE CASCADE,
    content BYTEA NOT NULL DEFAULT '\x'::bytea,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sessions (
    server_uuid UUID PRIMARY KEY REFERENCES servers(uuid) ON DELETE CASCADE,
    data JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS session_state (
    server_uuid UUID PRIMARY KEY REFERENCES servers(uuid) ON DELETE CASCADE,
    focused_ws INTEGER NOT NULL DEFAULT 0,
    focused_pane_uuid UUID REFERENCES panes(uuid) ON DELETE SET NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS workspace_order (
    server_uuid UUID NOT NULL REFERENCES servers(uuid) ON DELETE CASCADE,
    workspace_uuid UUID NOT NULL REFERENCES workspaces(uuid) ON DELETE CASCADE,
    position INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (server_uuid, workspace_uuid)
);

CREATE TABLE IF NOT EXISTS dev_tools (
    uuid UUID PRIMARY KEY,
    workspace_uuid UUID NOT NULL REFERENCES workspaces(uuid) ON DELETE CASCADE,
    name TEXT NOT NULL,
    version TEXT NOT NULL DEFAULT '',
    installed BOOLEAN NOT NULL DEFAULT FALSE,
    source TEXT NOT NULL DEFAULT 'mise',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(workspace_uuid, name)
);

CREATE TABLE IF NOT EXISTS env_vars (
    uuid UUID PRIMARY KEY,
    workspace_uuid UUID NOT NULL REFERENCES workspaces(uuid) ON DELETE CASCADE,
    key TEXT NOT NULL,
    value TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(workspace_uuid, key)
);

CREATE TABLE IF NOT EXISTS tasks (
    uuid UUID PRIMARY KEY,
    workspace_uuid UUID NOT NULL REFERENCES workspaces(uuid) ON DELETE CASCADE,
    name TEXT NOT NULL,
    command TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    depends JSONB NOT NULL DEFAULT '[]'::jsonb,
    cwd TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(workspace_uuid, name)
);

CREATE TABLE IF NOT EXISTS notifications (
    uuid UUID PRIMARY KEY,
    title TEXT NOT NULL,
    body TEXT NOT NULL DEFAULT '',
    level TEXT NOT NULL DEFAULT 'info'
        CHECK (level IN ('info', 'success', 'warning', 'error')),
    source TEXT NOT NULL DEFAULT '',
    scope_type TEXT NOT NULL DEFAULT 'global',
    scope_uuid UUID,
    read BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_workspaces_server_position ON workspaces(server_uuid, position);
CREATE INDEX IF NOT EXISTS idx_panes_workspace_position ON panes(workspace_uuid, position);
CREATE INDEX IF NOT EXISTS idx_panes_workspace_tile ON panes(workspace_uuid, tile_index);
CREATE INDEX IF NOT EXISTS idx_dev_tools_workspace ON dev_tools(workspace_uuid);
CREATE INDEX IF NOT EXISTS idx_env_vars_workspace ON env_vars(workspace_uuid);
CREATE INDEX IF NOT EXISTS idx_tasks_workspace ON tasks(workspace_uuid);
CREATE INDEX IF NOT EXISTS idx_notifications_scope ON notifications(scope_type, scope_uuid);
CREATE INDEX IF NOT EXISTS idx_notifications_unread ON notifications(created_at DESC) WHERE read = FALSE;

-- Auto-update updated_at trigger
CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER servers_updated_at BEFORE UPDATE ON servers
FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER workspaces_updated_at BEFORE UPDATE ON workspaces
FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER panes_updated_at BEFORE UPDATE ON panes
FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER scrollback_updated_at BEFORE UPDATE ON scrollback
FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER sessions_updated_at BEFORE UPDATE ON sessions
FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER session_state_updated_at BEFORE UPDATE ON session_state
FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER dev_tools_updated_at BEFORE UPDATE ON dev_tools
FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER env_vars_updated_at BEFORE UPDATE ON env_vars
FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER tasks_updated_at BEFORE UPDATE ON tasks
FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- NOTIFY trigger for new notifications
CREATE OR REPLACE FUNCTION notify_new_notification() RETURNS TRIGGER AS $$
BEGIN
    PERFORM pg_notify('new_notification', row_to_json(NEW)::text);
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS notification_inserted ON notifications;
CREATE TRIGGER notification_inserted
AFTER INSERT ON notifications
FOR EACH ROW EXECUTE FUNCTION notify_new_notification();
