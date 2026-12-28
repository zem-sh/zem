-- Drop the tab bar as an add-on action position. Actions previously placed
-- there fall back to hidden so they can be re-placed elsewhere.

DROP TABLE IF EXISTS action_positions_new;

CREATE TABLE action_positions_new (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    addon_id TEXT NOT NULL,
    item_type TEXT NOT NULL CHECK (item_type IN ('action')),
    item_id TEXT NOT NULL,
    location TEXT NOT NULL DEFAULT 'disabled' CHECK (location IN ('statusbar-left', 'statusbar-right', 'disabled')),
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    UNIQUE(addon_id, item_type, item_id)
);

INSERT INTO action_positions_new (id, addon_id, item_type, item_id, location, sort_order, created_at, updated_at)
SELECT
    id,
    addon_id,
    item_type,
    item_id,
    CASE WHEN location = 'tabbar' THEN 'disabled' ELSE location END,
    CASE WHEN location = 'tabbar' THEN 0 ELSE sort_order END,
    created_at,
    updated_at
FROM action_positions;

DROP TABLE action_positions;
ALTER TABLE action_positions_new RENAME TO action_positions;

CREATE INDEX idx_action_positions_addon ON action_positions(addon_id);
