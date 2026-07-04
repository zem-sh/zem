use anyhow::{Context, Result};

use super::{user_from_row, Database};

impl Database {
    pub async fn add_user(&self, username: &str) -> Result<super::User> {
        let uuid = uuid::Uuid::new_v4().to_string();
        sqlx::query("INSERT INTO users (uuid, username) VALUES (?1, ?2)")
            .bind(uuid.as_str())
            .bind(username)
            .execute(&self.pool)
            .await
            .context("failed to insert user")?;
        Ok(super::User {
            uuid,
            username: username.to_string(),
            focused_workspace_id: None,
            focused_tab_id: None,
            focused_pane_id: None,
        })
    }

    pub async fn remove_user(&self, uuid: &str) -> Result<super::User> {
        let user = self
            .get_user(uuid)
            .await?
            .ok_or_else(|| anyhow::anyhow!("user not found: {}", uuid))?;
        sqlx::query("DELETE FROM users WHERE uuid = ?1")
            .bind(uuid)
            .execute(&self.pool)
            .await?;
        Ok(user)
    }

    pub async fn remove_user_by_username(&self, username: &str) -> Result<super::User> {
        let user = {
            let row = sqlx::query("SELECT uuid, username, focused_workspace_id, focused_tab_id, focused_pane_id FROM users WHERE username = ?1")
                .bind(username)
                .fetch_optional(&self.pool)
                .await?;
            match row {
                Some(row) => user_from_row(&row)?,
                None => anyhow::bail!("user not found: {}", username),
            }
        };
        sqlx::query("DELETE FROM users WHERE username = ?1")
            .bind(username)
            .execute(&self.pool)
            .await?;
        Ok(user)
    }

    pub async fn get_user(&self, uuid: &str) -> Result<Option<super::User>> {
        let row = sqlx::query("SELECT uuid, username, focused_workspace_id, focused_tab_id, focused_pane_id FROM users WHERE uuid = ?1")
            .bind(uuid)
            .fetch_optional(&self.pool)
            .await?;
        match row {
            Some(row) => Ok(Some(user_from_row(&row)?)),
            None => Ok(None),
        }
    }

    pub async fn list_users(&self) -> Result<Vec<super::User>> {
        let rows = sqlx::query("SELECT uuid, username, focused_workspace_id, focused_tab_id, focused_pane_id FROM users ORDER BY username")
            .fetch_all(&self.pool)
            .await?;
        let mut users = Vec::new();
        for row in rows {
            users.push(user_from_row(&row)?);
        }
        Ok(users)
    }

    pub async fn set_focused_workspace(&self, user_uuid: &str, workspace_id: Option<i32>) -> Result<()> {
        sqlx::query("UPDATE users SET focused_workspace_id = ?1 WHERE uuid = ?2")
            .bind(workspace_id)
            .bind(user_uuid)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    pub async fn set_focused_tab(&self, user_uuid: &str, tab_id: Option<i32>) -> Result<()> {
        sqlx::query("UPDATE users SET focused_tab_id = ?1 WHERE uuid = ?2")
            .bind(tab_id)
            .bind(user_uuid)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    pub async fn set_focused_pane(&self, user_uuid: &str, pane_id: Option<i32>) -> Result<()> {
        sqlx::query("UPDATE users SET focused_pane_id = ?1 WHERE uuid = ?2")
            .bind(pane_id)
            .bind(user_uuid)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    pub async fn ensure_user(&self, uuid: &str, username: &str) -> Result<()> {
        sqlx::query("INSERT OR IGNORE INTO users (uuid, username) VALUES (?1, ?2)")
            .bind(uuid)
            .bind(username)
            .execute(&self.pool)
            .await?;
        Ok(())
    }
}
