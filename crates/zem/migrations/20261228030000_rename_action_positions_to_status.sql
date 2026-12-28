-- Rename add-on action positions to status positions and convert the item type
-- value from 'action' to 'status'.

DROP TABLE IF EXISTS status_positions;

CREATE TABLE status_positions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    addon_id TEXT NOT NULL,
    item_type TEXT NOT NULL CHECK (item_type IN ('status')),
    item_id TEXT NOT NULL,
    location TEXT NOT NULL DEFAULT 'disabled' CHECK (location IN ('statusbar-left', 'statusbar-right', 'disabled')),
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    UNIQUE(addon_id, item_type, item_id)
);

INSERT INTO status_positions (id, addon_id, item_type, item_id, location, sort_order, created_at, updated_at)
SELECT
    id,
    addon_id,
    'status',
    item_id,
    location,
    sort_order,
    created_at,
    updated_at
FROM action_positions;

DROP TABLE action_positions;

CREATE INDEX idx_status_positions_addon ON status_positions(addon_id);
