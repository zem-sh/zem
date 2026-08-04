-- Server-level collections.
--
-- Replaces the old addon-scoped collection settings tables
-- (addon_collection_settings / addon_collection_overrides), which stored
-- visibility toggles keyed by (addon_id, collection_id) for phantom groups
-- derived from addon manifests.
--
-- Collections are now first-class server entities:
--   * `collections`              — the registry. `managed_by='user'` rows are
--     created/renamed/deleted by users; `managed_by='addon'` rows are
--     auto-registered from addon manifests and owned by the addon (users
--     cannot change them). Addon rows use a namespaced id
--     `<addon_id>:<source_id>` where `source_id` is the manifest collection id.
--   * `collection_rules`         — auto-assignment rules. Each rule assigns
--     panes of an addon to a collection when the pane state matches
--     (`match_key` is a JSON path into the pane `extra` like
--     `explorer.connection`, or a pane property: `cwd`, `name`, `kind`,
--     `status`; empty `match_value` = any pane of that addon).
--   * `collection_overrides`     — per-workspace visibility toggles.

DROP TABLE IF EXISTS addon_collection_overrides;
DROP TABLE IF EXISTS addon_collection_settings;

CREATE TABLE collections (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    managed_by  TEXT NOT NULL CHECK (managed_by IN ('user', 'addon')),
    addon_id    TEXT,
    source_id   TEXT,
    enabled     INTEGER NOT NULL DEFAULT 1,
    created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_collections_addon ON collections(addon_id);

CREATE TABLE collection_rules (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
    addon_id      TEXT NOT NULL,
    match_key     TEXT NOT NULL,
    match_value   TEXT NOT NULL DEFAULT '',
    priority      INTEGER NOT NULL DEFAULT 0,
    created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    updated_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_collection_rules_collection ON collection_rules(collection_id);

CREATE TABLE collection_overrides (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    workspace_id  INTEGER NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
    enabled       INTEGER NOT NULL DEFAULT 1,
    created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    updated_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    UNIQUE(workspace_id, collection_id)
);

CREATE INDEX IF NOT EXISTS idx_collection_overrides_workspace ON collection_overrides(workspace_id);
