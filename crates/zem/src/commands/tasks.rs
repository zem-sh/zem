use clap::Subcommand;
use colored::Colorize;

use crate::client::GrpcClient;
use crate::resolver::resolve_workspace_id;
use crate::table::DockerTable;

#[derive(Subcommand, Clone)]
pub enum TasksCommand {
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

        /// Command to execute
        #[arg(long, short = 'C')]
        command: String,

        /// Description
        #[arg(long, short = 'D')]
        description: Option<String>,

        /// Dependencies (other task names)
        #[arg(long, value_delimiter = ',')]
        depends: Option<Vec<String>>,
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
    },

    /// Remove a task
    Remove {
        /// Workspace ID or name
        workspace: String,

        /// Task name
        name: String,
    },

    /// Run a task
    Run {
        /// Workspace ID or name
        workspace: String,

        /// Task name
        name: String,
    },
}

pub async fn run(cmd: TasksCommand, client: &mut GrpcClient, json: bool) -> anyhow::Result<()> {
    match cmd {
        TasksCommand::Ls { workspace } => {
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
                    }))
                    .collect();
                println!("{}", serde_json::to_string(&items)?);
                return Ok(());
            }

            if tasks.is_empty() {
                println!("{}", "No tasks configured.".dimmed());
                return Ok(());
            }

            let mut table = DockerTable::new(vec!["NAME", "COMMAND", "DESCRIPTION", "DEPENDS"]);
                for t in &tasks {
                    table.add_row(vec![
                        t.name.clone(),
                        t.command.clone(),
                        t.description.clone().unwrap_or_default(),
                        t.depends.join(", "),
                    ]);
                }
                table.print();
        }

        TasksCommand::Get { workspace, name } => {
            let ws_id = resolve_workspace_id(client, &workspace).await?;
            let task = client.get_task(ws_id, &name).await?;

            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({
                    "name": task.name,
                    "command": task.command,
                    "description": task.description,
                    "depends": task.depends,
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
        }

        TasksCommand::Add { workspace, name, command, description, depends } => {
            let ws_id = resolve_workspace_id(client, &workspace).await?;
            let deps = depends.unwrap_or_default();
            let task = client.add_task(ws_id, &name, &command, description.as_deref(), &deps).await?;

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

        TasksCommand::Update { workspace, name, command, description, depends } => {
            let ws_id = resolve_workspace_id(client, &workspace).await?;
            let deps = depends.as_deref();
            let task = client.update_task(ws_id, &name, command.as_deref(), description.as_deref(), deps).await?;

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

        TasksCommand::Remove { workspace, name } => {
            let ws_id = resolve_workspace_id(client, &workspace).await?;
            client.remove_task(ws_id, &name).await?;

            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({"ok": true}))?);
                return Ok(());
            }

            println!("{} Removed task '{}'", "✓".green().bold(), name.cyan());
        }

        TasksCommand::Run { workspace, name } => {
            let ws_id = resolve_workspace_id(client, &workspace).await?;
            println!("Running task '{}'...", name.cyan());

            let (exit_code, output) = client.run_task(ws_id, &name).await?;

            if !output.is_empty() {
                println!("{}", output);
            }

            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({
                    "exit_code": exit_code,
                    "output": output,
                }))?);
                return Ok(());
            }

            if exit_code == 0 {
                println!("{} Task '{}' completed", "✓".green().bold(), name.cyan());
            } else {
                println!("{} Task '{}' failed with exit code {}", "✗".red().bold(), name.cyan(), exit_code);
            }
        }
    }

    Ok(())
}
