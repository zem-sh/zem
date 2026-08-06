use crate::{Task, TaskMeta, TaskRun};
use anyhow::{Context, Result};
use sqlx::Row;

use crate::util::time::now_rfc3339;

use super::{task_from_row, task_meta_from_row, task_run_from_row, Database};

impl Database {
    pub async fn list_tasks(&self, project_id: i32) -> Result<Vec<Task>> {
        let rows = sqlx::query(
            "SELECT name, command, description, depends, status, last_exit_code, last_output, last_run_at, last_run_by, allowed_runners FROM tasks WHERE project_id = ?1 ORDER BY name",
        )
        .bind(project_id)
        .fetch_all(&self.pool)
        .await?;
        let mut tasks = Vec::new();
        for row in rows {
            tasks.push(task_from_row(&row)?);
        }
        Ok(tasks)
    }

    pub async fn list_task_meta(&self, project_id: i32) -> Result<Vec<TaskMeta>> {
        let rows = sqlx::query(
            "SELECT name, command, description, depends, status, last_exit_code, last_run_at, last_run_by, allowed_runners FROM tasks WHERE project_id = ?1 ORDER BY name",
        )
        .bind(project_id)
        .fetch_all(&self.pool)
        .await?;
        let mut tasks = Vec::new();
        for row in rows {
            tasks.push(task_meta_from_row(&row)?);
        }
        Ok(tasks)
    }

    pub async fn get_task(&self, project_id: i32, name: &str) -> Result<Option<Task>> {
        let row = sqlx::query(
            "SELECT name, command, description, depends, status, last_exit_code, last_output, last_run_at, last_run_by, allowed_runners FROM tasks WHERE project_id = ?1 AND name = ?2",
        )
        .bind(project_id)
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
        project_id: i32,
        name: &str,
        command: &str,
        description: &str,
        depends: &[String],
        allowed_runners: &[String],
    ) -> Result<Task> {
        let depends_json = serde_json::to_string(depends)?;
        let runners_json = serde_json::to_string(allowed_runners)?;
        let row = sqlx::query(
            "INSERT INTO tasks (project_id, name, command, description, depends, allowed_runners) VALUES (?1, ?2, ?3, ?4, ?5, ?6) ON CONFLICT(project_id, name) DO UPDATE SET command = excluded.command, description = excluded.description, depends = excluded.depends, allowed_runners = excluded.allowed_runners RETURNING name, command, description, depends, status, last_exit_code, last_output, last_run_at, last_run_by, allowed_runners",
        )
        .bind(project_id)
        .bind(name)
        .bind(command)
        .bind(description)
        .bind(depends_json.as_str())
        .bind(runners_json.as_str())
        .fetch_one(&self.pool)
        .await?;
        task_from_row(&row).context("task not found after upsert")
    }

    pub async fn remove_task(&self, project_id: i32, name: &str) -> Result<()> {
        sqlx::query("DELETE FROM tasks WHERE project_id = ?1 AND name = ?2")
            .bind(project_id)
            .bind(name)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    pub async fn get_task_cwd(&self, project_id: i32) -> Result<Option<String>> {
        let row = sqlx::query(
            "SELECT COALESCE(NULLIF(cwd, ''), NULLIF(temp_cwd, '')) FROM projects WHERE id = ?1",
        )
        .bind(project_id)
        .fetch_optional(&self.pool)
        .await?;
        match row {
            Some(row) => Ok(row.try_get(0)?),
            None => Ok(None),
        }
    }

    pub async fn update_task_status(
        &self,
        project_id: i32,
        name: &str,
        status: &str,
        exit_code: Option<i32>,
        output: &str,
        run_by: &str,
    ) -> Result<()> {
        let now = now_rfc3339();
        sqlx::query(
            "UPDATE tasks SET status = ?1, last_exit_code = ?2, last_output = ?3, last_run_at = ?4, last_run_by = ?5 WHERE project_id = ?6 AND name = ?7",
        )
        .bind(status)
        .bind(exit_code)
        .bind(output)
        .bind(&now)
        .bind(run_by)
        .bind(project_id)
        .bind(name)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    pub async fn create_task_run(
        &self,
        project_id: i32,
        task_name: &str,
        run_by: &str,
    ) -> Result<TaskRun> {
        let row = sqlx::query(
            "INSERT INTO task_runs (project_id, task_name, status, run_by) VALUES (?1, ?2, 'running', ?3) RETURNING id, project_id, task_name, status, exit_code, output, started_at, finished_at, duration_secs, run_by",
        )
        .bind(project_id)
        .bind(task_name)
        .bind(run_by)
        .fetch_one(&self.pool)
        .await?;
        task_run_from_row(&row)
    }

    pub async fn finish_task_run(
        &self,
        run_id: i32,
        status: &str,
        exit_code: Option<i32>,
        output: &str,
    ) -> Result<()> {
        let now = now_rfc3339();
        sqlx::query(
            "UPDATE task_runs SET status = ?1, exit_code = ?2, output = ?3, finished_at = ?4, duration_secs = (julianday(?4) - julianday(started_at)) * 86400 WHERE id = ?5",
        )
        .bind(status)
        .bind(exit_code)
        .bind(output)
        .bind(&now)
        .bind(run_id)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    pub async fn list_task_runs(
        &self,
        project_id: i32,
        task_name: Option<&str>,
        limit: i32,
    ) -> Result<Vec<TaskRun>> {
        let rows = if let Some(name) = task_name {
            sqlx::query(
                "SELECT id, project_id, task_name, status, exit_code, output, started_at, finished_at, duration_secs, run_by FROM task_runs WHERE project_id = ?1 AND task_name = ?2 ORDER BY started_at DESC LIMIT ?3",
            )
            .bind(project_id)
            .bind(name)
            .bind(limit)
            .fetch_all(&self.pool)
            .await?
        } else {
            sqlx::query(
                "SELECT id, project_id, task_name, status, exit_code, output, started_at, finished_at, duration_secs, run_by FROM task_runs WHERE project_id = ?1 ORDER BY started_at DESC LIMIT ?2",
            )
            .bind(project_id)
            .bind(limit)
            .fetch_all(&self.pool)
            .await?
        };
        let mut runs = Vec::new();
        for row in rows {
            runs.push(task_run_from_row(&row)?);
        }
        Ok(runs)
    }

    pub async fn get_task_run(&self, run_id: i32) -> Result<Option<TaskRun>> {
        let row = sqlx::query(
            "SELECT id, project_id, task_name, status, exit_code, output, started_at, finished_at, duration_secs, run_by FROM task_runs WHERE id = ?1",
        )
        .bind(run_id)
        .fetch_optional(&self.pool)
        .await?;
        match row {
            Some(row) => Ok(Some(task_run_from_row(&row)?)),
            None => Ok(None),
        }
    }

    pub async fn get_task_output(&self, project_id: i32, name: &str) -> Result<Option<String>> {
        let row = sqlx::query("SELECT last_output FROM tasks WHERE project_id = ?1 AND name = ?2")
            .bind(project_id)
            .bind(name)
            .fetch_optional(&self.pool)
            .await?;
        match row {
            Some(row) => {
                let output: String = row.try_get(0)?;
                Ok(Some(output))
            }
            None => Ok(None),
        }
    }
}
