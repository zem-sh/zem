use anyhow::Result;
use sqlx::Row;
use crate::Workspace;

use super::{workspace_from_row, Database};

impl Database {
    pub async fn upsert_workspace(&self, ws: &Workspace) -> Result<Workspace> {
        if ws.id == 0 {
            let mut tx = self.pool.begin().await?;
            let row = sqlx::query(
                "INSERT INTO workspaces (name, session_id, cwd, icon, position, pinned, active_environment_id) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7) RETURNING id, name, session_id, cwd, icon, position, pinned, active_environment_id, created_at, updated_at",
            )
            .bind(ws.name.as_str())
            .bind(ws.session_id)
            .bind(ws.cwd.as_deref())
            .bind(ws.icon.as_deref())
            .bind(ws.position as i32)
            .bind(ws.pinned)
            .bind(ws.active_environment_id)
            .fetch_one(&mut *tx)
            .await?;
            let id: i32 = row.get(0);
            sqlx::query("INSERT INTO environments (workspace_id, name) VALUES (?1, 'development')")
                .bind(id)
                .execute(&mut *tx)
                .await?;
            sqlx::query("INSERT INTO tabs (workspace_id, name, position) VALUES (?1, 'Terminal', 0)")
                .bind(id)
                .execute(&mut *tx)
                .await?;
            tx.commit().await?;
            Ok(workspace_from_row(&row)?)
        } else {
            let row = sqlx::query(
                "UPDATE workspaces SET name = ?1, session_id = ?2, cwd = ?3, icon = ?4, position = ?5, pinned = ?6, active_environment_id = ?7 WHERE id = ?8 RETURNING id, name, session_id, cwd, icon, position, pinned, active_environment_id, created_at, updated_at",
            )
            .bind(ws.name.as_str())
            .bind(ws.session_id)
            .bind(ws.cwd.as_deref())
            .bind(ws.icon.as_deref())
            .bind(ws.position as i32)
            .bind(ws.pinned)
            .bind(ws.active_environment_id)
            .bind(ws.id)
            .fetch_optional(&self.pool)
            .await?;
            match row {
                Some(row) => Ok(workspace_from_row(&row)?),
                None => Ok(ws.clone()),
            }
        }
    }

    pub async fn get_workspace(&self, id: i32) -> Result<Option<Workspace>> {
        let row = sqlx::query("SELECT id, name, session_id, cwd, icon, position, pinned, active_environment_id, created_at, updated_at FROM workspaces WHERE id = ?1")
            .bind(id)
            .fetch_optional(&self.pool)
            .await?;
        match row {
            Some(row) => Ok(Some(workspace_from_row(&row)?)),
            None => Ok(None),
        }
    }

    pub async fn list_workspaces(&self) -> Result<Vec<Workspace>> {
        let rows = sqlx::query("SELECT id, name, session_id, cwd, icon, position, pinned, active_environment_id, created_at, updated_at FROM workspaces ORDER BY position")
            .fetch_all(&self.pool)
            .await?;
        let mut workspaces = Vec::new();
        for row in rows {
            workspaces.push(workspace_from_row(&row)?);
        }
        Ok(workspaces)
    }

    pub async fn list_workspaces_by_session(&self, session_id: i32) -> Result<Vec<Workspace>> {
        let rows = sqlx::query("SELECT id, name, session_id, cwd, icon, position, pinned, active_environment_id, created_at, updated_at FROM workspaces WHERE session_id = ?1 ORDER BY position")
            .bind(session_id)
            .fetch_all(&self.pool)
            .await?;
        let mut workspaces = Vec::new();
        for row in rows {
            workspaces.push(workspace_from_row(&row)?);
        }
        Ok(workspaces)
    }

    pub async fn delete_workspace(&self, id: i32) -> Result<()> {
        let mut tx = self.pool.begin().await?;
        sqlx::query(
            "DELETE FROM addon_data WHERE pane_id IN (SELECT id FROM panes WHERE tab_id IN (SELECT id FROM tabs WHERE workspace_id = ?1))",
        )
        .bind(id)
        .execute(&mut *tx)
        .await?;
        sqlx::query("DELETE FROM workspaces WHERE id = ?1")
            .bind(id)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(())
    }
}
