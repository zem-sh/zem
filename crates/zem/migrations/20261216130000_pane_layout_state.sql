-- Per-pane layout state, owned by the layout engine.
--
-- JSON so each engine feature stores what it needs without a schema change:
--   {"minimized": true}
--   {"float": {"x": 0.2, "y": 0.1, "w": 0.5, "h": 0.6, "z": 3},
--    "dock": {"column_id": 12, "row_idx": 1}}
--
-- `float` present means the pane is detached from the column grid (its
-- `column_id` is NULL) and is positioned in fractions of the tab's viewport,
-- because the server has no pixels. `dock` remembers where it came from so
-- docking it back restores the slot when that column still exists.

ALTER TABLE panes ADD COLUMN layout_state TEXT NOT NULL DEFAULT '{}';
