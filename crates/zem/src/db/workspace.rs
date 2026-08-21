use anyhow::{Context, Result};
use sqlx::Row;

use super::Database;
use crate::types::{Workspace, WorkspaceRole, WorkspaceUser};

impl Database {
    // ── Workspace CRUD ─────────────────────────────────────────────────────

    pub async fn create_workspace(
        &self,
        name: &str,
        owner_user_id: &str,
        base_directory: Option<&str>,
    ) -> Result<Workspace> {
        let mut tx = self.pool.begin().await?;
        let row = sqlx::query(
            "INSERT INTO workspaces (name, owner_user_id, base_directory) VALUES (?1, ?2, ?3) RETURNING id, name, owner_user_id, focused_project_id, focused_tab_id, focused_pane_id, locked, base_directory, created_at, last_active_at",
        )
        .bind(name)
        .bind(owner_user_id)
        .bind(base_directory)
        .fetch_one(&mut *tx)
        .await
        .context("failed to insert workspace")?;

        let id: i32 = row.get(0);

        // Add owner as workspace_user with owner role
        sqlx::query(
            "INSERT INTO workspace_users (workspace_id, user_id, role) VALUES (?1, ?2, 'owner')",
        )
        .bind(id)
        .bind(owner_user_id)
        .execute(&mut *tx)
        .await
        .context("failed to add owner to workspace")?;

        tx.commit().await?;
        workspace_from_row(&row)
    }

    pub async fn get_workspace(&self, id: i32) -> Result<Option<Workspace>> {
        let row = sqlx::query(
            "SELECT id, name, owner_user_id, focused_project_id, focused_tab_id, focused_pane_id, locked, base_directory, created_at, last_active_at FROM workspaces WHERE id = ?1",
        )
        .bind(id)
        .fetch_optional(&self.pool)
        .await?;
        match row {
            Some(row) => Ok(Some(workspace_from_row(&row)?)),
            None => Ok(None),
        }
    }

    pub async fn list_workspaces(&self) -> Result<Vec<Workspace>> {
        let rows = sqlx::query(
            "SELECT id, name, owner_user_id, focused_project_id, focused_tab_id, focused_pane_id, locked, base_directory, created_at, last_active_at FROM workspaces ORDER BY last_active_at DESC",
        )
        .fetch_all(&self.pool)
        .await?;
        let mut workspaces = Vec::new();
        for row in rows {
            workspaces.push(workspace_from_row(&row)?);
        }
        Ok(workspaces)
    }

    pub async fn list_user_workspaces(&self, user_id: &str) -> Result<Vec<Workspace>> {
        let rows = sqlx::query(
            "SELECT w.id, w.name, w.owner_user_id, w.focused_project_id, w.focused_tab_id, w.focused_pane_id, w.locked, w.base_directory, w.created_at, w.last_active_at FROM workspaces w JOIN workspace_users wu ON w.id = wu.workspace_id WHERE wu.user_id = ?1 ORDER BY w.last_active_at DESC",
        )
        .bind(user_id)
        .fetch_all(&self.pool)
        .await?;
        let mut workspaces = Vec::new();
        for row in rows {
            workspaces.push(workspace_from_row(&row)?);
        }
        Ok(workspaces)
    }

    pub async fn delete_workspace(&self, id: i32) -> Result<()> {
        sqlx::query("DELETE FROM workspaces WHERE id = ?1")
            .bind(id)
            .execute(&self.pool)
            .await
            .context("failed to delete workspace")?;
        Ok(())
    }

    pub async fn rename_workspace(&self, id: i32, name: &str) -> Result<()> {
        sqlx::query("UPDATE workspaces SET name = ?1 WHERE id = ?2")
            .bind(name)
            .bind(id)
            .execute(&self.pool)
            .await
            .context("failed to rename workspace")?;
        Ok(())
    }

    pub async fn set_workspace_base_directory(
        &self,
        id: i32,
        base_directory: Option<&str>,
    ) -> Result<()> {
        sqlx::query("UPDATE workspaces SET base_directory = ?1 WHERE id = ?2")
            .bind(base_directory)
            .bind(id)
            .execute(&self.pool)
            .await
            .context("failed to update workspace base_directory")?;
        Ok(())
    }

    pub async fn ensure_default_workspace(&self, owner_user_id: &str) -> Result<Workspace> {
        // Check if any workspace exists, return the first one
        if let Some(workspace) = self.list_workspaces().await?.into_iter().next() {
            return Ok(workspace);
        }
        // No workspaces exist, create a default one plus a starting project so
        // the user lands on something to work with on first run.
        let workspace = self.create_workspace("Default", owner_user_id, None).await?;
        let project = crate::types::Project::new("untitled".to_string(), workspace.id);
        self.upsert_project(&project).await?;
        Ok(workspace)
    }

    // ── Focus (moved from user.rs) ────────────────────────────────────────

    pub async fn set_focused_project(
        &self,
        workspace_id: i32,
        project_id: Option<i32>,
    ) -> Result<()> {
        sqlx::query("UPDATE workspaces SET focused_project_id = ?1 WHERE id = ?2")
            .bind(project_id)
            .bind(workspace_id)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    pub async fn set_focused_tab(&self, workspace_id: i32, tab_id: Option<i32>) -> Result<()> {
        sqlx::query("UPDATE workspaces SET focused_tab_id = ?1 WHERE id = ?2")
            .bind(tab_id)
            .bind(workspace_id)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    pub async fn set_focused_pane(&self, workspace_id: i32, pane_id: Option<i32>) -> Result<()> {
        sqlx::query("UPDATE workspaces SET focused_pane_id = ?1 WHERE id = ?2")
            .bind(pane_id)
            .bind(workspace_id)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    // ── Locking ───────────────────────────────────────────────────────────

    pub async fn lock_workspace(&self, id: i32) -> Result<()> {
        sqlx::query("UPDATE workspaces SET locked = TRUE WHERE id = ?1")
            .bind(id)
            .execute(&self.pool)
            .await
            .context("failed to lock workspace")?;
        Ok(())
    }

    pub async fn unlock_workspace(&self, id: i32) -> Result<()> {
        sqlx::query("UPDATE workspaces SET locked = FALSE WHERE id = ?1")
            .bind(id)
            .execute(&self.pool)
            .await
            .context("failed to unlock workspace")?;
        Ok(())
    }

    pub async fn is_workspace_locked(&self, id: i32) -> Result<bool> {
        let row = sqlx::query("SELECT locked FROM workspaces WHERE id = ?1")
            .bind(id)
            .fetch_optional(&self.pool)
            .await?;
        match row {
            Some(row) => Ok(row.get::<bool, _>(0)),
            None => Ok(false),
        }
    }

    pub async fn update_last_active(&self, id: i32) -> Result<()> {
        let now = crate::util::time::now_rfc3339();
        sqlx::query("UPDATE workspaces SET last_active_at = ?1 WHERE id = ?2")
            .bind(now)
            .bind(id)
            .execute(&self.pool)
            .await
            .context("failed to update last_active_at")?;
        Ok(())
    }

    // ── Sharing ───────────────────────────────────────────────────────────

    pub async fn add_workspace_user(
        &self,
        workspace_id: i32,
        user_id: &str,
        role: &str,
    ) -> Result<()> {
        sqlx::query(
            "INSERT OR REPLACE INTO workspace_users (workspace_id, user_id, role) VALUES (?1, ?2, ?3)",
        )
        .bind(workspace_id)
        .bind(user_id)
        .bind(role)
        .execute(&self.pool)
        .await
        .context("failed to add user to workspace")?;
        Ok(())
    }

    pub async fn remove_workspace_user(&self, workspace_id: i32, user_id: &str) -> Result<()> {
        sqlx::query("DELETE FROM workspace_users WHERE workspace_id = ?1 AND user_id = ?2")
            .bind(workspace_id)
            .bind(user_id)
            .execute(&self.pool)
            .await
            .context("failed to remove user from workspace")?;
        Ok(())
    }

    pub async fn list_workspace_users(&self, workspace_id: i32) -> Result<Vec<WorkspaceUser>> {
        let rows = sqlx::query(
            "SELECT wu.workspace_id, wu.user_id, COALESCE(u.username, wu.user_id) AS username, wu.role, wu.joined_at
             FROM workspace_users wu
             LEFT JOIN users u ON u.uuid = wu.user_id
             WHERE wu.workspace_id = ?1 ORDER BY wu.joined_at",
        )
        .bind(workspace_id)
        .fetch_all(&self.pool)
        .await?;
        let mut users = Vec::new();
        for row in rows {
            users.push(workspace_user_from_row(&row)?);
        }
        Ok(users)
    }

    pub async fn get_user_workspace_role(
        &self,
        workspace_id: i32,
        user_id: &str,
    ) -> Result<Option<WorkspaceRole>> {
        let row = sqlx::query(
            "SELECT role FROM workspace_users WHERE workspace_id = ?1 AND user_id = ?2",
        )
        .bind(workspace_id)
        .bind(user_id)
        .fetch_optional(&self.pool)
        .await?;
        match row {
            Some(row) => {
                let role_str: String = row.get(0);
                Ok(WorkspaceRole::parse(&role_str))
            }
            None => Ok(None),
        }
    }
}

// ── Row Mappers ──────────────────────────────────────────────────────────

fn workspace_from_row(row: &sqlx::sqlite::SqliteRow) -> Result<Workspace> {
    Ok(Workspace {
        id: row.get(0),
        name: row.get(1),
        owner_user_id: row.get(2),
        focused_project_id: row.get(3),
        focused_tab_id: row.get(4),
        focused_pane_id: row.get(5),
        locked: row.get(6),
        base_directory: row.get(7),
        created_at: row.get(8),
        last_active_at: row.get(9),
    })
}

fn workspace_user_from_row(row: &sqlx::sqlite::SqliteRow) -> Result<WorkspaceUser> {
    let role_str: String = row.get(3);
    let role = WorkspaceRole::parse(&role_str)
        .ok_or_else(|| anyhow::anyhow!("invalid workspace role: {}", role_str))?;
    Ok(WorkspaceUser {
        workspace_id: row.get(0),
        user_id: row.get(1),
        username: row.get(2),
        role,
        joined_at: row.get(4),
        online: false,
    })
}
