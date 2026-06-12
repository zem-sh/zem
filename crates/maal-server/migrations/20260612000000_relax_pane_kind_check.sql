-- Drop the restrictive CHECK constraint on panes.kind so dynamically registered
-- pane types (e.g. stats, explorer, empty) can be stored.
ALTER TABLE panes DROP CONSTRAINT panes_kind_check;
