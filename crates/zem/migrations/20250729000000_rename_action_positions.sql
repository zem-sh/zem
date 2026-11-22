-- Replace addon_ui_settings with action_positions
-- Old tables may or may not exist depending on state

DROP TABLE IF EXISTS action_positions;
DROP TABLE IF EXISTS addon_ui_settings;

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

CREATE INDEX idx_action_positions_addon ON action_positions(addon_id);
