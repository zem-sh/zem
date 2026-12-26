use crate::{ScheduledTask, Task, TaskExecutor, TaskMeta, TaskRun, TaskSchedule};
use anyhow::{Context, Result};
use sqlx::Row;

use crate::util::time::now_rfc3339;

use super::{task_from_row, task_meta_from_row, task_run_from_row, Database};

impl Database {
    pub async fn list_tasks(&self, session_id: i32) -> Result<Vec<Task>> {
        let rows = sqlx::query(
            "SELECT name, command, description, depends, status, last_exit_code, last_output, last_run_at, last_run_by, allowed_runners, schedule_json, schedule_user_id, executor_json FROM tasks WHERE session_id = ?1 ORDER BY name",
        )
        .bind(session_id)
        .fetch_all(&self.pool)
        .await?;
        let mut tasks = Vec::new();
        for row in rows {
            tasks.push(task_from_row(&row)?);
        }
        Ok(tasks)
    }

    pub async fn list_task_meta(&self, session_id: i32) -> Result<Vec<TaskMeta>> {
        let rows = sqlx::query(
            "SELECT name, command, description, depends, status, last_exit_code, last_run_at, last_run_by, allowed_runners, schedule_json, executor_json FROM tasks WHERE session_id = ?1 ORDER BY name",
        )
        .bind(session_id)
        .fetch_all(&self.pool)
        .await?;
        let mut tasks = Vec::new();
        for row in rows {
            tasks.push(task_meta_from_row(&row)?);
        }
        Ok(tasks)
    }

    pub async fn get_task(&self, session_id: i32, name: &str) -> Result<Option<Task>> {
        let row = sqlx::query(
            "SELECT name, command, description, depends, status, last_exit_code, last_output, last_run_at, last_run_by, allowed_runners, schedule_json, schedule_user_id, executor_json FROM tasks WHERE session_id = ?1 AND name = ?2",
        )
        .bind(session_id)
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
        session_id: i32,
        name: &str,
        script: &str,
        description: &str,
        depends: &[String],
        allowed_runners: &[String],
        schedule: &TaskSchedule,
        schedule_user_id: &str,
        executor: &TaskExecutor,
    ) -> Result<Task> {
        let depends_json = serde_json::to_string(depends)?;
        let runners_json = serde_json::to_string(allowed_runners)?;
        let schedule_json = serde_json::to_string(schedule)?;
        let executor_json = serde_json::to_string(executor)?;
        let row = sqlx::query(
            "INSERT INTO tasks (session_id, name, command, description, depends, allowed_runners, schedule_json, schedule_user_id, executor_json) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9) ON CONFLICT(session_id, name) DO UPDATE SET command = excluded.command, description = excluded.description, depends = excluded.depends, allowed_runners = excluded.allowed_runners, schedule_json = excluded.schedule_json, schedule_user_id = excluded.schedule_user_id, executor_json = excluded.executor_json RETURNING name, command, description, depends, status, last_exit_code, last_output, last_run_at, last_run_by, allowed_runners, schedule_json, schedule_user_id, executor_json",
        )
        .bind(session_id)
        .bind(name)
        .bind(script)
        .bind(description)
        .bind(depends_json.as_str())
        .bind(runners_json.as_str())
        .bind(schedule_json)
        .bind(schedule_user_id)
        .bind(executor_json)
        .fetch_one(&self.pool)
        .await?;
        task_from_row(&row).context("task not found after upsert")
    }

    pub async fn list_scheduled_tasks(&self) -> Result<Vec<ScheduledTask>> {
        let rows = sqlx::query("SELECT session_id, name, schedule_json, schedule_user_id FROM tasks WHERE schedule_json != '{\"type\":\"manual\"}'")
            .fetch_all(&self.pool).await?;
        rows.iter()
            .map(|row| {
                Ok(ScheduledTask {
                    session_id: row.try_get(0)?,
                    name: row.try_get(1)?,
                    schedule: serde_json::from_str(&row.try_get::<String, _>(2)?)?,
                    schedule_user_id: row.try_get(3)?,
                })
            })
            .collect()
    }

    pub async fn replace_task_schedule(
        &self,
        task: &ScheduledTask,
        schedule: &TaskSchedule,
    ) -> Result<bool> {
        let previous = serde_json::to_string(&task.schedule)?;
        let next = serde_json::to_string(schedule)?;
        let result = sqlx::query("UPDATE tasks SET schedule_json = ?1 WHERE session_id = ?2 AND name = ?3 AND schedule_json = ?4")
            .bind(next).bind(task.session_id).bind(&task.name).bind(previous).execute(&self.pool).await?;
        Ok(result.rows_affected() == 1)
    }

    pub async fn remove_task(&self, session_id: i32, name: &str) -> Result<()> {
        sqlx::query("DELETE FROM tasks WHERE session_id = ?1 AND name = ?2")
            .bind(session_id)
            .bind(name)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    pub async fn get_task_cwd(&self, session_id: i32) -> Result<Option<String>> {
        let row = sqlx::query(
            "SELECT COALESCE(NULLIF(cwd, ''), NULLIF(temp_cwd, '')) FROM sessions WHERE id = ?1",
        )
        .bind(session_id)
        .fetch_optional(&self.pool)
        .await?;
        match row {
            Some(row) => Ok(row.try_get(0)?),
            None => Ok(None),
        }
    }

    pub async fn update_task_status(
        &self,
        session_id: i32,
        name: &str,
        status: &str,
        exit_code: Option<i32>,
        output: &str,
        run_by: &str,
    ) -> Result<()> {
        let now = now_rfc3339();
        sqlx::query(
            "UPDATE tasks SET status = ?1, last_exit_code = ?2, last_output = ?3, last_run_at = ?4, last_run_by = ?5 WHERE session_id = ?6 AND name = ?7",
        )
        .bind(status)
        .bind(exit_code)
        .bind(output)
        .bind(&now)
        .bind(run_by)
        .bind(session_id)
        .bind(name)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    pub async fn create_task_run(
        &self,
        session_id: i32,
        task_name: &str,
        run_by: &str,
    ) -> Result<TaskRun> {
        let row = sqlx::query(
            "INSERT INTO task_runs (session_id, task_name, status, run_by) VALUES (?1, ?2, 'running', ?3) RETURNING id, session_id, task_name, status, exit_code, output, started_at, finished_at, duration_secs, run_by",
        )
        .bind(session_id)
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

    pub async fn append_task_run_output(&self, run_id: i32, output: &str) -> Result<()> {
        sqlx::query("UPDATE task_runs SET output = output || ?1 WHERE id = ?2")
            .bind(output)
            .bind(run_id)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    pub async fn list_task_runs(
        &self,
        session_id: i32,
        task_name: Option<&str>,
        limit: i32,
    ) -> Result<Vec<TaskRun>> {
        let rows = if let Some(name) = task_name {
            sqlx::query(
                "SELECT id, session_id, task_name, status, exit_code, output, started_at, finished_at, duration_secs, run_by FROM task_runs WHERE session_id = ?1 AND task_name = ?2 ORDER BY started_at DESC LIMIT ?3",
            )
            .bind(session_id)
            .bind(name)
            .bind(limit)
            .fetch_all(&self.pool)
            .await?
        } else {
            sqlx::query(
                "SELECT id, session_id, task_name, status, exit_code, output, started_at, finished_at, duration_secs, run_by FROM task_runs WHERE session_id = ?1 ORDER BY started_at DESC LIMIT ?2",
            )
            .bind(session_id)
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

    pub async fn clear_task_runs(&self, session_id: i32) -> Result<u64> {
        let result =
            sqlx::query("DELETE FROM task_runs WHERE session_id = ?1 AND status != 'running'")
                .bind(session_id)
                .execute(&self.pool)
                .await?;
        Ok(result.rows_affected())
    }

    pub async fn get_task_run(&self, run_id: i32) -> Result<Option<TaskRun>> {
        let row = sqlx::query(
            "SELECT id, session_id, task_name, status, exit_code, output, started_at, finished_at, duration_secs, run_by FROM task_runs WHERE id = ?1",
        )
        .bind(run_id)
        .fetch_optional(&self.pool)
        .await?;
        match row {
            Some(row) => Ok(Some(task_run_from_row(&row)?)),
            None => Ok(None),
        }
    }

    pub async fn get_task_output(&self, session_id: i32, name: &str) -> Result<Option<String>> {
        let row = sqlx::query("SELECT last_output FROM tasks WHERE session_id = ?1 AND name = ?2")
            .bind(session_id)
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
