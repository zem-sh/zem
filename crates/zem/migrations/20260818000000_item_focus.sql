-- Focus belongs to the item it points at: a project remembers its focused tab
-- and a tab remembers its focused pane. The workspace only remembers which
-- project is focused. This way switching tabs/projects restores the exact
-- focus the item had, instead of one global triple per workspace.

ALTER TABLE projects ADD COLUMN focused_tab_id INTEGER REFERENCES tabs(id) ON DELETE SET NULL;
ALTER TABLE tabs ADD COLUMN focused_pane_id INTEGER REFERENCES panes(id) ON DELETE SET NULL;

-- Carry the existing workspace focus down onto the items it referenced.
UPDATE projects
SET focused_tab_id = (
    SELECT w.focused_tab_id
    FROM workspaces w
    JOIN tabs t ON t.id = w.focused_tab_id
    WHERE w.id = projects.workspace_id
      AND t.project_id = projects.id
);

UPDATE tabs
SET focused_pane_id = (
    SELECT w.focused_pane_id
    FROM workspaces w
    JOIN panes p ON p.id = w.focused_pane_id
    WHERE w.id = (SELECT workspace_id FROM projects WHERE id = tabs.project_id)
      AND p.tab_id = tabs.id
);

-- The workspace no longer stores tab/pane focus.
ALTER TABLE workspaces DROP COLUMN focused_pane_id;
ALTER TABLE workspaces DROP COLUMN focused_tab_id;
