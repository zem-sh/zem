use anyhow::{Context, Result};

use crate::util::row::row_text;

use super::Database;

fn user_from_row(row: turso::Row) -> Result<super::User> {
    Ok(super::User {
        uuid: row_text(&row, 0)?,
        username: row_text(&row, 1)?,
    })
}

impl Database {
    pub async fn add_user(&self, username: &str) -> Result<super::User> {
        let uuid = uuid::Uuid::new_v4().to_string();
        let conn = self.db.connect()?;
        conn.execute(
            "INSERT INTO users (uuid, username) VALUES (?1, ?2)",
            (uuid.as_str(), username),
        )
        .await
        .context("failed to insert user")?;
        Ok(super::User {
            uuid,
            username: username.to_string(),
        })
    }

    pub async fn remove_user(&self, uuid: &str) -> Result<super::User> {
        let conn = self.db.connect()?;
        let user = self
            .get_user(uuid)
            .await?
            .ok_or_else(|| anyhow::anyhow!("user not found: {}", uuid))?;
        conn.execute("DELETE FROM users WHERE uuid = ?1", [uuid])
            .await?;
        Ok(user)
    }

    pub async fn remove_user_by_username(&self, username: &str) -> Result<super::User> {
        let conn = self.db.connect()?;
        let user = {
            let mut rows = conn
                .query(
                    "SELECT uuid, username FROM users WHERE username = ?1",
                    [username],
                )
                .await?;
            match rows.next().await? {
                Some(row) => user_from_row(row)?,
                None => anyhow::bail!("user not found: {}", username),
            }
        };
        conn.execute("DELETE FROM users WHERE username = ?1", [username])
            .await?;
        Ok(user)
    }

    pub async fn get_user(&self, uuid: &str) -> Result<Option<super::User>> {
        let conn = self.db.connect()?;
        let mut rows = conn
            .query("SELECT uuid, username FROM users WHERE uuid = ?1", [uuid])
            .await?;
        match rows.next().await? {
            Some(row) => Ok(Some(user_from_row(row)?)),
            None => Ok(None),
        }
    }

    pub async fn list_users(&self) -> Result<Vec<super::User>> {
        let conn = self.db.connect()?;
        let mut rows = conn
            .query("SELECT uuid, username FROM users ORDER BY username", ())
            .await?;
        let mut users = Vec::new();
        while let Some(row) = rows.next().await? {
            users.push(user_from_row(row)?);
        }
        Ok(users)
    }
}
