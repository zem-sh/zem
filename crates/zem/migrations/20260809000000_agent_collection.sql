-- Agents collection for the terminal addon.
--
-- The terminal pane no longer declares `collection = "agent"` as its default,
-- so plain terminal panes are NOT members. Instead, the terminal addon detects
-- a coding agent running in the PTY and sets `extra.agent` on the pane while
-- the agent is alive. The rule below auto-assigns the pane to the Agents
-- collection exactly while `extra.agent` exists, and membership disappears as
-- soon as the addon clears it (agent exited).
--
-- The collection id matches the addon-managed registration
-- `<addon_id>:<source_id>` that the server derives from the addon manifest
-- (`[[collection]]` entry with source_id "agent").

INSERT OR IGNORE INTO collections (id, name, managed_by, addon_id, source_id, enabled)
VALUES ('com.zem.terminal:agent', 'Agents', 'addon', 'com.zem.terminal', 'agent', 1);

-- Any terminal pane whose extra carries an `agent` object belongs to Agents.
-- Empty match_value = "any value of extra.agent".
INSERT OR IGNORE INTO collection_rules (collection_id, addon_id, match_key, match_value, priority)
VALUES ('com.zem.terminal:agent', 'com.zem.terminal', 'extra.agent', '', 0);

-- Status-bar action showing all running agents (click to jump to the pane).
-- Placed at statusbar-left by default; users can move/hide it like any other
-- action. The action only renders when the addon publishes a non-empty view.
INSERT OR IGNORE INTO action_positions (addon_id, item_type, item_id, location, sort_order)
VALUES ('com.zem.terminal', 'action', 'agents', 'statusbar-left', 0);
