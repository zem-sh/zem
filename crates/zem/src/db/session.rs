use anyhow::{Context, Result};
use sqlx::Row;

use super::Database;
use crate::types::{Session, SessionRole, SessionUser};

impl Database {
    // ── Session CRUD ──────────────────────────────────────────────────────

    pub async fn create_session(&self, name: &str, owner_user_id: &str) -> Result<Session> {
        let mut tx = self.pool.begin().await?;
        let row = sqlx::query(
            "INSERT INTO sessions (name, owner_user_id) VALUES (?1, ?2) RETURNING id, name, owner_user_id, focused_workspace_id, focused_tab_id, focused_pane_id, locked, created_at, last_active_at",
        )
        .bind(name)
        .bind(owner_user_id)
        .fetch_one(&mut *tx)
        .await
        .context("failed to insert session")?;

        let id: i32 = row.get(0);

        // Add owner as session_user with owner role
        sqlx::query(
            "INSERT INTO session_users (session_id, user_id, role) VALUES (?1, ?2, 'owner')",
        )
        .bind(id)
        .bind(owner_user_id)
        .execute(&mut *tx)
        .await
        .context("failed to add owner to session")?;

        tx.commit().await?;
        session_from_row(&row)
    }

    pub async fn get_session(&self, id: i32) -> Result<Option<Session>> {
        let row = sqlx::query(
            "SELECT id, name, owner_user_id, focused_workspace_id, focused_tab_id, focused_pane_id, locked, created_at, last_active_at FROM sessions WHERE id = ?1",
        )
        .bind(id)
        .fetch_optional(&self.pool)
        .await?;
        match row {
            Some(row) => Ok(Some(session_from_row(&row)?)),
            None => Ok(None),
        }
    }

    pub async fn list_sessions(&self) -> Result<Vec<Session>> {
        let rows = sqlx::query(
            "SELECT id, name, owner_user_id, focused_workspace_id, focused_tab_id, focused_pane_id, locked, created_at, last_active_at FROM sessions ORDER BY last_active_at DESC",
        )
        .fetch_all(&self.pool)
        .await?;
        let mut sessions = Vec::new();
        for row in rows {
            sessions.push(session_from_row(&row)?);
        }
        Ok(sessions)
    }

    pub async fn list_user_sessions(&self, user_id: &str) -> Result<Vec<Session>> {
        let rows = sqlx::query(
            "SELECT s.id, s.name, s.owner_user_id, s.focused_workspace_id, s.focused_tab_id, s.focused_pane_id, s.locked, s.created_at, s.last_active_at FROM sessions s JOIN session_users su ON s.id = su.session_id WHERE su.user_id = ?1 ORDER BY s.last_active_at DESC",
        )
        .bind(user_id)
        .fetch_all(&self.pool)
        .await?;
        let mut sessions = Vec::new();
        for row in rows {
            sessions.push(session_from_row(&row)?);
        }
        Ok(sessions)
    }

    pub async fn delete_session(&self, id: i32) -> Result<()> {
        sqlx::query("DELETE FROM sessions WHERE id = ?1")
            .bind(id)
            .execute(&self.pool)
            .await
            .context("failed to delete session")?;
        Ok(())
    }

    pub async fn rename_session(&self, id: i32, name: &str) -> Result<()> {
        sqlx::query("UPDATE sessions SET name = ?1 WHERE id = ?2")
            .bind(name)
            .bind(id)
            .execute(&self.pool)
            .await
            .context("failed to rename session")?;
        Ok(())
    }

    pub async fn ensure_default_session(&self, owner_user_id: &str) -> Result<Session> {
        // Check if any session exists, return the first one
        if let Some(session) = self.list_sessions().await?.into_iter().next() {
            return Ok(session);
        }
        // No sessions exist, create a default one
        self.create_session("Default", owner_user_id).await
    }

    // ── Focus (moved from user.rs) ───────────────────────────────────────

    pub async fn set_focused_workspace(&self, session_id: i32, workspace_id: Option<i32>) -> Result<()> {
        sqlx::query("UPDATE sessions SET focused_workspace_id = ?1 WHERE id = ?2")
            .bind(workspace_id)
            .bind(session_id)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    pub async fn set_focused_tab(&self, session_id: i32, tab_id: Option<i32>) -> Result<()> {
        sqlx::query("UPDATE sessions SET focused_tab_id = ?1 WHERE id = ?2")
            .bind(tab_id)
            .bind(session_id)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    pub async fn set_focused_pane(&self, session_id: i32, pane_id: Option<i32>) -> Result<()> {
        sqlx::query("UPDATE sessions SET focused_pane_id = ?1 WHERE id = ?2")
            .bind(pane_id)
            .bind(session_id)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    // ── Locking ───────────────────────────────────────────────────────────

    pub async fn lock_session(&self, id: i32) -> Result<()> {
        sqlx::query("UPDATE sessions SET locked = TRUE WHERE id = ?1")
            .bind(id)
            .execute(&self.pool)
            .await
            .context("failed to lock session")?;
        Ok(())
    }

    pub async fn unlock_session(&self, id: i32) -> Result<()> {
        sqlx::query("UPDATE sessions SET locked = FALSE WHERE id = ?1")
            .bind(id)
            .execute(&self.pool)
            .await
            .context("failed to unlock session")?;
        Ok(())
    }

    pub async fn is_session_locked(&self, id: i32) -> Result<bool> {
        let row = sqlx::query("SELECT locked FROM sessions WHERE id = ?1")
            .bind(id)
            .fetch_optional(&self.pool)
            .await?;
        match row {
            Some(row) => Ok(row.get::<bool, _>(0)),
            None => Ok(false),
        }
    }

    // ── Sharing ───────────────────────────────────────────────────────────

    pub async fn add_session_user(&self, session_id: i32, user_id: &str, role: &str) -> Result<()> {
        sqlx::query(
            "INSERT OR REPLACE INTO session_users (session_id, user_id, role) VALUES (?1, ?2, ?3)",
        )
        .bind(session_id)
        .bind(user_id)
        .bind(role)
        .execute(&self.pool)
        .await
        .context("failed to add user to session")?;
        Ok(())
    }

    pub async fn remove_session_user(&self, session_id: i32, user_id: &str) -> Result<()> {
        sqlx::query("DELETE FROM session_users WHERE session_id = ?1 AND user_id = ?2")
            .bind(session_id)
            .bind(user_id)
            .execute(&self.pool)
            .await
            .context("failed to remove user from session")?;
        Ok(())
    }

    pub async fn list_session_users(&self, session_id: i32) -> Result<Vec<SessionUser>> {
        let rows = sqlx::query(
            "SELECT session_id, user_id, role, joined_at FROM session_users WHERE session_id = ?1 ORDER BY joined_at",
        )
        .bind(session_id)
        .fetch_all(&self.pool)
        .await?;
        let mut users = Vec::new();
        for row in rows {
            users.push(session_user_from_row(&row)?);
        }
        Ok(users)
    }
}

// ── Row Mappers ──────────────────────────────────────────────────────────

fn session_from_row(row: &sqlx::sqlite::SqliteRow) -> Result<Session> {
    Ok(Session {
        id: row.get(0),
        name: row.get(1),
        owner_user_id: row.get(2),
        focused_workspace_id: row.get(3),
        focused_tab_id: row.get(4),
        focused_pane_id: row.get(5),
        locked: row.get(6),
        created_at: row.get(7),
        last_active_at: row.get(8),
    })
}

fn session_user_from_row(row: &sqlx::sqlite::SqliteRow) -> Result<SessionUser> {
    let role_str: String = row.get(2);
    let role = SessionRole::from_str(&role_str)
        .ok_or_else(|| anyhow::anyhow!("invalid session role: {}", role_str))?;
    Ok(SessionUser {
        session_id: row.get(0),
        user_id: row.get(1),
        role,
        joined_at: row.get(3),
    })
}
