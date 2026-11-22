use anyhow::{Context, Result};

use super::{environment_from_row, Database, Environment};

impl Database {
    pub async fn list_environments(&self, session_id: i32) -> Result<Vec<Environment>> {
        let rows = sqlx::query(
            "SELECT id, session_id, name, created_at, updated_at FROM environments WHERE session_id = ?1 ORDER BY name",
        )
        .bind(session_id)
        .fetch_all(&self.pool)
        .await?;
        let mut envs = Vec::new();
        for row in rows {
            envs.push(environment_from_row(&row)?);
        }
        Ok(envs)
    }

    pub async fn create_environment(&self, session_id: i32, name: &str) -> Result<Environment> {
        let row = sqlx::query(
            "INSERT INTO environments (session_id, name) VALUES (?1, ?2) RETURNING id, session_id, name, created_at, updated_at",
        )
        .bind(session_id)
        .bind(name)
        .fetch_one(&self.pool)
        .await
        .context("failed to create environment")?;
        environment_from_row(&row)
    }

    pub async fn delete_environment(&self, id: i32) -> Result<()> {
        sqlx::query("DELETE FROM environments WHERE id = ?1")
            .bind(id)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    pub async fn get_or_create_default_env(&self, session_id: i32) -> Result<Environment> {
        let row = sqlx::query(
            "SELECT id, session_id, name, created_at, updated_at FROM environments WHERE session_id = ?1 AND name = 'development'",
        )
        .bind(session_id)
        .fetch_optional(&self.pool)
        .await?;
        match row {
            Some(row) => Ok(environment_from_row(&row)?),
            None => self.create_environment(session_id, "development").await,
        }
    }

    pub async fn get_environment_by_name(
        &self,
        session_id: i32,
        name: &str,
    ) -> Result<Option<Environment>> {
        let row = sqlx::query(
            "SELECT id, session_id, name, created_at, updated_at FROM environments WHERE session_id = ?1 AND name = ?2",
        )
        .bind(session_id)
        .bind(name)
        .fetch_optional(&self.pool)
        .await?;
        match row {
            Some(row) => Ok(Some(environment_from_row(&row)?)),
            None => Ok(None),
        }
    }
}
