use std::collections::HashMap;
use std::sync::Arc;

use anyhow::{Context, Result};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;
use tokio::sync::{mpsc, watch, Mutex};

use crate::db::Database;
use crate::TaskRun;

pub struct TaskRunner {
    active_runs: Arc<Mutex<HashMap<(i32, String), watch::Sender<bool>>>>,
}

impl TaskRunner {
    pub fn new() -> Self {
        Self {
            active_runs: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    pub async fn run_task(
        &self,
        db: &Arc<Database>,
        workspace_id: i32,
        task_name: &str,
        user_id: &str,
        output_tx: mpsc::Sender<String>,
    ) -> Result<TaskRun> {
        let task = db
            .get_task(workspace_id, task_name)
            .await?
            .context("task not found")?;

        if !task.allowed_runners.is_empty() && !task.allowed_runners.contains(&user_id.to_string()) {
            anyhow::bail!("user '{}' is not allowed to run task '{}'", user_id, task_name);
        }

        let run = db.create_task_run(workspace_id, task_name, user_id).await?;
        db.update_task_status(workspace_id, task_name, "running", None, "", user_id)
            .await?;

        let cwd = db.get_task_cwd(workspace_id).await?.unwrap_or_default();

        let resolved_command = self.resolve_variables(db, workspace_id, &task.command).await;

        let (cancel_tx, cancel_rx) = watch::channel(false);
        {
            let mut runs = self.active_runs.lock().await;
            runs.insert((workspace_id, task_name.to_string()), cancel_tx);
        }

        let db_clone = db.clone();
        let task_name_owned = task_name.to_string();
        let workspace_id_owned = workspace_id;
        let run_id = run.id;
        let user_id_owned = user_id.to_string();
        let active_runs_clone = self.active_runs.clone();

        tokio::spawn(async move {
            let result = async {
                let mut child = Command::new("sh")
                    .arg("-c")
                    .arg(&resolved_command)
                    .current_dir(&cwd)
                    .stdout(std::process::Stdio::piped())
                    .stderr(std::process::Stdio::piped())
                    .spawn()
                    .context("failed to spawn command")?;

                let stdout = child.stdout.take().unwrap();
                let stderr = child.stderr.take().unwrap();

                let mut output = String::new();
                let mut stdout_reader = BufReader::new(stdout).lines();
                let mut stderr_reader = BufReader::new(stderr).lines();
                let mut cancelled = cancel_rx;

                loop {
                    tokio::select! {
                        line = stdout_reader.next_line() => {
                            match line {
                                Ok(Some(line)) => {
                                    output.push_str(&line);
                                    output.push('\n');
                                    let _ = output_tx.send(line).await;
                                }
                                Ok(None) => break,
                                Err(e) => {
                                    tracing::warn!("stdout read error: {}", e);
                                    break;
                                }
                            }
                        }
                        line = stderr_reader.next_line() => {
                            match line {
                                Ok(Some(line)) => {
                                    output.push_str(&line);
                                    output.push('\n');
                                    let _ = output_tx.send(line).await;
                                }
                                Ok(None) => {}
                                Err(e) => {
                                    tracing::warn!("stderr read error: {}", e);
                                }
                            }
                        }
                        _ = cancelled.changed() => {
                            if *cancelled.borrow() {
                                let _ = child.kill().await;
                                break;
                            }
                        }
                    }
                }

                let status = child.wait().await?;
                let exit_code = status.code().unwrap_or(-1);
                let status_str = if exit_code == 0 { "success" } else { "error" };

                db_clone
                    .finish_task_run(run_id, status_str, Some(exit_code), &output)
                    .await?;
                db_clone
                    .update_task_status(
                        workspace_id_owned,
                        &task_name_owned,
                        status_str,
                        Some(exit_code),
                        &output,
                        &user_id_owned,
                    )
                    .await?;

                Ok::<(), anyhow::Error>(())
            }
            .await;

            {
                let mut runs = active_runs_clone.lock().await;
                runs.remove(&(workspace_id_owned, task_name_owned));
            }

            if let Err(e) = result {
                tracing::error!("task run failed: {}", e);
            }
        });

        Ok(run)
    }

    pub async fn cancel_task(&self, workspace_id: i32, task_name: &str) -> Result<()> {
        let mut runs = self.active_runs.lock().await;
        if let Some(tx) = runs.remove(&(workspace_id, task_name.to_string())) {
            let _ = tx.send(true);
            Ok(())
        } else {
            anyhow::bail!("no active run for task '{}'", task_name)
        }
    }

    async fn resolve_variables(&self, db: &Arc<Database>, workspace_id: i32, command: &str) -> String {
        let env_name = "development";
        let vars = db.resolve_variable(workspace_id, env_name).await.unwrap_or_default();

        let ws = db.get_workspace(workspace_id).await.ok().flatten();
        let ws_name = ws.as_ref().map(|w| w.name.as_str()).unwrap_or("");
        let cwd = ws.as_ref().and_then(|w| w.cwd.as_deref()).unwrap_or("");

        let mut result = command.to_string();

        for (key, value) in &vars {
            let placeholder = format!("[[{}]]", key);
            result = result.replace(&placeholder, value);
        }

        result = result.replace("[[WORKSPACE_NAME]]", ws_name);
        result = result.replace("[[CWD]]", cwd);

        result
    }
}

impl Default for TaskRunner {
    fn default() -> Self {
        Self::new()
    }
}
