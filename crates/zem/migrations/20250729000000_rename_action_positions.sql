-- Replace addon_ui_settings/addon_workspace_overrides with
-- action_positions/action_workspace_overrides
-- Old tables may or may not exist depending on state

DROP TABLE IF EXISTS action_workspace_overrides;
DROP TABLE IF EXISTS action_positions;
DROP TABLE IF EXISTS addon_ui_settings;
DROP TABLE IF EXISTS addon_workspace_overrides;

CREATE TABLE action_positions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    addon_id TEXT NOT NULL,
    item_type TEXT NOT NULL CHECK (item_type IN ('action')),
    item_id TEXT NOT NULL,
    location TEXT NOT NULL DEFAULT 'disabled' CHECK (location IN ('statusbar-left', 'statusbar-right', 'tabbar', 'disabled')),
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    UNIQUE(addon_id, item_type, item_id)
);

CREATE TABLE action_workspace_overrides (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    workspace_id INTEGER NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    addon_id TEXT NOT NULL,
    item_type TEXT NOT NULL CHECK (item_type IN ('action')),
    item_id TEXT NOT NULL,
    location TEXT NOT NULL DEFAULT 'disabled' CHECK (location IN ('statusbar-left', 'statusbar-right', 'tabbar', 'disabled')),
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    UNIQUE(workspace_id, addon_id, item_type, item_id)
);

CREATE INDEX idx_action_positions_addon ON action_positions(addon_id);
CREATE INDEX idx_action_workspace_overrides_workspace ON action_workspace_overrides(workspace_id);
