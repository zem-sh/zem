-- Focus belongs to the item it points at: a session remembers its focused tab
-- and a tab remembers its focused pane.

ALTER TABLE sessions ADD COLUMN focused_tab_id INTEGER REFERENCES tabs(id) ON DELETE SET NULL;
ALTER TABLE tabs ADD COLUMN focused_pane_id INTEGER REFERENCES panes(id) ON DELETE SET NULL;
