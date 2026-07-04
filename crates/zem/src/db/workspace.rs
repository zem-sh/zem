use anyhow::Result;
use crate::Workspace;

use super::{workspace_from_row, Database};

impl Database {
    pub async fn upsert_workspace(&self, ws: &Workspace) -> Result<Workspace> {
        if ws.id == 0 {
            let id: i32 = sqlx::query_scalar(
                "INSERT INTO workspaces (name, cwd, icon, position, pinned, active_environment_id) VALUES (?1, ?2, ?3, ?4, ?5, ?6) RETURNING id",
            )
            .bind(ws.name.as_str())
            .bind(ws.cwd.as_deref())
            .bind(ws.icon.as_deref())
            .bind(ws.position as i32)
            .bind(ws.pinned)
            .bind(ws.active_environment_id)
            .fetch_one(&self.pool)
            .await?;
            sqlx::query("INSERT INTO environments (workspace_id, name) VALUES (?1, 'development')")
                .bind(id)
                .execute(&self.pool)
                .await?;
            sqlx::query("INSERT INTO tabs (workspace_id, name, position) VALUES (?1, 'Terminal', 0)")
                .bind(id)
                .execute(&self.pool)
                .await?;
            Ok(self.get_workspace(id).await?.unwrap())
        } else {
            sqlx::query(
                "UPDATE workspaces SET name = ?1, cwd = ?2, icon = ?3, position = ?4, pinned = ?5, active_environment_id = ?6 WHERE id = ?7",
            )
            .bind(ws.name.as_str())
            .bind(ws.cwd.as_deref())
            .bind(ws.icon.as_deref())
            .bind(ws.position as i32)
            .bind(ws.pinned)
            .bind(ws.active_environment_id)
            .bind(ws.id)
            .execute(&self.pool)
            .await?;
            Ok(self.get_workspace(ws.id).await?.unwrap())
        }
    }

    pub async fn get_workspace(&self, id: i32) -> Result<Option<Workspace>> {
        let row = sqlx::query("SELECT id, name, cwd, icon, position, pinned, created_at, updated_at, active_environment_id FROM workspaces WHERE id = ?1")
            .bind(id)
            .fetch_optional(&self.pool)
            .await?;
        match row {
            Some(row) => Ok(Some(workspace_from_row(&row)?)),
            None => Ok(None),
        }
    }

    pub async fn list_workspaces(&self) -> Result<Vec<Workspace>> {
        let rows = sqlx::query("SELECT id, name, cwd, icon, position, pinned, created_at, updated_at, active_environment_id FROM workspaces ORDER BY position")
            .fetch_all(&self.pool)
            .await?;
        let mut workspaces = Vec::new();
        for row in rows {
            workspaces.push(workspace_from_row(&row)?);
        }
        Ok(workspaces)
    }

    pub async fn delete_workspace(&self, id: i32) -> Result<()> {
        sqlx::query(
            "DELETE FROM addon_data WHERE pane_id IN (SELECT id FROM panes WHERE tab_id IN (SELECT id FROM tabs WHERE workspace_id = ?1))",
        )
        .bind(id)
        .execute(&self.pool)
        .await?;
        sqlx::query("DELETE FROM workspaces WHERE id = ?1")
            .bind(id)
            .execute(&self.pool)
            .await?;
        Ok(())
    }
}
