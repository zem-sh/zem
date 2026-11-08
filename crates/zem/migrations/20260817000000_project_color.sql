-- Optional per-project color used as the project's sidebar background.
-- NULL means the default (transparent) background; 'transparent' is stored as a
-- regular value; any other value is a CSS color such as '#3b82f680'.
ALTER TABLE projects ADD COLUMN color TEXT;
