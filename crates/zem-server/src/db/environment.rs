use anyhow::{Context, Result};

use super::{environment_from_row, Database, Environment};

impl Database {
    pub async fn list_environments(&self, workspace_id: i32) -> Result<Vec<Environment>> {
        let conn = self.db.connect()?;
        let mut rows = conn.query(
            "SELECT id, workspace_id, name, created_at, updated_at FROM environments WHERE workspace_id = ?1 ORDER BY name",
            [workspace_id],
        ).await?;
        let mut envs = Vec::new();
        while let Some(row) = rows.next().await? {
            envs.push(environment_from_row(row)?);
        }
        Ok(envs)
    }

    pub async fn create_environment(&self, workspace_id: i32, name: &str) -> Result<Environment> {
        let conn = self.db.connect()?;
        conn.execute(
            "INSERT INTO environments (workspace_id, name) VALUES (?1, ?2)",
            (workspace_id, name),
        )
        .await?;
        let id = conn.last_insert_rowid() as i32;
        let mut rows = conn.query(
            "SELECT id, workspace_id, name, created_at, updated_at FROM environments WHERE id = ?1",
            [id],
        ).await?;
        let row = rows
            .next()
            .await?
            .context("failed to fetch created environment")?;
        Ok(environment_from_row(row)?)
    }

    pub async fn delete_environment(&self, id: i32) -> Result<()> {
        let conn = self.db.connect()?;
        conn.execute("DELETE FROM environments WHERE id = ?1", [id])
            .await?;
        Ok(())
    }

    pub async fn get_or_create_default_env(&self, workspace_id: i32) -> Result<Environment> {
        let conn = self.db.connect()?;
        let mut rows = conn.query(
            "SELECT id, workspace_id, name, created_at, updated_at FROM environments WHERE workspace_id = ?1 AND name = 'development'",
            [workspace_id],
        ).await?;
        match rows.next().await? {
            Some(row) => Ok(environment_from_row(row)?),
            None => self.create_environment(workspace_id, "development").await,
        }
    }

    pub async fn get_environment_by_name(
        &self,
        workspace_id: i32,
        name: &str,
    ) -> Result<Option<Environment>> {
        let conn = self.db.connect()?;
        let mut rows = conn.query(
            "SELECT id, workspace_id, name, created_at, updated_at FROM environments WHERE workspace_id = ?1 AND name = ?2",
            (workspace_id, name),
        ).await?;
        match rows.next().await? {
            Some(row) => Ok(Some(environment_from_row(row)?)),
            None => Ok(None),
        }
    }
}
