-- Collection rules can optionally be scoped to a single workspace.
-- NULL = the rule applies to all workspaces; a value = the rule only
-- applies to panes in that workspace (so the same addon can land in
-- different collections per workspace).

ALTER TABLE collection_rules ADD COLUMN workspace_id INTEGER;

CREATE INDEX IF NOT EXISTS idx_collection_rules_workspace ON collection_rules(workspace_id);
