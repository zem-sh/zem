-- Optional per-tab working directory. NULL inherits the session's resolved
-- cwd; a value roots that tab's panes (terminal, explorer, version control)
-- in its own directory, e.g. a tab opened for a git worktree.

ALTER TABLE tabs ADD COLUMN cwd TEXT;
