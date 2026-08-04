-- Explicit per-pane collection assignments.
--
-- Pane membership is normally computed at read time (addon-declared default +
-- rule matches), but clones and preset loads need to *pin* membership so panes
-- keep their collections when moved into another workspace (where the same
-- rules may not apply). Rows here are merged into resolution as a third
-- membership source.

CREATE TABLE IF NOT EXISTS pane_collections (
    pane_id       INTEGER NOT NULL REFERENCES panes(id) ON DELETE CASCADE,
    collection_id TEXT    NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
    PRIMARY KEY (pane_id, collection_id)
);

CREATE INDEX IF NOT EXISTS idx_pane_collections_collection ON pane_collections(collection_id);
