use anyhow::{Context, Result};
use crate::Task;

use super::{task_from_row, Database};

impl Database {
    pub async fn list_tasks(&self, workspace_id: i32) -> Result<Vec<Task>> {
        let rows = sqlx::query(
            "SELECT name, command, description, depends FROM tasks WHERE workspace_id = ?1 ORDER BY name",
        )
        .bind(workspace_id)
        .fetch_all(&self.pool)
        .await?;
        let mut tasks = Vec::new();
        for row in rows {
            tasks.push(task_from_row(&row)?);
        }
        Ok(tasks)
    }

    pub async fn get_task(&self, workspace_id: i32, name: &str) -> Result<Option<Task>> {
        let row = sqlx::query(
            "SELECT name, command, description, depends FROM tasks WHERE workspace_id = ?1 AND name = ?2",
        )
        .bind(workspace_id)
        .bind(name)
        .fetch_optional(&self.pool)
        .await?;
        match row {
            Some(row) => Ok(Some(task_from_row(&row)?)),
            None => Ok(None),
        }
    }

    pub async fn upsert_task(
        &self,
        workspace_id: i32,
        name: &str,
        command: &str,
        description: &str,
        depends: &[String],
    ) -> Result<Task> {
        let depends_json = serde_json::to_string(depends)?;
        sqlx::query(
            "INSERT INTO tasks (workspace_id, name, command, description, depends) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT(workspace_id, name) DO UPDATE SET command = excluded.command, description = excluded.description, depends = excluded.depends",
        )
        .bind(workspace_id)
        .bind(name)
        .bind(command)
        .bind(description)
        .bind(depends_json.as_str())
        .execute(&self.pool)
        .await?;
        self.get_task(workspace_id, name)
            .await?
            .context("task not found after upsert")
    }

    pub async fn remove_task(&self, workspace_id: i32, name: &str) -> Result<()> {
        sqlx::query("DELETE FROM tasks WHERE workspace_id = ?1 AND name = ?2")
            .bind(workspace_id)
            .bind(name)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    pub async fn get_task_cwd(&self, workspace_id: i32) -> Result<Option<String>> {
        let ws = self.get_workspace(workspace_id).await?;
        Ok(ws.and_then(|w| w.cwd))
    }
}
