use anyhow::{Context, Result};

use super::{environment_from_row, Database, Environment};

impl Database {
    pub async fn list_environments(&self, workspace_id: i32) -> Result<Vec<Environment>> {
        let rows = sqlx::query(
            "SELECT id, workspace_id, name, created_at, updated_at FROM environments WHERE workspace_id = ?1 ORDER BY name",
        )
        .bind(workspace_id)
        .fetch_all(&self.pool)
        .await?;
        let mut envs = Vec::new();
        for row in rows {
            envs.push(environment_from_row(&row)?);
        }
        Ok(envs)
    }

    pub async fn create_environment(&self, workspace_id: i32, name: &str) -> Result<Environment> {
        let id: i32 = sqlx::query_scalar(
            "INSERT INTO environments (workspace_id, name) VALUES (?1, ?2) RETURNING id",
        )
        .bind(workspace_id)
        .bind(name)
        .fetch_one(&self.pool)
        .await?;
        let row = sqlx::query(
            "SELECT id, workspace_id, name, created_at, updated_at FROM environments WHERE id = ?1",
        )
        .bind(id)
        .fetch_one(&self.pool)
        .await
        .context("failed to fetch created environment")?;
        Ok(environment_from_row(&row)?)
    }

    pub async fn delete_environment(&self, id: i32) -> Result<()> {
        sqlx::query("DELETE FROM environments WHERE id = ?1")
            .bind(id)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    pub async fn get_or_create_default_env(&self, workspace_id: i32) -> Result<Environment> {
        let row = sqlx::query(
            "SELECT id, workspace_id, name, created_at, updated_at FROM environments WHERE workspace_id = ?1 AND name = 'development'",
        )
        .bind(workspace_id)
        .fetch_optional(&self.pool)
        .await?;
        match row {
            Some(row) => Ok(environment_from_row(&row)?),
            None => self.create_environment(workspace_id, "development").await,
        }
    }

    pub async fn get_environment_by_name(
        &self,
        workspace_id: i32,
        name: &str,
    ) -> Result<Option<Environment>> {
        let row = sqlx::query(
            "SELECT id, workspace_id, name, created_at, updated_at FROM environments WHERE workspace_id = ?1 AND name = ?2",
        )
        .bind(workspace_id)
        .bind(name)
        .fetch_optional(&self.pool)
        .await?;
        match row {
            Some(row) => Ok(Some(environment_from_row(&row)?)),
            None => Ok(None),
        }
    }
}
