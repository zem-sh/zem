use anyhow::{Context, Result};
use maal_common::Task;

use super::{task_from_row, Database};

impl Database {
    pub async fn list_tasks(&self, workspace_id: i32) -> Result<Vec<Task>> {
        let conn = self.db.connect()?;
        let mut rows = conn.query(
            "SELECT name, command, description, depends FROM tasks WHERE workspace_id = ?1 ORDER BY name",
            [workspace_id],
        ).await?;
        let mut tasks = Vec::new();
        while let Some(row) = rows.next().await? {
            tasks.push(task_from_row(row)?);
        }
        Ok(tasks)
    }

    pub async fn get_task(&self, workspace_id: i32, name: &str) -> Result<Option<Task>> {
        let conn = self.db.connect()?;
        let mut rows = conn.query(
            "SELECT name, command, description, depends FROM tasks WHERE workspace_id = ?1 AND name = ?2",
            (workspace_id, name),
        ).await?;
        match rows.next().await? {
            Some(row) => Ok(Some(task_from_row(row)?)),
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
        let conn = self.db.connect()?;
        conn.execute(
            "INSERT INTO tasks (workspace_id, name, command, description, depends) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT(workspace_id, name) DO UPDATE SET command = excluded.command, description = excluded.description, depends = excluded.depends",
            (workspace_id, name, command, description, depends_json.as_str()),
        )
        .await?;
        self.get_task(workspace_id, name)
            .await?
            .context("task not found after upsert")
    }

    pub async fn remove_task(&self, workspace_id: i32, name: &str) -> Result<()> {
        let conn = self.db.connect()?;
        conn.execute(
            "DELETE FROM tasks WHERE workspace_id = ?1 AND name = ?2",
            (workspace_id, name),
        )
        .await?;
        Ok(())
    }

    pub async fn get_task_cwd(&self, workspace_id: i32) -> Result<Option<String>> {
        let ws = self.get_workspace(workspace_id).await?;
        Ok(ws.and_then(|w| w.cwd))
    }
}
