-- Addon registry table for tracking installed addons
CREATE TABLE IF NOT EXISTS addon_registry (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    version TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    author TEXT NOT NULL DEFAULT '',
    homepage TEXT NOT NULL DEFAULT '',
    license TEXT NOT NULL DEFAULT '',
    min_zem_version TEXT NOT NULL DEFAULT '',
    platforms TEXT NOT NULL DEFAULT '[]',
    source TEXT NOT NULL,
    source_url TEXT NOT NULL DEFAULT '',
    installed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%SZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%SZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_addon_registry_name ON addon_registry(name);
