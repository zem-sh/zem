-- Per-tab layout revision.
--
-- Every write that changes a tab's layout bumps this counter inside the same
-- transaction that writes the layout, so a snapshot carrying a lower revision
-- is provably stale. Clients apply a mutation twice (its HTTP response and the
-- server's own `layout_changed` broadcast) and those can arrive out of order;
-- the revision lets them drop the older one instead of overwriting newer state.

ALTER TABLE tabs ADD COLUMN layout_revision INTEGER NOT NULL DEFAULT 0;
