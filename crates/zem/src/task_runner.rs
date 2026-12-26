use std::collections::HashMap;
use std::sync::Arc;

use anyhow::{Context, Result};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;
use tokio::sync::{mpsc, watch, Mutex};

use crate::addon_manager::{AddonManager, OperationDispatch, OperationKind, OperationScope};
use crate::api::guard::{role_has_permission, Permission};
use crate::db::Database;
use crate::types::{TaskExecutor, TaskOperationKind, TaskOperationScope, UserRole};
use crate::TaskRun;

type CancelSender = watch::Sender<bool>;
type ActiveRuns = Arc<Mutex<HashMap<(i32, String), CancelSender>>>;

pub struct TaskRunner {
    active_runs: ActiveRuns,
    event_tx: tokio::sync::broadcast::Sender<crate::Event>,
    addon_manager: Arc<AddonManager>,
}
impl TaskRunner {
    pub fn new(
        event_tx: tokio::sync::broadcast::Sender<crate::Event>,
        addon_manager: Arc<AddonManager>,
    ) -> Self {
        Self {
            active_runs: Arc::new(Mutex::new(HashMap::new())),
            event_tx,
            addon_manager,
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

        let session_cwd = crate::api::helpers::resolve_cwd_from_session(&session);
        let is_script = matches!(task.executor, TaskExecutor::Script);
        let (resolved_script, environment_variables) = if is_script {
            self.resolve_variables(db, session_id, &task.script).await
        } else {
            (String::new(), HashMap::new())
        };
        let executor = task.executor.clone();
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
        let addon_manager = self.addon_manager.clone();
        let runner_user_id = user_id_owned.clone();

        tokio::spawn(async move {
            let mut output = String::new();
            let mut cancelled = cancel_rx;
            let result = async {
                match &executor {
                    TaskExecutor::Script => {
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

                        let stdout =
                            child.stdout.take().context("failed to capture stdout")?;
                        let stderr =
                            child.stderr.take().context("failed to capture stderr")?;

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
                        let mut cancelled_run = false;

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
                                        cancelled_run = true;
                                        let _ = child.kill().await;
                                        break;
                                    }
                                }
                            }
                        }

                        let status = child.wait().await?;
                        let exit_code = if cancelled_run {
                            130
                        } else {
                            status.code().unwrap_or(-1)
                        };
                        let status_str = if exit_code == 0 { "success" } else { "error" };
                        if cancelled_run {
                            let line = "Task cancelled before completion".to_string();
                            output.push_str(&line);
                            output.push('\n');
                            let _ = db_clone
                                .append_task_run_output(run_id, &(line.clone() + "\n"))
                                .await;
                            let _ = output_tx.send(line).await;
                        }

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
                    TaskExecutor::AddonOperation {
                        addon_id,
                        operation,
                        kind,
                        scope,
                        params,
                    } => {
                        let (status_str, exit_code, text) = run_addon_operation(
                            &db_clone,
                            &addon_manager,
                            session_id_owned,
                            &runner_user_id,
                            session_cwd.as_deref(),
                            addon_id,
                            operation,
                            *kind,
                            *scope,
                            params,
                            &mut cancelled,
                        )
                        .await;
                        output.push_str(&text);
                        output.push('\n');
                        if let Err(e) = db_clone
                            .append_task_run_output(run_id, &(text.clone() + "\n"))
                            .await
                        {
                            tracing::warn!("failed to persist task output: {}", e);
                        }
                        let _ = output_tx.send(text).await;
                        db_clone
                            .finish_task_run(run_id, &status_str, Some(exit_code), &output)
                            .await?;
                        db_clone
                            .update_task_status(
                                session_id_owned,
                                &task_name_owned,
                                &status_str,
                                Some(exit_code),
                                &output,
                                &user_id_owned,
                            )
                            .await?;
                        tracing::info!(
                            run_id = run_id,
                            session_id = session_id_owned,
                            task_name = %task_name_owned,
                            exit_code = exit_code,
                            status = %status_str,
                            "task run finished"
                        );
                        Ok::<(), anyhow::Error>(())
                    }
                }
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
        let runs = self.active_runs.lock().await;
        if let Some(tx) = runs.get(&(session_id, task_name.to_string())) {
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

async fn wait_for_cancel(rx: &mut watch::Receiver<bool>) {
    loop {
        if *rx.borrow() {
            return;
        }
        if rx.changed().await.is_err() {
            return;
        }
    }
}

/// Execute a pane-independent add-on operation with the task runner user's
/// authority. Cancellation drops the in-flight host request and resets the
/// add-on connection; the add-on handler may still finish in its process, so a
/// cancelled mutation's effects may be unknown.
async fn run_addon_operation(
    db: &Database,
    addon_manager: &AddonManager,
    session_id: i32,
    user_id: &str,
    session_cwd: Option<&str>,
    addon_id: &str,
    operation: &str,
    kind: TaskOperationKind,
    scope: TaskOperationScope,
    params: &str,
    cancel_rx: &mut watch::Receiver<bool>,
) -> (String, i32, String) {
    let manager_kind = match kind {
        TaskOperationKind::Query => OperationKind::Query,
        TaskOperationKind::Mutation => OperationKind::Mutation,
    };
    let manager_scope = match scope {
        TaskOperationScope::Server => OperationScope::Server,
        TaskOperationScope::Session => OperationScope::Session,
    };
    let run = async {
        let user = db
            .get_user(user_id)
            .await
            .context("failed to load task runner user")?
            .ok_or_else(|| anyhow::anyhow!("task runner user '{}' not found", user_id))?;
        let permission = if manager_kind == OperationKind::Query {
            Permission::Read
        } else {
            Permission::Write
        };
        if !role_has_permission(&user.role, &permission) {
            anyhow::bail!(
                "user '{}' is not allowed to run add-on {} tasks",
                user_id,
                kind.as_str()
            );
        }
        addon_manager
            .validate_backend_operation(addon_id, manager_kind, manager_scope, operation)
            .await
            .map_err(|error| anyhow::anyhow!(error))?;
        let role = match user.role {
            UserRole::Admin => zem_addon_protocol::CallerRole::Admin,
            UserRole::User => zem_addon_protocol::CallerRole::User,
            UserRole::ReadOnly => zem_addon_protocol::CallerRole::ReadOnly,
        };
        let context = zem_addon_protocol::ExecutionContext {
            caller: Some(zem_addon_protocol::CallerContext {
                user_uuid: user.uuid,
                role,
            }),
            session_id: if manager_scope == OperationScope::Session {
                Some(session_id)
            } else {
                None
            },
        };
        let cwd = if manager_scope == OperationScope::Session {
            session_cwd
        } else {
            None
        };
        let response = addon_manager
            .execute_addon_operation(
                addon_id,
                operation,
                manager_kind,
                params.as_bytes(),
                OperationDispatch::Backend {
                    scope: manager_scope,
                },
                cwd,
                &context,
            )
            .await
            .map_err(|error| anyhow::anyhow!("addon operation failed: {error}"))?;
        let parsed = crate::addon_manager::parse_operation_response(&response)
            .map_err(|error| anyhow::anyhow!("addon operation failed: {error}"))?;
        if let Some(error) = parsed.error {
            anyhow::bail!("addon operation failed: {error}");
        }
        Ok::<String, anyhow::Error>(parsed.payload)
    };
    tokio::pin!(run);
    let selected = tokio::select! {
        result = &mut run => Some(result),
        _ = wait_for_cancel(cancel_rx) => None,
    };
    match selected {
        None => (
            "error".to_string(),
            130,
            "Task cancelled before completion".to_string(),
        ),
        Some(Ok(payload)) => (
            "success".to_string(),
            0,
            if payload.is_empty() {
                "null".to_string()
            } else {
                payload
            },
        ),
        Some(Err(error)) => ("error".to_string(), 1, format!("{error:#}")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::addon_manager::manifest::AddonManifest;
    use crate::types::{TaskOperationKind, TaskOperationScope, TaskSchedule, UserRole};
    use base64::Engine;
    use tokio::io::BufReader;
    use tokio::net::UnixListener;
    use zem_addon_protocol::framing::{read_message, write_message};
    use zem_addon_protocol::JsonMessage;

    fn test_dir(label: &str) -> std::path::PathBuf {
        let path = std::env::temp_dir().join(format!(
            "zem-test-task-runner-{label}-{}",
            uuid::Uuid::new_v4()
        ));
        std::fs::create_dir_all(&path).unwrap();
        path
    }

    async fn test_db() -> (Arc<Database>, std::path::PathBuf) {
        let path =
            std::env::temp_dir().join(format!("zem-test-task-runner-{}.db", uuid::Uuid::new_v4()));
        let db = crate::db::open_database(&path)
            .await
            .expect("open test database");
        (Arc::new(db), path)
    }

    fn cleanup_db(path: &std::path::Path) {
        let _ = std::fs::remove_file(path);
        let _ = std::fs::remove_file(format!("{}-wal", path.display()));
        let _ = std::fs::remove_file(format!("{}-shm", path.display()));
    }

    async fn fixture(db: &Database, role: UserRole) -> (i32, String, std::path::PathBuf) {
        let user = db.add_user("runner", role).await.unwrap();
        let cwd = test_dir("cwd");
        let mut session = crate::Session::new(format!("session-{}", uuid::Uuid::new_v4()));
        session.cwd = Some(cwd.to_string_lossy().into_owned());
        let session = db.upsert_session(&session).await.unwrap();
        (session.id, user.uuid, cwd)
    }

    fn socket_path() -> std::path::PathBuf {
        std::env::temp_dir().join(format!("zr-{}.sock", uuid::Uuid::new_v4()))
    }

    fn task_manifest() -> AddonManifest {
        toml::from_str(
            r#"
id = "com.example.tasks"
name = "tasks"
version = "1.0.0"

[[query]]
name = "session_status"
scope = "session"

[[mutation]]
name = "refresh"
scope = "server"
"#,
        )
        .unwrap()
    }

    fn addon_task(
        operation: &str,
        kind: TaskOperationKind,
        scope: TaskOperationScope,
    ) -> TaskExecutor {
        TaskExecutor::AddonOperation {
            addon_id: "com.example.tasks".into(),
            operation: operation.into(),
            kind,
            scope,
            params: "{}".into(),
        }
    }

    async fn drain_output(mut rx: mpsc::Receiver<String>) -> Vec<String> {
        let mut lines = Vec::new();
        while let Some(line) = tokio::time::timeout(std::time::Duration::from_secs(2), rx.recv())
            .await
            .expect("task run should finish promptly")
        {
            lines.push(line);
        }
        lines
    }

    #[tokio::test]
    async fn addon_operation_task_runs_with_caller_session_context_and_records_result() {
        let (db, db_path) = test_db().await;
        let (session_id, user_id, cwd) = fixture(&db, UserRole::User).await;
        let socket = socket_path();
        let listener = UnixListener::bind(&socket).unwrap();
        let manager = Arc::new(AddonManager::empty());
        manager.register_manifest_with_socket_for_test(
            task_manifest(),
            socket.to_string_lossy().into_owned(),
        );
        let (event_tx, _event_rx) = tokio::sync::broadcast::channel(32);
        let runner = TaskRunner::new(event_tx, manager);
        let executor = addon_task(
            "session_status",
            TaskOperationKind::Query,
            TaskOperationScope::Session,
        );
        db.upsert_task(
            session_id,
            "job",
            "",
            "",
            &[],
            &[],
            &TaskSchedule::Interval {
                every_seconds: 60,
                next_run_at: "2099-01-01T00:00:00Z".into(),
            },
            &user_id,
            &executor,
        )
        .await
        .unwrap();
        let scheduled = db.list_scheduled_tasks().await.unwrap();
        assert!(scheduled
            .iter()
            .any(|task| task.name == "job" && task.schedule_user_id == user_id));

        let expected_user = user_id.clone();
        let expected_cwd = cwd.to_string_lossy().into_owned();
        let server = tokio::spawn(async move {
            let (stream, _) = listener.accept().await.unwrap();
            let (reader, mut writer) = stream.into_split();
            let mut reader = BufReader::new(reader);
            let request = read_message(&mut reader).await.unwrap().unwrap();
            assert_eq!(request.method.as_deref(), Some("execute_backend_operation"));
            let params = request.params.unwrap();
            assert_eq!(params["scope"], "session");
            assert_eq!(params["operation"], "session_status");
            assert_eq!(params["kind"], "query");
            assert_eq!(params["cwd"], expected_cwd);
            assert_eq!(params["context"]["session_id"], session_id);
            assert_eq!(params["context"]["caller"]["user_uuid"], expected_user);
            let payload = base64::engine::general_purpose::STANDARD.encode(br#"{"ok":true}"#);
            write_message(
                &mut writer,
                &JsonMessage::response(
                    request.id,
                    serde_json::json!({
                        "is_final": true,
                        "payload": payload,
                        "error": "",
                    }),
                ),
            )
            .await
            .unwrap();
        });
        let (tx, rx) = mpsc::channel(16);
        let run = runner
            .run_task(&db, session_id, "job", &user_id, tx)
            .await
            .unwrap();
        let lines = drain_output(rx).await;
        server.await.unwrap();
        assert_eq!(lines, vec![r#"{"ok":true}"#]);

        let task = db.get_task(session_id, "job").await.unwrap().unwrap();
        assert_eq!(task.status, "success");
        assert_eq!(task.last_exit_code, Some(0));
        assert!(task.last_output.contains(r#"{"ok":true}"#));
        assert_eq!(task.executor, executor);
        let finished = db.get_task_run(run.id).await.unwrap().unwrap();
        assert_eq!(finished.status, "success");
        assert_eq!(finished.exit_code, Some(0));

        let _ = std::fs::remove_dir_all(&cwd);
        let _ = std::fs::remove_file(&socket);
        cleanup_db(&db_path);
    }

    #[tokio::test]
    async fn addon_operation_task_reports_permission_and_manifest_failures() {
        let (db, db_path) = test_db().await;
        let (session_id, readonly_user, cwd) = fixture(&db, UserRole::ReadOnly).await;
        let manager = Arc::new(AddonManager::empty());
        manager.register_manifest_for_test(task_manifest());
        let (event_tx, _event_rx) = tokio::sync::broadcast::channel(32);
        let runner = TaskRunner::new(event_tx, manager);

        db.upsert_task(
            session_id,
            "mutate",
            "",
            "",
            &[],
            &[],
            &TaskSchedule::Manual,
            "",
            &addon_task(
                "refresh",
                TaskOperationKind::Mutation,
                TaskOperationScope::Server,
            ),
        )
        .await
        .unwrap();
        let (tx, rx) = mpsc::channel(16);
        runner
            .run_task(&db, session_id, "mutate", &readonly_user, tx)
            .await
            .unwrap();
        let lines = drain_output(rx).await;
        assert!(lines.join("\n").contains("not allowed"), "{lines:?}");
        let task = db.get_task(session_id, "mutate").await.unwrap().unwrap();
        assert_eq!(task.status, "error");
        assert_eq!(task.last_exit_code, Some(1));

        let normal_user = db.add_user("normal", UserRole::User).await.unwrap();
        db.upsert_task(
            session_id,
            "missing",
            "",
            "",
            &[],
            &[],
            &TaskSchedule::Manual,
            "",
            &addon_task(
                "does_not_exist",
                TaskOperationKind::Query,
                TaskOperationScope::Server,
            ),
        )
        .await
        .unwrap();
        let (tx, rx) = mpsc::channel(16);
        runner
            .run_task(&db, session_id, "missing", &normal_user.uuid, tx)
            .await
            .unwrap();
        let lines = drain_output(rx).await;
        assert!(lines.join("\n").contains("does not declare"), "{lines:?}");
        let task = db.get_task(session_id, "missing").await.unwrap().unwrap();
        assert_eq!(task.status, "error");

        let _ = std::fs::remove_dir_all(&cwd);
        cleanup_db(&db_path);
    }

    #[tokio::test]
    async fn cancelling_addon_operation_task_stops_waiting_and_records_cancelled() {
        let (db, db_path) = test_db().await;
        let (session_id, user_id, cwd) = fixture(&db, UserRole::User).await;
        let socket = socket_path();
        let listener = UnixListener::bind(&socket).unwrap();
        let manager = Arc::new(AddonManager::empty());
        manager.register_manifest_with_socket_for_test(
            task_manifest(),
            socket.to_string_lossy().into_owned(),
        );
        let (event_tx, _event_rx) = tokio::sync::broadcast::channel(32);
        let runner = TaskRunner::new(event_tx, manager);
        db.upsert_task(
            session_id,
            "slow",
            "",
            "",
            &[],
            &[],
            &TaskSchedule::Manual,
            "",
            &addon_task(
                "session_status",
                TaskOperationKind::Query,
                TaskOperationScope::Session,
            ),
        )
        .await
        .unwrap();

        let (started_tx, started_rx) = tokio::sync::oneshot::channel();
        let server = tokio::spawn(async move {
            let (stream, _) = listener.accept().await.unwrap();
            let (reader, _writer) = stream.into_split();
            let mut reader = BufReader::new(reader);
            let request = read_message(&mut reader).await.unwrap().unwrap();
            assert_eq!(request.method.as_deref(), Some("execute_backend_operation"));
            let _ = started_tx.send(());
            tokio::time::sleep(std::time::Duration::from_secs(10)).await;
        });
        let (tx, rx) = mpsc::channel(16);
        runner
            .run_task(&db, session_id, "slow", &user_id, tx)
            .await
            .unwrap();
        tokio::time::timeout(std::time::Duration::from_secs(2), started_rx)
            .await
            .expect("operation should start")
            .expect("started signal");
        runner.cancel_task(session_id, "slow").await.unwrap();
        let lines = drain_output(rx).await;
        assert!(lines.join("\n").contains("cancelled"), "{lines:?}");
        let task = db.get_task(session_id, "slow").await.unwrap().unwrap();
        assert_eq!(task.status, "error");
        assert_eq!(task.last_exit_code, Some(130));
        assert!(task.last_output.contains("cancelled"));
        server.abort();

        let _ = std::fs::remove_dir_all(&cwd);
        let _ = std::fs::remove_file(&socket);
        cleanup_db(&db_path);
    }
}
