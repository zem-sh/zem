use clap::Subcommand;
use colored::Colorize;

use crate::client::GrpcClient;
use crate::table::DockerTable;
use super::{tools, env, tasks};

#[derive(Subcommand)]
pub enum WorkspaceCommand {
    /// List workspaces on a server
    Ls,

    /// Create a new workspace
    Create {
        /// Workspace name
        #[arg(long)]
        name: String,

        /// Working directory
        #[arg(long)]
        cwd: Option<String>,

        /// Icon (emoji or icon name)
        #[arg(long)]
        icon: Option<String>,
    },

    /// Get workspace details
    Get {
        /// Workspace ID
        #[arg(value_name = "WSID")]
        workspace: i32,
    },

    /// Update a workspace
    Update {
        /// Workspace ID
        #[arg(value_name = "WSID")]
        workspace: i32,

        /// New name
        #[arg(long)]
        name: Option<String>,

        /// New working directory
        #[arg(long)]
        cwd: Option<String>,

        /// New icon
        #[arg(long)]
        icon: Option<String>,

        /// Focused pane ID
        #[arg(long)]
        focused_pane_id: Option<i32>,
    },

    /// Delete a workspace
    Delete {
        /// Workspace ID
        #[arg(value_name = "WSID")]
        workspace: i32,
    },

    /// Dev tools management
    Tools {
        #[command(subcommand)]
        command: tools::ToolsCommand,
    },

    /// Environment variables management
    Env {
        #[command(subcommand)]
        command: env::EnvCommand,
    },

    /// Tasks management
    Tasks {
        #[command(subcommand)]
        command: tasks::TasksCommand,
    },
}

pub async fn run(cmd: WorkspaceCommand, client: &mut GrpcClient, server_name: &str, json: bool) -> anyhow::Result<()> {
    // Resolve server name to server_id
    let servers = client.list_servers().await?;
    let server_id = servers
        .iter()
        .find(|s| s.name == server_name)
        .map(|s| s.id)
        .ok_or_else(|| anyhow::anyhow!("server '{}' not found", server_name))?;

    match cmd {
        WorkspaceCommand::Ls => {
            let workspaces = client.list_workspaces(server_id).await?;

            if json {
                let items: Vec<serde_json::Value> = workspaces
                    .iter()
                    .map(|w| serde_json::json!({
                        "id": w.id,
                        "name": w.name,
                        "cwd": w.cwd,
                        "icon": w.icon,
                        "position": w.position,
                        "created_at": w.created_at,
                        "updated_at": w.updated_at,
                    }))
                    .collect();
                println!("{}", serde_json::to_string(&items)?);
                return Ok(());
            }

            if workspaces.is_empty() {
                println!("{}", "No workspaces on this server.".dimmed());
                return Ok(());
            }

            let mut table = DockerTable::new(vec!["ID", "NAME", "CWD", "ICON"]);
                for w in &workspaces {
                    table.add_row(vec![
                        w.id.to_string(),
                        w.name.clone(),
                        w.cwd.clone().unwrap_or_default(),
                        w.icon.clone().unwrap_or_default(),
                    ]);
                }
                table.print();
        }

        WorkspaceCommand::Create {
            name,
            cwd,
            icon,
        } => {
            let ws = client
                .create_workspace(
                    server_id,
                    &name,
                    cwd.as_deref(),
                    icon.as_deref(),
                )
                .await?;
            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({
                    "id": ws.id,
                    "server_id": ws.server_id,
                    "name": ws.name,
                    "cwd": ws.cwd,
                    "icon": ws.icon,
                    "position": ws.position,
                    "created_at": ws.created_at,
                    "updated_at": ws.updated_at,
                }))?);
                return Ok(());
            }
            println!(
                "{} Workspace '{}' created (id: {})",
                "✓".green().bold(),
                ws.name.cyan(),
                ws.id.to_string().dimmed()
            );
        }

        WorkspaceCommand::Get { workspace } => {
            let ws = client.get_workspace(workspace).await?;
            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({
                    "id": ws.id,
                    "server_id": ws.server_id,
                    "name": ws.name,
                    "cwd": ws.cwd,
                    "icon": ws.icon,
                    "position": ws.position,
                    "created_at": ws.created_at,
                    "updated_at": ws.updated_at,
                }))?);
                return Ok(());
            }
            println!("ID:        {}", ws.id);
            println!("Name:      {}", ws.name.cyan());
            println!("Server:    {}", ws.server_id);
            println!("CWD:       {}", ws.cwd.unwrap_or_default());
            println!("Icon:      {}", ws.icon.unwrap_or_default());
            println!("Position:  {}", ws.position);
            println!("Created:   {}", ws.created_at);
            println!("Updated:   {}", ws.updated_at);
        }

        WorkspaceCommand::Update {
            workspace,
            name,
            cwd,
            icon,
            focused_pane_id,
        } => {
            let ws = client
                .update_workspace(
                    workspace,
                    name.as_deref(),
                    cwd.as_deref(),
                    icon.as_deref(),
                    focused_pane_id,
                )
                .await?;
            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({
                    "id": ws.id,
                    "server_id": ws.server_id,
                    "name": ws.name,
                    "cwd": ws.cwd,
                    "icon": ws.icon,
                    "position": ws.position,
                    "focused_pane_id": ws.focused_pane_id,
                    "created_at": ws.created_at,
                    "updated_at": ws.updated_at,
                }))?);
                return Ok(());
            }
            println!(
                "{} Workspace '{}' updated",
                "✓".green().bold(),
                ws.name.cyan()
            );
        }

        WorkspaceCommand::Delete { workspace } => {
            client.delete_workspace(workspace).await?;
            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({"ok": true}))?);
                return Ok(());
            }
            println!(
                "{} Workspace deleted",
                "✓".green().bold()
            );
        }

        WorkspaceCommand::Tools { command } => {
            return tools::run(command, client, json).await;
        }

        WorkspaceCommand::Env { command } => {
            return env::run(command, client, json).await;
        }

        WorkspaceCommand::Tasks { command } => {
            return tasks::run(command, client, json).await;
        }
    }

    Ok(())
}
