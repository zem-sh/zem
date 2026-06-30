use anyhow::Result;
use maal_common::types::Tab;

use super::{tab_from_row, Database};

impl Database {
    pub async fn list_tabs(&self, workspace_id: i32) -> Result<Vec<Tab>> {
        let conn = self.db.connect()?;
        let mut rows = conn.query(
            "SELECT id, workspace_id, name, icon, position, pinned, created_at, updated_at FROM tabs WHERE workspace_id = ?1 ORDER BY position",
            [workspace_id],
        ).await?;
        let mut tabs = Vec::new();
        while let Some(row) = rows.next().await? {
            tabs.push(tab_from_row(row)?);
        }
        Ok(tabs)
    }

    pub async fn get_tab(&self, id: i32) -> Result<Option<Tab>> {
        let conn = self.db.connect()?;
        let mut rows = conn.query(
            "SELECT id, workspace_id, name, icon, position, pinned, created_at, updated_at FROM tabs WHERE id = ?1",
            [id],
        ).await?;
        match rows.next().await? {
            Some(row) => Ok(Some(tab_from_row(row)?)),
            None => Ok(None),
        }
    }

    pub async fn create_tab(
        &self,
        workspace_id: i32,
        name: &str,
        icon: Option<&str>,
    ) -> Result<Tab> {
        let conn = self.db.connect()?;
        let max_pos: i32 = {
            let mut rows = conn
                .query(
                    "SELECT COALESCE(MAX(position), 0) FROM tabs WHERE workspace_id = ?1",
                    [workspace_id],
                )
                .await?;
            if let Some(row) = rows.next().await? {
                row.get_value(0)?.as_integer().copied().unwrap_or(0) as i32
            } else {
                0
            }
        };
        conn.execute(
            "INSERT INTO tabs (workspace_id, name, icon, position) VALUES (?1, ?2, ?3, ?4)",
            (workspace_id, name, icon, max_pos + 1),
        )
        .await?;
        let id = conn.last_insert_rowid() as i32;
        Ok(self.get_tab(id).await?.unwrap())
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
        let conn = self.db.connect()?;
        let new_name = name.unwrap_or(&existing.name);
        let new_icon = if icon.is_some() {
            icon
        } else {
            existing.icon.as_deref()
        };
        let new_position = position.unwrap_or(existing.position);
        let new_pinned = pinned.unwrap_or(existing.pinned);
        conn.execute(
            "UPDATE tabs SET name = ?1, icon = ?2, position = ?3, pinned = ?4 WHERE id = ?5",
            (new_name, new_icon, new_position as i32, new_pinned, id),
        )
        .await?;
        Ok(self.get_tab(id).await?.unwrap())
    }

    pub async fn delete_tab(&self, id: i32) -> Result<()> {
        let tab = self.get_tab(id).await?.unwrap();
        let workspace_id = tab.workspace_id;

        let conn = self.db.connect()?;

        // Delete addon data for all panes in this tab before CASCADE deletes panes
        conn.execute(
            "DELETE FROM addon_data WHERE pane_id IN (SELECT id FROM panes WHERE tab_id = ?1)",
            [id],
        )
        .await?;

        conn.execute("DELETE FROM tabs WHERE id = ?1", [id]).await?;

        // If no tabs remain, delete the workspace
        let count: i32 = {
            let mut rows = conn
                .query(
                    "SELECT COUNT(*) FROM tabs WHERE workspace_id = ?1",
                    [workspace_id],
                )
                .await?;
            if let Some(row) = rows.next().await? {
                row.get_value(0)?.as_integer().copied().unwrap_or(0) as i32
            } else {
                0
            }
        };
        if count == 0 {
            conn.execute("DELETE FROM workspaces WHERE id = ?1", [workspace_id])
                .await?;
        }
        Ok(())
    }
}
