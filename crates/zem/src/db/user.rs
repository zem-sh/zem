use anyhow::{Context, Result};

use super::{user_from_row, Database};
use crate::types::UserRole;

impl Database {
    pub async fn add_user(&self, username: &str, role: UserRole) -> Result<super::User> {
        let uuid = uuid::Uuid::new_v4().to_string();
        sqlx::query("INSERT INTO users (uuid, username, role) VALUES (?1, ?2, ?3)")
            .bind(uuid.as_str())
            .bind(username)
            .bind(role.as_str())
            .execute(&self.pool)
            .await
            .context("failed to insert user")?;
        Ok(super::User {
            uuid,
            username: username.to_string(),
            role,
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
            let row = sqlx::query("SELECT uuid, username, role FROM users WHERE username = ?1")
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
        let row = sqlx::query("SELECT uuid, username, role FROM users WHERE uuid = ?1")
            .bind(uuid)
            .fetch_optional(&self.pool)
            .await?;
        match row {
            Some(row) => Ok(Some(user_from_row(&row)?)),
            None => Ok(None),
        }
    }

    pub async fn list_users(&self) -> Result<Vec<super::User>> {
        let rows = sqlx::query("SELECT uuid, username, role FROM users ORDER BY username")
            .fetch_all(&self.pool)
            .await?;
        let mut users = Vec::new();
        for row in rows {
            users.push(user_from_row(&row)?);
        }
        Ok(users)
    }

}
