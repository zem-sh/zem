use crate::types::Tab;
use anyhow::Result;

use super::{tab_from_row, Database};

impl Database {
    pub async fn list_tabs(&self, project_id: i32) -> Result<Vec<Tab>> {
        let rows = sqlx::query(
            "SELECT id, project_id, name, icon, position, pinned, layout_type, focused_pane_id, created_at, updated_at FROM tabs WHERE project_id = ?1 ORDER BY position",
        )
        .bind(project_id)
        .fetch_all(&self.pool)
        .await?;
        let mut tabs = Vec::new();
        for row in rows {
            tabs.push(tab_from_row(&row)?);
        }
        Ok(tabs)
    }

    /// Resolve the workspace a tab belongs to (tab → project → workspace).
    pub async fn workspace_id_for_tab(&self, tab_id: i32) -> Result<Option<i32>> {
        if let Some(tab) = self.get_tab(tab_id).await? {
            if let Some(project) = self.get_project(tab.project_id).await? {
                return Ok(Some(project.workspace_id));
            }
        }
        Ok(None)
    }

    pub async fn get_tab(&self, id: i32) -> Result<Option<Tab>> {
        let row = sqlx::query(
            "SELECT id, project_id, name, icon, position, pinned, layout_type, focused_pane_id, created_at, updated_at FROM tabs WHERE id = ?1",
        )
        .bind(id)
        .fetch_optional(&self.pool)
        .await?;
        match row {
            Some(row) => Ok(Some(tab_from_row(&row)?)),
            None => Ok(None),
        }
    }

    pub async fn create_tab(&self, project_id: i32, name: &str, icon: Option<&str>) -> Result<Tab> {
        let max_pos: i32 =
            sqlx::query_scalar("SELECT COALESCE(MAX(position), 0) FROM tabs WHERE project_id = ?1")
                .bind(project_id)
                .fetch_one(&self.pool)
                .await?;

        let mut tx = self.pool.begin().await?;
        let row = sqlx::query(
            "INSERT INTO tabs (project_id, name, icon, position) VALUES (?1, ?2, ?3, ?4) RETURNING id, project_id, name, icon, position, pinned, layout_type, focused_pane_id, created_at, updated_at",
        )
        .bind(project_id)
        .bind(name)
        .bind(icon)
        .bind(max_pos + 1)
        .fetch_one(&mut *tx)
        .await?;
        let tab = tab_from_row(&row)?;
        // A new tab becomes the project's focused tab.
        sqlx::query("UPDATE projects SET focused_tab_id = ?1 WHERE id = ?2")
            .bind(tab.id)
            .bind(project_id)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(tab)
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
            "UPDATE tabs SET name = ?1, icon = ?2, position = ?3, pinned = ?4 WHERE id = ?5 RETURNING id, project_id, name, icon, position, pinned, layout_type, focused_pane_id, created_at, updated_at",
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
    /// switching tabs restores the pane the user left it on.
    pub async fn set_focused_pane(&self, tab_id: i32, pane_id: Option<i32>) -> Result<()> {
        sqlx::query("UPDATE tabs SET focused_pane_id = ?1 WHERE id = ?2")
            .bind(pane_id)
            .bind(tab_id)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    pub async fn delete_tab(&self, id: i32) -> Result<()> {
        let tab = self
            .get_tab(id)
            .await?
            .ok_or_else(|| anyhow::anyhow!("tab not found"))?;
        let project_id = tab.project_id;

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

        let count: i32 = sqlx::query_scalar("SELECT COUNT(*) FROM tabs WHERE project_id = ?1")
            .bind(project_id)
            .fetch_one(&mut *tx)
            .await?;

        if count == 0 {
            sqlx::query("DELETE FROM projects WHERE id = ?1")
                .bind(project_id)
                .execute(&mut *tx)
                .await?;
        } else {
            // The deleted tab may have been the focused one (the FK sets NULL);
            // fall back to the project's first remaining tab.
            sqlx::query(
                "UPDATE projects SET focused_tab_id = (SELECT id FROM tabs WHERE project_id = ?1 ORDER BY position LIMIT 1) WHERE id = ?1 AND focused_tab_id IS NULL",
            )
            .bind(project_id)
            .execute(&mut *tx)
            .await?;
        }
        tx.commit().await?;
        Ok(())
    }
}
