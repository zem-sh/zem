-- Add base_directory column to workspaces
ALTER TABLE workspaces ADD COLUMN base_directory TEXT;

-- Add base_directory column to projects
ALTER TABLE projects ADD COLUMN base_directory TEXT;
