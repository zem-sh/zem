-- Global addon UI settings (admin-controlled)
CREATE TABLE IF NOT EXISTS addon_ui_settings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    addon_id TEXT NOT NULL,
    item_type TEXT NOT NULL CHECK (item_type IN ('status', 'command')),
    item_id TEXT NOT NULL,
    location TEXT NOT NULL DEFAULT 'disabled' CHECK (location IN ('statusbar-left', 'statusbar-right', 'tabbar', 'disabled')),
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    UNIQUE(addon_id, item_type, item_id)
);

-- Per-workspace addon UI overrides
CREATE TABLE IF NOT EXISTS addon_workspace_overrides (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    workspace_id INTEGER NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    addon_id TEXT NOT NULL,
    item_type TEXT NOT NULL CHECK (item_type IN ('status', 'command')),
    item_id TEXT NOT NULL,
    location TEXT NOT NULL DEFAULT 'disabled' CHECK (location IN ('statusbar-left', 'statusbar-right', 'tabbar', 'disabled')),
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    UNIQUE(workspace_id, addon_id, item_type, item_id)
);

-- Per-workspace addon UI overrides
CREATE TABLE IF NOT EXISTS addon_workspace_overrides (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    workspace_id INTEGER NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    addon_id TEXT NOT NULL,
    item_type TEXT NOT NULL CHECK (item_type IN ('status', 'command')),
    item_id TEXT NOT NULL,
    location TEXT NOT NULL DEFAULT 'disabled' CHECK (location IN ('statusbar-left', 'statusbar-right', 'tabbar', 'disabled')),
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    UNIQUE(workspace_id, addon_id, item_type, item_id)
);

CREATE INDEX IF NOT EXISTS idx_addon_ui_settings_addon ON addon_ui_settings(addon_id);
CREATE INDEX IF NOT EXISTS idx_addon_workspace_overrides_workspace ON addon_workspace_overrides(workspace_id);
