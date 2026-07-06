use clap::Subcommand;
use colored::Colorize;

use crate::client::GrpcClient;
use crate::resolver::resolve_workspace_id;
use crate::table::DockerTable;

#[derive(Subcommand, Clone)]
pub enum TaskCommand {
    /// List tasks for workspace
    Ls {
        /// Workspace ID or name
        workspace: String,
    },

    /// Get task details
    Get {
        /// Workspace ID or name
        workspace: String,

        /// Task name
        name: String,
    },

    /// Add a task
    Add {
        /// Workspace ID or name
        workspace: String,

        /// Task name
        name: String,

        /// Command to execute (supports [[VAR]] interpolation)
        #[arg(long, short = 'C')]
        command: String,

        /// Description
        #[arg(long, short = 'D')]
        description: Option<String>,

        /// Dependencies (other task names)
        #[arg(long, value_delimiter = ',')]
        depends: Option<Vec<String>>,

        /// Allowed runners (user UUIDs, empty = anyone)
        #[arg(long, value_delimiter = ',')]
        runners: Option<Vec<String>>,
    },

    /// Update a task
    Update {
        /// Workspace ID or name
        workspace: String,

        /// Task name
        name: String,

        /// New command
        #[arg(long, short = 'C')]
        command: Option<String>,

        /// New description
        #[arg(long, short = 'D')]
        description: Option<String>,

        /// New dependencies
        #[arg(long, value_delimiter = ',')]
        depends: Option<Vec<String>>,

        /// New allowed runners
        #[arg(long, value_delimiter = ',')]
        runners: Option<Vec<String>>,
    },

    /// Delete a task
    Delete {
        /// Workspace ID or name
        workspace: String,

        /// Task name
        name: String,
    },

    /// Run a task (streams output in real-time)
    Run {
        /// Workspace ID or name
        workspace: String,

        /// Task name
        name: String,

        /// User ID running the task
        #[arg(long, short = 'u', default_value = "local")]
        user: String,
    },

    /// Show task run history
    History {
        /// Workspace ID or name
        workspace: String,

        /// Task name (optional, shows all tasks if omitted)
        name: Option<String>,

        /// Number of runs to show
        #[arg(long, short = 'n', default_value = "10")]
        limit: i32,
    },
}

pub async fn run(cmd: TaskCommand, client: &mut GrpcClient, json: bool) -> anyhow::Result<()> {
    match cmd {
        TaskCommand::Ls { workspace } => {
            let ws_id = resolve_workspace_id(client, &workspace).await?;
            let tasks = client.list_tasks(ws_id).await?;

            if json {
                let items: Vec<serde_json::Value> = tasks
                    .iter()
                    .map(|t| serde_json::json!({
                        "name": t.name,
                        "command": t.command,
                        "description": t.description,
                        "depends": t.depends,
                        "status": t.status,
                        "last_exit_code": t.last_exit_code,
                        "last_run_at": t.last_run_at,
                        "last_run_by": t.last_run_by,
                        "allowed_runners": t.allowed_runners,
                    }))
                    .collect();
                println!("{}", serde_json::to_string(&items)?);
                return Ok(());
            }

            if tasks.is_empty() {
                println!("{}", "No tasks configured.".dimmed());
                return Ok(());
            }

            let mut table = DockerTable::new(vec!["NAME", "COMMAND", "STATUS", "LAST RUN"]);
                for t in &tasks {
                    let status = match t.status.as_str() {
                        "running" => "running".green().to_string(),
                        "error" => "error".red().to_string(),
                        "success" => "success".yellow().to_string(),
                        _ => "idle".dimmed().to_string(),
                    };
                    table.add_row(vec![
                        t.name.clone(),
                        t.command.clone(),
                        status,
                        t.last_run_at.clone().unwrap_or_default(),
                    ]);
                }
                table.print();
        }

        TaskCommand::Get { workspace, name } => {
            let ws_id = resolve_workspace_id(client, &workspace).await?;
            let task = client.get_task(ws_id, &name).await?;

            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({
                    "name": task.name,
                    "command": task.command,
                    "description": task.description,
                    "depends": task.depends,
                    "status": task.status,
                    "last_exit_code": task.last_exit_code,
                    "last_output": task.last_output,
                    "last_run_at": task.last_run_at,
                    "last_run_by": task.last_run_by,
                    "allowed_runners": task.allowed_runners,
                }))?);
                return Ok(());
            }

            println!("{}: {}", "Name".bold(), task.name);
            println!("{}: {}", "Command".bold(), task.command);
            if let Some(desc) = &task.description {
                println!("{}: {}", "Description".bold(), desc);
            }
            if !task.depends.is_empty() {
                println!("{}: {}", "Dependencies".bold(), task.depends.join(", "));
            }
            println!("{}: {}", "Status".bold(), task.status);
            if let Some(code) = task.last_exit_code {
                println!("{}: {}", "Last Exit Code".bold(), code);
            }
            if let Some(at) = &task.last_run_at {
                println!("{}: {}", "Last Run At".bold(), at);
            }
            if let Some(by) = &task.last_run_by {
                if !by.is_empty() {
                    println!("{}: {}", "Last Run By".bold(), by);
                }
            }
            if !task.allowed_runners.is_empty() {
                println!("{}: {}", "Allowed Runners".bold(), task.allowed_runners.join(", "));
            }
        }

        TaskCommand::Add { workspace, name, command, description, depends, runners } => {
            let ws_id = resolve_workspace_id(client, &workspace).await?;
            let deps = depends.unwrap_or_default();
            let runners = runners.unwrap_or_default();
            let task = client.add_task(ws_id, &name, &command, description.as_deref(), &deps, &runners).await?;

            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({
                    "name": task.name,
                    "command": task.command,
                    "description": task.description,
                    "depends": task.depends,
                }))?);
                return Ok(());
            }

            println!(
                "{} Added task '{}' ({})",
                "✓".green().bold(),
                task.name.cyan(),
                task.command.dimmed()
            );
        }

        TaskCommand::Update { workspace, name, command, description, depends, runners } => {
            let ws_id = resolve_workspace_id(client, &workspace).await?;
            let deps = depends.as_deref();
            let runners = runners.as_deref();
            let task = client.update_task(ws_id, &name, command.as_deref(), description.as_deref(), deps, runners).await?;

            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({
                    "name": task.name,
                    "command": task.command,
                    "description": task.description,
                    "depends": task.depends,
                }))?);
                return Ok(());
            }

            println!(
                "{} Updated task '{}' ({})",
                "✓".green().bold(),
                task.name.cyan(),
                task.command.dimmed()
            );
        }

        TaskCommand::Delete { workspace, name } => {
            let ws_id = resolve_workspace_id(client, &workspace).await?;
            client.remove_task(ws_id, &name).await?;

            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({"ok": true}))?);
                return Ok(());
            }

            println!("{} Removed task '{}'", "✓".green().bold(), name.cyan());
        }

        TaskCommand::Run { workspace, name, user } => {
            let ws_id = resolve_workspace_id(client, &workspace).await?;
            println!("Running task '{}'...", name.cyan());

            let (exit_code, output, _run_id) = client.run_task(ws_id, &name, &user).await?;

            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({
                    "exit_code": exit_code,
                    "output": output,
                }))?);
                return Ok(());
            }

            if !output.is_empty() {
                println!("{}", output);
            }

            if exit_code == 0 {
                println!("{} Task '{}' completed", "✓".green().bold(), name.cyan());
            } else {
                println!("{} Task '{}' failed with exit code {}", "✗".red().bold(), name.cyan(), exit_code);
            }
        }

        TaskCommand::History { workspace, name, limit } => {
            let ws_id = resolve_workspace_id(client, &workspace).await?;
            let runs = client.list_task_runs(ws_id, name.as_deref().unwrap_or(""), limit).await?;

            if json {
                let items: Vec<serde_json::Value> = runs
                    .iter()
                    .map(|r| serde_json::json!({
                        "id": r.id,
                        "task_name": r.task_name,
                        "status": r.status,
                        "exit_code": r.exit_code,
                        "started_at": r.started_at,
                        "finished_at": r.finished_at,
                        "duration_secs": r.duration_secs,
                        "run_by": r.run_by,
                    }))
                    .collect();
                println!("{}", serde_json::to_string(&items)?);
                return Ok(());
            }

            if runs.is_empty() {
                println!("{}", "No task runs found.".dimmed());
                return Ok(());
            }

            let mut table = DockerTable::new(vec!["ID", "TASK", "STATUS", "EXIT", "DURATION", "RUN BY", "STARTED"]);
            for r in &runs {
                let status = match r.status.as_str() {
                    "running" => "running".green().to_string(),
                    "error" => "error".red().to_string(),
                    "success" => "success".yellow().to_string(),
                    _ => r.status.clone(),
                };
                let duration = r.duration_secs
                    .map(|d| format!("{:.1}s", d))
                    .unwrap_or_default();
                table.add_row(vec![
                    r.id.to_string(),
                    r.task_name.clone(),
                    status,
                    if r.exit_code != 0 { r.exit_code.to_string() } else { String::new() },
                    duration,
                    r.run_by.clone(),
                    r.started_at.clone(),
                ]);
            }
            table.print();
        }
    }

    Ok(())
}
