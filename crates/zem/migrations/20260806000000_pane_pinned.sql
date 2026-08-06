-- Pin panes so they are listed in a dedicated sidebar section independent of
-- collection membership.

ALTER TABLE panes ADD COLUMN pinned BOOLEAN NOT NULL DEFAULT FALSE;