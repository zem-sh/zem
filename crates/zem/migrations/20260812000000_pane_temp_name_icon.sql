-- Dynamically-set display name/icon for panes (e.g. addons setting the pane
-- title based on its state, like the explorer addon naming a pane after the
-- active connection). The user-set `name`/`icon` always wins; consumers fall
-- back to these when the manual fields are unset.
ALTER TABLE panes ADD COLUMN temp_name TEXT;
ALTER TABLE panes ADD COLUMN temp_icon TEXT;
