-- Global addon collection settings (admin-controlled)
CREATE TABLE IF NOT EXISTS addon_collection_settings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    addon_id TEXT NOT NULL,
    collection_id TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    UNIQUE(addon_id, collection_id)
);

-- Per-workspace addon collection overrides
CREATE TABLE IF NOT EXISTS addon_collection_overrides (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    workspace_id INTEGER NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    addon_id TEXT NOT NULL,
    collection_id TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    UNIQUE(workspace_id, addon_id, collection_id)
);

CREATE INDEX IF NOT EXISTS idx_addon_collection_settings_addon ON addon_collection_settings(addon_id);
CREATE INDEX IF NOT EXISTS idx_addon_collection_overrides_workspace ON addon_collection_overrides(workspace_id);
