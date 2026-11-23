use std::collections::HashMap;
use std::sync::Arc;

use anyhow::{Context, Result};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;
use tokio::sync::{Mutex, mpsc, watch};

use crate::TaskRun;
use crate::db::Database;

type CancelSender = watch::Sender<bool>;
type ActiveRuns = Arc<Mutex<HashMap<(i32, String), CancelSender>>>;

pub struct TaskRunner {
    active_runs: ActiveRuns,
    event_tx: tokio::sync::broadcast::Sender<crate::Event>,
}
impl TaskRunner {
    pub fn new(event_tx: tokio::sync::broadcast::Sender<crate::Event>) -> Self {
        Self {
            active_runs: Arc::new(Mutex::new(HashMap::new())),
            event_tx,
        }
    }

    pub async fn run_task(
        &self,
        db: &Arc<Database>,
        session_id: i32,
        task_name: &str,
        user_id: &str,
        output_tx: mpsc::Sender<String>,
    ) -> Result<TaskRun> {
        let task = db
            .get_task(session_id, task_name)
            .await?
            .context("task not found")?;

        if !task.allowed_runners.is_empty() && !task.allowed_runners.contains(&user_id.to_string())
        {
            anyhow::bail!(
                "user '{}' is not allowed to run task '{}'",
                user_id,
                task_name
            );
        }

        let session = db
            .get_session(session_id)
            .await?
            .ok_or_else(|| anyhow::anyhow!("session not found"))?;
        let cwd = db
            .get_task_cwd(session_id)
            .await?
            .or_else(|| session.cwd.clone().filter(|path| !path.is_empty()))
            .or_else(|| session.temp_cwd.clone().filter(|path| !path.is_empty()))
            .or_else(|| {
                session
                    .base_directory
                    .clone()
                    .filter(|path| !path.is_empty())
            })
            .unwrap_or_default();

        // Validate cwd is within session's base_directory — but only when the
        // cwd was manually configured. A temp_cwd comes from live terminal
        // navigation, so the user has already chosen that directory.
        if !cwd.is_empty() {
            if session
                .cwd
                .as_deref()
                .map(|c| !c.is_empty())
                .unwrap_or(false)
            {
                if let Err(e) =
                    crate::util::path::validate_task_cwd(&cwd, session.base_directory.as_deref())
                {
                    anyhow::bail!("task cwd validation failed: {}", e);
                }
            }
        }

        let (resolved_script, environment_variables) =
            self.resolve_variables(db, session_id, &task.script).await;
        let (cancel_tx, cancel_rx) = watch::channel(false);
        let mut runs = self.active_runs.lock().await;
        let run_key = (session_id, task_name.to_string());
        if runs.contains_key(&run_key) {
            anyhow::bail!("task '{}' is already running", task_name);
        }
        let run = db.create_task_run(session_id, task_name, user_id).await?;
        db.update_task_status(session_id, task_name, "running", None, "", user_id)
            .await?;
        runs.insert(run_key, cancel_tx);
        drop(runs);

        let _ = self.event_tx.send(crate::Event {
            event_type: "task_run_started".to_string(),
            payload: serde_json::json!({
                "session_id": session_id,
                "run_id": run.id,
                "task_name": task_name,
                "status": "running",
            })
            .to_string(),
            timestamp: std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap_or_default()
                .as_secs() as i64,
        });

        tracing::info!(
            run_id = run.id,
            session_id = session_id,
            task_name = %task_name,
            "task run started"
        );

        let db_clone = db.clone();
        let task_name_owned = task_name.to_string();
        let session_id_owned = session_id;
        let run_id = run.id;
        let user_id_owned = user_id.to_string();
        let active_runs_clone = self.active_runs.clone();
        let event_tx = self.event_tx.clone();

        tokio::spawn(async move {
            let mut output = String::new();
            let result = async {
                let mut command = Command::new("bash");
                command
                    .arg("-c")
                    .arg(&resolved_script)
                    .envs(&environment_variables)
                    .stdout(std::process::Stdio::piped())
                    .stderr(std::process::Stdio::piped());
                if !cwd.is_empty() {
                    command.current_dir(&cwd);
                }
                let mut child = command
                    .spawn()
                    .context("failed to spawn bash script")?;

                let stdout = child.stdout.take().context("failed to capture stdout")?;
                let stderr = child.stderr.take().context("failed to capture stderr")?;

                let (line_tx, mut line_rx) = mpsc::channel::<String>(256);
                let streams: [Box<dyn tokio::io::AsyncRead + Unpin + Send>; 2] = [
                    Box::new(stdout),
                    Box::new(stderr),
                ];
                for stream in streams {
                    let line_tx = line_tx.clone();
                    tokio::spawn(async move {
                        let mut reader = BufReader::new(stream).lines();
                        while let Ok(Some(line)) = reader.next_line().await {
                            if line_tx.send(line).await.is_err() {
                                break;
                            }
                        }
                    });
                }
                drop(line_tx);
                let mut cancelled = cancel_rx;

                loop {
                    tokio::select! {
                        line = line_rx.recv() => {
                            let Some(line) = line else { break };
                            output.push_str(&line);
                            output.push('\n');
                            if let Err(e) = db_clone.append_task_run_output(run_id, &(line.clone() + "\n")).await {
                                tracing::warn!("failed to persist task output: {}", e);
                            }
                            let _ = output_tx.send(line).await;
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

                tracing::info!(
                    run_id = run_id,
                    session_id = session_id_owned,
                    task_name = %task_name_owned,
                    exit_code = exit_code,
                    status = %status_str,
                    "task run finished"
                );

                db_clone
                    .finish_task_run(run_id, status_str, Some(exit_code), &output)
                    .await?;
                db_clone
                    .update_task_status(
                        session_id_owned,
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
                runs.remove(&(session_id_owned, task_name_owned.clone()));
            }

            if let Err(e) = result {
                let _ = db_clone
                    .finish_task_run(run_id, "error", Some(127), &output)
                    .await;
                let _ = db_clone
                    .update_task_status(
                        session_id_owned,
                        &task_name_owned,
                        "error",
                        Some(127),
                        &output,
                        &user_id_owned,
                    )
                    .await;
                tracing::error!("task run failed: {}", e);
            }

            let completed = db_clone.get_task_run(run_id).await.ok().flatten();
            if let Some(completed) = completed {
                let succeeded = completed.status == "success";
                let _ = event_tx.send(crate::Event {
                    event_type: "task_run_finished".to_string(),
                    payload: serde_json::json!({
                        "session_id": session_id_owned,
                        "run_id": run_id,
                        "task_name": &task_name_owned,
                        "status": completed.status,
                        "exit_code": completed.exit_code,
                    })
                    .to_string(),
                    timestamp: std::time::SystemTime::now()
                        .duration_since(std::time::UNIX_EPOCH)
                        .unwrap_or_default()
                        .as_secs() as i64,
                });
                let title = if succeeded {
                    format!("Task completed: {task_name_owned}")
                } else {
                    format!("Task failed: {task_name_owned}")
                };
                let body = format!(
                    "{} · exit code {}",
                    task_name_owned,
                    completed.exit_code.unwrap_or(-1)
                );
                let action = serde_json::json!({
                    "type": "task:run",
                    "session_id": session_id_owned,
                    "run_id": run_id,
                })
                .to_string();
                match db_clone
                    .push_notification(
                        &title,
                        &body,
                        if succeeded { "success" } else { "error" },
                        "Tasks",
                        "global",
                        None,
                        None,
                        false,
                        Some(&action),
                    )
                    .await
                {
                    Ok(notification) => {
                        let payload = serde_json::json!({
                            "notification_id": notification.id,
                            "title": title,
                            "body": body,
                            "level": if succeeded { "success" } else { "error" },
                            "silent": false,
                        });
                        let _ = event_tx.send(crate::Event {
                            event_type: "notification_pushed".to_string(),
                            payload: payload.to_string(),
                            timestamp: std::time::SystemTime::now()
                                .duration_since(std::time::UNIX_EPOCH)
                                .unwrap_or_default()
                                .as_secs() as i64,
                        });
                    }
                    Err(error) => tracing::error!("failed to notify task completion: {error:#}"),
                }
            }
        });

        Ok(run)
    }

    pub async fn cancel_task(&self, session_id: i32, task_name: &str) -> Result<()> {
        let mut runs = self.active_runs.lock().await;
        if let Some(tx) = runs.remove(&(session_id, task_name.to_string())) {
            let _ = tx.send(true);
            Ok(())
        } else {
            anyhow::bail!("no active run for task '{}'", task_name)
        }
    }

    async fn resolve_variables(
        &self,
        db: &Arc<Database>,
        session_id: i32,
        script: &str,
    ) -> (String, HashMap<String, String>) {
        let session = db.get_session(session_id).await.ok().flatten();
        let active_environment_id = session
            .as_ref()
            .and_then(|session| session.active_environment_id);
        let environments = db.list_environments(session_id).await.unwrap_or_default();
        let env_name = active_environment_id
            .and_then(|id| environments.iter().find(|environment| environment.id == id))
            .or_else(|| environments.first())
            .map(|environment| environment.name.as_str())
            .unwrap_or("development");
        let vars = db
            .resolve_variable(session_id, env_name)
            .await
            .unwrap_or_default();

        let session_name = session.as_ref().map(|p| p.name.as_str()).unwrap_or("");
        // Manual cwd wins; fall back to the dynamically-set temp_cwd (the same
        // resolution consumers of the auto working directory use).
        let cwd = session
            .as_ref()
            .and_then(|p| p.cwd.as_deref().or(p.temp_cwd.as_deref()))
            .unwrap_or("");

        let mut result = script.to_string();

        for (key, value) in &vars {
            let placeholder = format!("[[{}]]", key);
            result = result.replace(&placeholder, value);
        }

        result = result.replace("[[SESSION_NAME]]", session_name);
        result = result.replace("[[CWD]]", cwd);

        (result, vars)
    }
}
