use clap::Subcommand;
use colored::Colorize;

use crate::client::GrpcClient;
use crate::table::DockerTable;
use super::{env, tasks, tab, pane};

#[derive(Subcommand)]
pub enum WorkspaceCommand {
    /// List workspaces on a server
    Ls {
        /// Connection name to use
        #[arg(long, short = 'c', default_value = "local")]
        connection: String,
    },

    /// Create a new workspace
    Create {
        /// Connection name to use
        #[arg(long, short = 'c', default_value = "local")]
        connection: String,

        /// Workspace name
        #[arg(long, short = 'n')]
        name: String,

        /// Working directory
        #[arg(long, short = 'd')]
        cwd: Option<String>,

        /// Icon (emoji or icon name)
        #[arg(long, short = 'i')]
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
        #[arg(long, short = 'n')]
        name: Option<String>,

        /// New working directory
        #[arg(long, short = 'd')]
        cwd: Option<String>,

        /// New icon
        #[arg(long, short = 'i')]
        icon: Option<String>,

        /// Pin or unpin the workspace
        #[arg(long)]
        pinned: Option<bool>,
    },

    /// Delete a workspace
    Delete {
        /// Workspace ID
        #[arg(value_name = "WSID")]
        workspace: i32,
    },

    /// Tab management
    Tab {
        #[command(subcommand)]
        command: tab::TabCommand,
    },

    /// Pane management
    Pane {
        #[command(subcommand)]
        command: pane::PaneCommand,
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

pub async fn run(cmd: WorkspaceCommand, client: &mut GrpcClient, json: bool) -> anyhow::Result<()> {
    match cmd {
        WorkspaceCommand::Ls { connection: _ } => {
            let workspaces = client.list_workspaces().await?;

            if json {
                let items: Vec<serde_json::Value> = workspaces
                    .iter()
                    .map(|w| serde_json::json!({
                        "id": w.id,
                        "name": w.name,
                        "cwd": w.cwd,
                        "icon": w.icon,
                        "pinned": w.pinned,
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
            connection: _,
            name,
            cwd,
            icon,
        } => {
            let ws = client
                .create_workspace(
                    &name,
                    cwd.as_deref(),
                    icon.as_deref(),
                )
                .await?;
            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({
                    "id": ws.id,
                    "name": ws.name,
                    "cwd": ws.cwd,
                    "icon": ws.icon,
                    "pinned": ws.pinned,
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
                    "name": ws.name,
                    "cwd": ws.cwd,
                    "icon": ws.icon,
                    "pinned": ws.pinned,
                    "position": ws.position,
                    "created_at": ws.created_at,
                    "updated_at": ws.updated_at,
                }))?);
                return Ok(());
            }
            println!("ID:        {}", ws.id);
            println!("Name:      {}", ws.name.cyan());
            println!("CWD:       {}", ws.cwd.unwrap_or_default());
            println!("Icon:      {}", ws.icon.unwrap_or_default());
            println!("Pinned:    {}", ws.pinned);
            println!("Position:  {}", ws.position);
            println!("Created:   {}", ws.created_at);
            println!("Updated:   {}", ws.updated_at);
        }

        WorkspaceCommand::Update {
            workspace,
            name,
            cwd,
            icon,
            pinned,
        } => {
            let ws = client
                .update_workspace(
                    workspace,
                    name.as_deref(),
                    cwd.as_deref(),
                    icon.as_deref(),
                    pinned,
                )
                .await?;
            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({
                    "id": ws.id,
                    "name": ws.name,
                    "cwd": ws.cwd,
                    "icon": ws.icon,
                    "pinned": ws.pinned,
                    "position": ws.position,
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

        WorkspaceCommand::Tab { command } => {
            return tab::run(command, client, json).await;
        }

        WorkspaceCommand::Pane { command } => {
            return pane::run(command, client, json).await;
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
