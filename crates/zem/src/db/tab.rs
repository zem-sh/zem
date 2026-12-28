use crate::types::Tab;
use anyhow::Result;

use super::{tab_from_row, Database};

impl Database {
    pub async fn list_tabs(&self, session_id: i32) -> Result<Vec<Tab>> {
        let rows = sqlx::query(
            "SELECT id, session_id, name, icon, position, pinned, layout_type, focused_pane_id, created_at, updated_at, layout_revision, layout_document, cwd FROM tabs WHERE session_id = ?1 ORDER BY position",
        )
        .bind(session_id)
        .fetch_all(&self.pool)
        .await?;
        let mut tabs = Vec::new();
        for row in rows {
            tabs.push(tab_from_row(&row)?);
        }
        Ok(tabs)
    }

    /// Resolve the session a tab belongs to.
    pub async fn session_id_for_tab(&self, tab_id: i32) -> Result<Option<i32>> {
        if let Some(tab) = self.get_tab(tab_id).await? {
            if let Some(session) = self.get_session(tab.session_id).await? {
                return Ok(Some(session.id));
            }
        }
        Ok(None)
    }

    pub async fn get_tab(&self, id: i32) -> Result<Option<Tab>> {
        let row = sqlx::query(
            "SELECT id, session_id, name, icon, position, pinned, layout_type, focused_pane_id, created_at, updated_at, layout_revision, layout_document, cwd FROM tabs WHERE id = ?1",
        )
        .bind(id)
        .fetch_optional(&self.pool)
        .await?;
        match row {
            Some(row) => Ok(Some(tab_from_row(&row)?)),
            None => Ok(None),
        }
    }

    pub async fn create_tab(&self, session_id: i32, name: &str, icon: Option<&str>) -> Result<Tab> {
        self.create_tab_with_layout(session_id, name, icon, crate::layout::LAYOUT_TYPE_TILING)
            .await
    }

    /// Create a tab on a specific layout engine. `layout_type` is stored as
    /// given: a built-in engine id or an add-on layout (`<addon>:<layout>`).
    pub async fn create_tab_with_layout(
        &self,
        session_id: i32,
        name: &str,
        icon: Option<&str>,
        layout_type: &str,
    ) -> Result<Tab> {
        let max_pos: i32 =
            sqlx::query_scalar("SELECT COALESCE(MAX(position), 0) FROM tabs WHERE session_id = ?1")
                .bind(session_id)
                .fetch_one(&self.pool)
                .await?;

        let mut tx = self.pool.begin().await?;
        let row = sqlx::query(
            "INSERT INTO tabs (session_id, name, icon, position, layout_type) VALUES (?1, ?2, ?3, ?4, ?5) RETURNING id, session_id, name, icon, position, pinned, layout_type, focused_pane_id, created_at, updated_at, layout_revision, layout_document, cwd",
        )
        .bind(session_id)
        .bind(name)
        .bind(icon)
        .bind(max_pos + 1)
        .bind(layout_type)
        .fetch_one(&mut *tx)
        .await?;
        let tab = tab_from_row(&row)?;
        // A new tab becomes the session's focused tab.
        sqlx::query("UPDATE sessions SET focused_tab_id = ?1 WHERE id = ?2")
            .bind(tab.id)
            .bind(session_id)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(tab)
    }

    /// Set or clear the tab's own working directory. `None`/empty restores
    /// inheritance from the session's resolved cwd.
    pub async fn set_tab_cwd(&self, id: i32, cwd: Option<&str>) -> Result<()> {
        let cwd = cwd.map(str::trim).filter(|value| !value.is_empty());
        sqlx::query("UPDATE tabs SET cwd = ?1 WHERE id = ?2")
            .bind(cwd)
            .bind(id)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    pub async fn update_tab(
        &self,
        id: i32,
        name: Option<&str>,
        icon: Option<&str>,
        position: Option<u32>,
        pinned: Option<bool>,
    ) -> Result<Tab> {
        let existing = self
            .get_tab(id)
            .await?
            .ok_or_else(|| anyhow::anyhow!("tab not found"))?;
        let new_name = name.unwrap_or(&existing.name);
        let new_icon = if icon.is_some() {
            icon
        } else {
            existing.icon.as_deref()
        };
        let new_position = position.unwrap_or(existing.position);
        let new_pinned = pinned.unwrap_or(existing.pinned);
        let row = sqlx::query(
            "UPDATE tabs SET name = ?1, icon = ?2, position = ?3, pinned = ?4 WHERE id = ?5 RETURNING id, session_id, name, icon, position, pinned, layout_type, focused_pane_id, created_at, updated_at, layout_revision, layout_document, cwd",
        )
        .bind(new_name)
        .bind(new_icon)
        .bind(new_position as i32)
        .bind(new_pinned)
        .bind(id)
        .fetch_optional(&self.pool)
        .await?;
        match row {
            Some(row) => Ok(tab_from_row(&row)?),
            None => Ok(existing),
        }
    }

    /// Record the pane a tab has focused. Focus is stored on the tab so
    /// switching tabs restores the pane the user left it on. Returns the new
    /// layout revision when focus changed, or `None` for an idempotent write.
    pub async fn set_focused_pane(&self, tab_id: i32, pane_id: Option<i32>) -> Result<Option<i64>> {
        let revision = sqlx::query_scalar(
            "UPDATE tabs
             SET focused_pane_id = ?1, layout_revision = layout_revision + 1
             WHERE id = ?2 AND focused_pane_id IS NOT ?1
             RETURNING layout_revision",
        )
        .bind(pane_id)
        .bind(tab_id)
        .fetch_optional(&self.pool)
        .await?;
        Ok(revision)
    }

    pub async fn delete_tab(&self, id: i32) -> Result<()> {
        let tab = self
            .get_tab(id)
            .await?
            .ok_or_else(|| anyhow::anyhow!("tab not found"))?;
        let session_id = tab.session_id;

        let mut tx = self.pool.begin().await?;
        sqlx::query(
            "DELETE FROM addon_data WHERE pane_id IN (SELECT id FROM panes WHERE tab_id = ?1)",
        )
        .bind(id)
        .execute(&mut *tx)
        .await?;

        sqlx::query("DELETE FROM tabs WHERE id = ?1")
            .bind(id)
            .execute(&mut *tx)
            .await?;

        let count: i32 = sqlx::query_scalar("SELECT COUNT(*) FROM tabs WHERE session_id = ?1")
            .bind(session_id)
            .fetch_one(&mut *tx)
            .await?;

        if count == 0 {
            sqlx::query("DELETE FROM sessions WHERE id = ?1")
                .bind(session_id)
                .execute(&mut *tx)
                .await?;
        } else {
            // The deleted tab may have been the focused one (the FK sets NULL);
            // fall back to the session's first remaining tab.
            sqlx::query(
                "UPDATE sessions SET focused_tab_id = (SELECT id FROM tabs WHERE session_id = ?1 ORDER BY position LIMIT 1) WHERE id = ?1 AND focused_tab_id IS NULL",
            )
            .bind(session_id)
            .execute(&mut *tx)
            .await?;
        }
        tx.commit().await?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn tab_cwd_roundtrips_and_overrides_the_session_cwd() {
        let db_path = std::env::temp_dir().join(format!(
            "zem-test-tab-cwd-{}.db",
            uuid::Uuid::new_v4()
        ));
        let db = crate::db::open_database(&db_path).await.unwrap();

        let mut session = crate::Session::new("s".into());
        session.cwd = Some("/repo".into());
        let session = db.upsert_session(&session).await.unwrap();
        let tab = db.create_tab(session.id, "worktree", None).await.unwrap();
        assert_eq!(tab.cwd, None);
        assert_eq!(
            crate::api::helpers::resolve_tab_cwd(&db, &tab)
                .await
                .as_deref(),
            Some("/repo")
        );

        db.set_tab_cwd(tab.id, Some("/worktree")).await.unwrap();
        let loaded = db.get_tab(tab.id).await.unwrap().unwrap();
        assert_eq!(loaded.cwd.as_deref(), Some("/worktree"));
        assert_eq!(
            crate::api::helpers::resolve_tab_cwd(&db, &loaded)
                .await
                .as_deref(),
            Some("/worktree")
        );
        db.set_focused_tab(session.id, Some(tab.id)).await.unwrap();
        assert_eq!(
            crate::api::helpers::resolve_focused_tab_cwd(&db, session.id)
                .await
                .as_deref(),
            Some("/worktree")
        );

        db.set_tab_cwd(tab.id, None).await.unwrap();
        let cleared = db.get_tab(tab.id).await.unwrap().unwrap();
        assert_eq!(cleared.cwd, None);
        assert_eq!(
            crate::api::helpers::resolve_tab_cwd(&db, &cleared)
                .await
                .as_deref(),
            Some("/repo")
        );
        assert_eq!(
            crate::api::helpers::resolve_focused_tab_cwd(&db, session.id)
                .await
                .as_deref(),
            Some("/repo")
        );

        let _ = std::fs::remove_file(&db_path);
        let _ = std::fs::remove_file(format!("{}-wal", db_path.display()));
        let _ = std::fs::remove_file(format!("{}-shm", db_path.display()));
    }
}
