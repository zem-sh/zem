-- Add task run tracking and permissions

-- Update tasks table with new columns
ALTER TABLE tasks ADD COLUMN status TEXT NOT NULL DEFAULT 'idle';
ALTER TABLE tasks ADD COLUMN last_exit_code INTEGER;
ALTER TABLE tasks ADD COLUMN last_output TEXT NOT NULL DEFAULT '';
ALTER TABLE tasks ADD COLUMN last_run_at TEXT;
ALTER TABLE tasks ADD COLUMN last_run_by TEXT NOT NULL DEFAULT '';
ALTER TABLE tasks ADD COLUMN allowed_runners TEXT NOT NULL DEFAULT '[]';

-- Create task_runs table for history
CREATE TABLE IF NOT EXISTS task_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  workspace_id INTEGER NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  task_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'success', 'error')),
  exit_code INTEGER,
  output TEXT NOT NULL DEFAULT '',
  started_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  finished_at TEXT,
  duration_secs REAL,
  run_by TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_task_runs_task ON task_runs(workspace_id, task_name);
CREATE INDEX IF NOT EXISTS idx_task_runs_started ON task_runs(started_at DESC);
