use anyhow::Result;
use maal_common::Workspace;

use super::{workspace_from_row, Database};

impl Database {
    pub async fn upsert_workspace(&self, ws: &Workspace) -> Result<Workspace> {
        let conn = self.db.connect()?;
        if ws.id == 0 {
            conn.execute(
                "INSERT INTO workspaces (name, cwd, icon, position, pinned) VALUES (?1, ?2, ?3, ?4, ?5)",
                (
                    ws.name.as_str(),
                    ws.cwd.as_deref(),
                    ws.icon.as_deref(),
                    ws.position as i32,
                    ws.pinned,
                ),
            )
            .await?;
            let id = conn.last_insert_rowid() as i32;
            conn.execute(
                "INSERT INTO environments (workspace_id, name) VALUES (?1, 'development')",
                [id],
            )
            .await?;
            conn.execute(
                "INSERT INTO tabs (workspace_id, name, position) VALUES (?1, 'Terminal', 0)",
                [id],
            )
            .await?;
            Ok(self.get_workspace(id).await?.unwrap())
        } else {
            conn.execute(
                "UPDATE workspaces SET name = ?1, cwd = ?2, icon = ?3, position = ?4, pinned = ?5 WHERE id = ?6",
                (
                    ws.name.as_str(),
                    ws.cwd.as_deref(),
                    ws.icon.as_deref(),
                    ws.position as i32,
                    ws.pinned,
                    ws.id,
                ),
            )
            .await?;
            Ok(self.get_workspace(ws.id).await?.unwrap())
        }
    }

    pub async fn get_workspace(&self, id: i32) -> Result<Option<Workspace>> {
        let conn = self.db.connect()?;
        let mut rows = conn.query("SELECT id, name, cwd, icon, position, pinned, created_at, updated_at FROM workspaces WHERE id = ?1", [id]).await?;
        match rows.next().await? {
            Some(row) => Ok(Some(workspace_from_row(row)?)),
            None => Ok(None),
        }
    }

    pub async fn list_workspaces(&self) -> Result<Vec<Workspace>> {
        let conn = self.db.connect()?;
        let mut rows = conn.query("SELECT id, name, cwd, icon, position, pinned, created_at, updated_at FROM workspaces ORDER BY position", ()).await?;
        let mut workspaces = Vec::new();
        while let Some(row) = rows.next().await? {
            workspaces.push(workspace_from_row(row)?);
        }
        Ok(workspaces)
    }

    pub async fn delete_workspace(&self, id: i32) -> Result<()> {
        let conn = self.db.connect()?;
        // Delete addon data for all panes in this workspace before CASCADE deletes tabs/panes
        conn.execute(
            "DELETE FROM addon_data WHERE pane_id IN (SELECT id FROM panes WHERE tab_id IN (SELECT id FROM tabs WHERE workspace_id = ?1))",
            [id],
        )
        .await?;
        conn.execute("DELETE FROM workspaces WHERE id = ?1", [id])
            .await?;
        Ok(())
    }
}
