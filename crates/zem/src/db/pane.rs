use crate::{Pane, PaneMeta};
use anyhow::Result;
use sqlx::Row;

use super::{pane_from_row, pane_meta_from_row, Database};

/// Minimal pane fields needed for a live `pane_updated` broadcast. Resolving
/// the workspace in the same query avoids the pane → tab → session round-trip
/// chain that previously ran on every status/extra change.
pub struct PaneSummary {
    pub id: i32,
    pub tab_id: i32,
    pub kind: String,
    pub name: String,
}

impl Database {
    pub async fn upsert_pane(&self, pane: &Pane) -> Result<Pane> {
        let extra_str = pane.extra.to_string();
        let layout_state_str = pane.layout_state.to_string();
        if pane.id == 0 {
            let row = sqlx::query(
                "INSERT INTO panes (tab_id, kind, name, icon, description, cwd, status, width, height, position, column_id, row_idx, extra, collection, pinned, temp_name, temp_icon, layout_state) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18) RETURNING id, tab_id, kind, name, icon, description, cwd, status, width, height, position, row_idx, column_id, extra, collection, pinned, created_at, updated_at, temp_name, temp_icon, layout_state",
            )
            .bind(pane.tab_id)
            .bind(pane.kind.as_str())
            .bind(pane.name.as_str())
            .bind(pane.icon.as_deref())
            .bind(pane.description.as_deref())
            .bind(pane.cwd.as_deref())
            .bind(pane.status.to_string().as_str())
            .bind(pane.width)
            .bind(pane.height)
            .bind(pane.position as i32)
            .bind(pane.column_id)
            .bind(pane.row_idx as i32)
            .bind(extra_str.as_str())
            .bind(pane.collection.as_deref())
            .bind(pane.pinned)
            .bind(pane.temp_name.as_deref())
            .bind(pane.temp_icon.as_deref())
            .bind(layout_state_str.as_str())
            .fetch_one(&self.pool)
            .await?;
            Ok(pane_from_row(&row)?)
        } else {
            let row = sqlx::query(
                "UPDATE panes SET tab_id = ?1, kind = ?2, name = ?3, icon = ?4, description = ?5, cwd = ?6, status = ?7, width = ?8, height = ?9, position = ?10, column_id = ?11, row_idx = ?12, extra = ?13, collection = ?14, pinned = ?15, temp_name = ?16, temp_icon = ?17, layout_state = ?18 WHERE id = ?19 RETURNING id, tab_id, kind, name, icon, description, cwd, status, width, height, position, row_idx, column_id, extra, collection, pinned, created_at, updated_at, temp_name, temp_icon, layout_state",
            )
            .bind(pane.tab_id)
            .bind(pane.kind.as_str())
            .bind(pane.name.as_str())
            .bind(pane.icon.as_deref())
            .bind(pane.description.as_deref())
            .bind(pane.cwd.as_deref())
            .bind(pane.status.to_string().as_str())
            .bind(pane.width)
            .bind(pane.height)
            .bind(pane.position as i32)
            .bind(pane.column_id)
            .bind(pane.row_idx as i32)
            .bind(extra_str.as_str())
            .bind(pane.collection.as_deref())
            .bind(pane.pinned)
            .bind(pane.temp_name.as_deref())
            .bind(pane.temp_icon.as_deref())
            .bind(layout_state_str.as_str())
            .bind(pane.id)
            .fetch_optional(&self.pool)
            .await?;
            match row {
                Some(row) => Ok(pane_from_row(&row)?),
                None => Ok(pane.clone()),
            }
        }
    }

    pub async fn get_pane(&self, id: i32) -> Result<Option<Pane>> {
        let row = sqlx::query("SELECT id, tab_id, kind, name, icon, description, cwd, status, width, height, position, row_idx, column_id, extra, collection, pinned, created_at, updated_at, temp_name, temp_icon, layout_state FROM panes WHERE id = ?1")
            .bind(id)
            .fetch_optional(&self.pool)
            .await?;
        match row {
            Some(row) => Ok(Some(pane_from_row(&row)?)),
            None => Ok(None),
        }
    }

    /// Pane identity plus its workspace in one query — used by the hot
    /// `pane_updated` broadcast path.
    pub async fn get_pane_summary(&self, id: i32) -> Result<Option<PaneSummary>> {
        let row = sqlx::query(
            "SELECT p.id, p.tab_id, p.kind, p.name \
             FROM panes p \
             WHERE p.id = ?1",
        )
        .bind(id)
        .fetch_optional(&self.pool)
        .await?;
        Ok(row.map(|row| PaneSummary {
            id: row.get("id"),
            tab_id: row.get("tab_id"),
            kind: row.get("kind"),
            name: row.get("name"),
        }))
    }

    pub async fn list_panes(&self, session_id: i32) -> Result<Vec<Pane>> {
        let rows = sqlx::query("SELECT p.id, p.tab_id, p.kind, p.name, p.icon, p.description, p.cwd, p.status, p.width, p.height, p.position, p.row_idx, p.column_id, p.extra, p.collection, p.pinned, p.created_at, p.updated_at, p.temp_name, p.temp_icon, p.layout_state FROM panes p JOIN tabs t ON p.tab_id = t.id WHERE t.session_id = ?1 ORDER BY COALESCE((SELECT position FROM columns WHERE columns.id = p.column_id), 999999), p.row_idx")
            .bind(session_id)
            .fetch_all(&self.pool)
            .await?;
        let mut panes = Vec::new();
        for row in rows {
            panes.push(pane_from_row(&row)?);
        }
        Ok(panes)
    }

    pub async fn list_panes_by_tab(&self, tab_id: i32) -> Result<Vec<Pane>> {
        let rows = sqlx::query("SELECT id, tab_id, kind, name, icon, description, cwd, status, width, height, position, row_idx, column_id, extra, collection, pinned, created_at, updated_at, temp_name, temp_icon, layout_state FROM panes WHERE tab_id = ?1 ORDER BY COALESCE((SELECT position FROM columns WHERE columns.id = panes.column_id), 999999), row_idx")
            .bind(tab_id)
            .fetch_all(&self.pool)
            .await?;
        let mut panes = Vec::new();
        for row in rows {
            panes.push(pane_from_row(&row)?);
        }
        Ok(panes)
    }

    pub async fn list_pane_meta(&self, session_id: i32) -> Result<Vec<PaneMeta>> {
        let rows = sqlx::query("SELECT p.id, p.tab_id, p.kind, p.name, p.icon, p.description, p.cwd, p.status, p.width, p.height, p.position, p.row_idx, p.column_id, p.extra, p.collection, p.pinned, p.created_at, p.updated_at, p.temp_name, p.temp_icon, p.layout_state FROM panes p JOIN tabs t ON p.tab_id = t.id WHERE t.session_id = ?1 ORDER BY COALESCE((SELECT position FROM columns WHERE columns.id = p.column_id), 999999), p.row_idx")
            .bind(session_id)
            .fetch_all(&self.pool)
            .await?;
        let mut panes = Vec::new();
        for row in rows {
            panes.push(pane_meta_from_row(&row)?);
        }
        Ok(panes)
    }

    pub async fn list_pane_meta_by_tab(&self, tab_id: i32) -> Result<Vec<PaneMeta>> {
        let rows = sqlx::query("SELECT id, tab_id, kind, name, icon, description, cwd, status, width, height, position, row_idx, column_id, extra, collection, pinned, created_at, updated_at, temp_name, temp_icon, layout_state FROM panes WHERE tab_id = ?1 ORDER BY COALESCE((SELECT position FROM columns WHERE columns.id = panes.column_id), 999999), row_idx")
            .bind(tab_id)
            .fetch_all(&self.pool)
            .await?;
        let mut panes = Vec::new();
        for row in rows {
            panes.push(pane_meta_from_row(&row)?);
        }
        Ok(panes)
    }

    /// Move a pane to another tab in the same session. The pane is removed
    /// from its source layout (its column is compacted and dropped when empty)
    /// and appended to the target tab's rightmost column, creating a column
    /// when the tab is empty. Returns `(source_tab_id, target_tab_id)`.
    pub async fn move_pane_to_tab(&self, pane_id: i32, target_tab_id: i32) -> Result<(i32, i32)> {
        use crate::layout::tiling::{DEFAULT_COLUMN_WIDTH, MAX_COLUMN_WIDTH, MIN_COLUMN_WIDTH};

        let mut tx = self.pool.begin().await?;

        let row = sqlx::query(
            "SELECT id, tab_id, kind, name, icon, description, cwd, status, width, height, position, row_idx, column_id, extra, collection, pinned, created_at, updated_at, temp_name, temp_icon, layout_state FROM panes WHERE id = ?1",
        )
        .bind(pane_id)
        .fetch_optional(&mut *tx)
        .await?;
        let pane = match row {
            Some(row) => pane_from_row(&row)?,
            None => anyhow::bail!("pane not found"),
        };

        let source_tab_id = pane.tab_id;
        if source_tab_id == target_tab_id {
            tx.commit().await?;
            return Ok((source_tab_id, target_tab_id));
        }

        // Tabs are siblings within a session — a pane can only move between
        // tabs of the same session.
        let source_session: i32 = sqlx::query_scalar("SELECT session_id FROM tabs WHERE id = ?1")
            .bind(source_tab_id)
            .fetch_one(&mut *tx)
            .await?;
        let target_session: Option<i32> =
            sqlx::query_scalar("SELECT session_id FROM tabs WHERE id = ?1")
                .bind(target_tab_id)
                .fetch_optional(&mut *tx)
                .await?;
        let target_session =
            target_session.ok_or_else(|| anyhow::anyhow!("target tab not found"))?;
        if target_session != source_session {
            anyhow::bail!("pane and target tab must belong to the same session");
        }

        // Place the pane in the target tab's rightmost column, creating one
        // when the tab has no columns yet.
        let rightmost: Option<(i32, f64)> = sqlx::query_as(
            "SELECT id, width FROM columns WHERE tab_id = ?1 ORDER BY position DESC LIMIT 1",
        )
        .bind(target_tab_id)
        .fetch_optional(&mut *tx)
        .await?;
        let (target_col_id, target_width) = match rightmost {
            Some((id, width)) => (id, width),
            None => {
                let width = pane
                    .width
                    .unwrap_or(DEFAULT_COLUMN_WIDTH)
                    .clamp(MIN_COLUMN_WIDTH, MAX_COLUMN_WIDTH);
                let id: i32 = sqlx::query_scalar(
                    "INSERT INTO columns (tab_id, position, width) VALUES (?1, 0, ?2) RETURNING id",
                )
                .bind(target_tab_id)
                .bind(width)
                .fetch_one(&mut *tx)
                .await?;
                (id, width)
            }
        };
        let target_row: i32 = sqlx::query_scalar(
            "SELECT COALESCE(MAX(row_idx) + 1, 0) FROM panes WHERE tab_id = ?1 AND column_id = ?2",
        )
        .bind(target_tab_id)
        .bind(target_col_id)
        .fetch_one(&mut *tx)
        .await?;

        // The pane lands in the target tab's grid, visible, so any floating or
        // minimized state from its old tab is dropped.
        let mut state = crate::layout::PaneLayoutState::read(&pane.layout_state);
        state.float = None;
        state.minimized = false;
        state.dock = None;
        let layout_state_str = state.to_json().to_string();

        sqlx::query(
            "UPDATE panes SET tab_id = ?1, column_id = ?2, row_idx = ?3, width = ?4, height = ?5, layout_state = ?6 WHERE id = ?7",
        )
        .bind(target_tab_id)
        .bind(target_col_id)
        .bind(target_row)
        .bind(target_width)
        .bind(1.0_f64)
        .bind(layout_state_str.as_str())
        .bind(pane_id)
        .execute(&mut *tx)
        .await?;

        // Compact the source column and drop it if it is now empty.
        if let Some(src_col) = pane.column_id {
            sqlx::query(
                "UPDATE panes SET row_idx = row_idx - 1 WHERE tab_id = ?1 AND column_id = ?2 AND row_idx > ?3",
            )
            .bind(source_tab_id)
            .bind(src_col)
            .bind(pane.row_idx as i32)
            .execute(&mut *tx)
            .await?;
            sqlx::query(
                "DELETE FROM columns WHERE id = ?1 AND NOT EXISTS (SELECT 1 FROM panes WHERE panes.column_id = columns.id)",
            )
            .bind(src_col)
            .execute(&mut *tx)
            .await?;
        }

        // Both tabs changed, so both revisions move in the same transaction.
        for tab in [source_tab_id, target_tab_id] {
            sqlx::query("UPDATE tabs SET layout_revision = layout_revision + 1 WHERE id = ?1")
                .bind(tab)
                .execute(&mut *tx)
                .await?;
        }

        tx.commit().await?;
        Ok((source_tab_id, target_tab_id))
    }

    pub async fn append_addon_data(
        &self,
        addon_id: &str,
        pane_id: Option<i32>,
        key: &str,
        data: &[u8],
    ) -> Result<()> {
        if data.is_empty() {
            return Ok(());
        }
        sqlx::query(
            "INSERT INTO addon_data (addon_id, pane_id, key, data) VALUES (?1, ?2, ?3, ?4)",
        )
        .bind(addon_id)
        .bind(pane_id)
        .bind(key)
        .bind(data)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    pub async fn get_addon_data(
        &self,
        addon_id: &str,
        pane_id: Option<i32>,
        key: &str,
        from_seq: i64,
        limit: i64,
    ) -> Result<Vec<(i64, Vec<u8>)>> {
        let rows = if limit > 0 {
            sqlx::query_as::<_, (i64, Vec<u8>)>(
                "SELECT seq, data FROM addon_data WHERE addon_id = ?1 AND pane_id IS ?2 AND key = ?3 AND seq >= ?4 ORDER BY seq DESC LIMIT ?5",
            )
            .bind(addon_id)
            .bind(pane_id)
            .bind(key)
            .bind(from_seq)
            .bind(limit)
            .fetch_all(&self.pool)
            .await?
        } else {
            sqlx::query_as::<_, (i64, Vec<u8>)>(
                "SELECT seq, data FROM addon_data WHERE addon_id = ?1 AND pane_id IS ?2 AND key = ?3 AND seq >= ?4 ORDER BY seq DESC",
            )
            .bind(addon_id)
            .bind(pane_id)
            .bind(key)
            .bind(from_seq)
            .fetch_all(&self.pool)
            .await?
        };
        Ok(rows)
    }

    pub async fn get_addon_settings(&self, addon_id: &str) -> Result<serde_json::Value> {
        let rows = sqlx::query_as::<_, (i64, Vec<u8>)>(
            "SELECT seq, data FROM addon_data WHERE addon_id = ?1 AND pane_id IS NULL AND key = 'settings' ORDER BY seq DESC LIMIT 1",
        )
        .bind(addon_id)
        .fetch_optional(&self.pool)
        .await?;
        match rows {
            Some((_seq, data)) => Ok(serde_json::from_slice(&data)
                .unwrap_or(serde_json::Value::Object(serde_json::Map::new()))),
            None => Ok(serde_json::Value::Object(serde_json::Map::new())),
        }
    }

    pub async fn set_addon_settings(
        &self,
        addon_id: &str,
        settings: &serde_json::Value,
    ) -> Result<()> {
        let data = serde_json::to_vec(settings)?;
        let mut tx = self.pool.begin().await?;
        sqlx::query(
            "DELETE FROM addon_data WHERE addon_id = ?1 AND pane_id IS NULL AND key = 'settings'",
        )
        .bind(addon_id)
        .execute(&mut *tx)
        .await?;
        sqlx::query("INSERT INTO addon_data (addon_id, pane_id, key, data) VALUES (?1, NULL, 'settings', ?2)")
            .bind(addon_id)
            .bind(&data)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(())
    }

    /// Remove addon_data rows whose pane_id references a pane that no longer exists.
    /// Run at startup to clean up orphaned data left by cascade deletions or previous versions.
    pub async fn cleanup_orphaned_addon_data(&self) -> Result<u64> {
        let result = sqlx::query(
            "DELETE FROM addon_data WHERE pane_id IS NOT NULL AND pane_id NOT IN (SELECT id FROM panes)"
        )
        .execute(&self.pool)
        .await?;
        Ok(result.rows_affected())
    }

    pub async fn cleanup_old_addon_data(&self, max_per_key: i64) -> Result<u64> {
        let mut tx = self.pool.begin().await?;

        let result = sqlx::query(
            r#"
            DELETE FROM addon_data WHERE seq NOT IN (
                SELECT seq FROM (
                    SELECT seq, ROW_NUMBER() OVER (PARTITION BY addon_id, pane_id, key ORDER BY seq DESC) as rn
                    FROM addon_data
                    WHERE key != 'settings'
                ) WHERE rn <= ?1
            ) AND key != 'settings'
            "#,
        )
        .bind(max_per_key)
        .execute(&mut *tx)
        .await?;

        let deleted = result.rows_affected();
        tx.commit().await?;
        Ok(deleted)
    }

    pub async fn set_pane_cwd(&self, pane_id: i32, cwd: &str) -> Result<()> {
        sqlx::query("UPDATE panes SET cwd = ?1 WHERE id = ?2")
            .bind(cwd)
            .bind(pane_id)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    pub async fn set_pane_status(&self, pane_id: i32, status: &str) -> Result<()> {
        sqlx::query("UPDATE panes SET status = ?1 WHERE id = ?2")
            .bind(status)
            .bind(pane_id)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    /// Atomically mark active work as done only when its tab is focused on
    /// another pane. This closes the race between reading focus and writing the
    /// completion status.
    pub async fn mark_pane_done_if_unfocused(&self, pane_id: i32) -> Result<bool> {
        let result = sqlx::query(
            r#"
            UPDATE panes SET status = 'done'
            WHERE panes.id = ?1
              AND panes.status IN ('running', 'working')
              AND EXISTS (
                  SELECT 1
                  FROM tabs
                  WHERE tabs.id = panes.tab_id
                    AND (tabs.focused_pane_id IS NULL
                         OR tabs.focused_pane_id != panes.id)
              )
            "#,
        )
        .bind(pane_id)
        .execute(&self.pool)
        .await?;
        Ok(result.rows_affected() > 0)
    }

    /// Return active work to idle only if it has not been replaced by a newer
    /// active transition. This prevents a late completion callback from
    /// overwriting newly-started work.
    pub async fn set_pane_idle_if_active(&self, pane_id: i32) -> Result<bool> {
        let result = sqlx::query(
            "UPDATE panes SET status = 'idle' WHERE id = ?1 AND status IN ('running', 'working')",
        )
        .bind(pane_id)
        .execute(&self.pool)
        .await?;
        Ok(result.rows_affected() > 0)
    }

    /// Clear the acknowledgement marker when a user focuses the pane.
    pub async fn clear_pane_done_status(&self, pane_id: i32) -> Result<bool> {
        let result =
            sqlx::query("UPDATE panes SET status = 'idle' WHERE id = ?1 AND status = 'done'")
                .bind(pane_id)
                .execute(&self.pool)
                .await?;
        Ok(result.rows_affected() > 0)
    }

    pub async fn set_pane_pinned(&self, pane_id: i32, pinned: bool) -> Result<()> {
        sqlx::query("UPDATE panes SET pinned = ?1 WHERE id = ?2")
            .bind(pinned)
            .bind(pane_id)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    pub async fn set_pane_extra(&self, pane_id: i32, extra: &str) -> Result<()> {
        sqlx::query("UPDATE panes SET extra = ?1 WHERE id = ?2")
            .bind(extra)
            .bind(pane_id)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    pub async fn set_pane_temp_name(&self, pane_id: i32, name: Option<&str>) -> Result<()> {
        sqlx::query("UPDATE panes SET temp_name = ?1 WHERE id = ?2")
            .bind(name)
            .bind(pane_id)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    pub async fn set_pane_temp_icon(&self, pane_id: i32, icon: Option<&str>) -> Result<()> {
        sqlx::query("UPDATE panes SET temp_icon = ?1 WHERE id = ?2")
            .bind(icon)
            .bind(pane_id)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    /// Set the pane's user-facing icon column (`None` clears it). Only the
    /// user's own choice belongs here — the addon-declared default icon is
    /// applied/removed by the temp-icon machinery instead.
    pub async fn set_pane_icon(&self, pane_id: i32, icon: Option<&str>) -> Result<()> {
        sqlx::query("UPDATE panes SET icon = ?1 WHERE id = ?2")
            .bind(icon)
            .bind(pane_id)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    /// Rewrite a pane kind from a bare pane name (`terminal`) to its canonical
    /// pane id (`sh.zem.base:terminal`). Also rewrites collection rules that
    /// matched on the bare kind so membership survives the identity change.
    /// Startup repair for panes that predate pane ids.
    pub async fn qualify_pane_kind(&self, name: &str, id: &str) -> Result<u64> {
        let mut tx = self.pool.begin().await?;
        let panes = sqlx::query("UPDATE panes SET kind = ?1 WHERE kind = ?2")
            .bind(id)
            .bind(name)
            .execute(&mut *tx)
            .await?;
        sqlx::query(
            "UPDATE collection_rules SET match_value = ?1 WHERE match_key = 'kind' AND match_value = ?2",
        )
        .bind(id)
        .bind(name)
        .execute(&mut *tx)
        .await?;
        tx.commit().await?;
        Ok(panes.rows_affected())
    }

    /// Clear the user-facing icon where it is just the pane kind's declared
    /// default (auto-applied at creation) while a dynamic temp icon is active
    /// — the temp icon must win the resolved display; only a genuinely
    /// user-set icon may override it. Startup repair for panes that predate
    /// the temp-icon feature.
    pub async fn clear_default_pane_icons(&self, kind: &str, default_icon: &str) -> Result<u64> {
        let result = sqlx::query(
            "UPDATE panes SET icon = NULL WHERE kind = ?1 AND icon = ?2 AND temp_icon IS NOT NULL AND temp_icon != ''",
        )
        .bind(kind)
        .bind(default_icon)
        .execute(&self.pool)
        .await?;
        Ok(result.rows_affected())
    }
}
