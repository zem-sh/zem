-- Layout documents: each tab owns an engine document. Pane rows keep content
-- and host flags only. Existing column/row placement is converted in Rust
-- after this migration adds the document column.

ALTER TABLE tabs ADD COLUMN layout_document TEXT NOT NULL DEFAULT '{}';
