use clap::Subcommand;
use colored::Colorize;

use crate::client::GrpcClient;
use crate::resolver::resolve_workspace_id;
use crate::table::DockerTable;
use super::{environment, tasks, tab, pane, variable};

#[derive(Subcommand, Clone)]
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
        /// Workspace ID or name
        #[arg(value_name = "WORKSPACE")]
        workspace: String,
    },

    /// Update a workspace
    Update {
        /// Workspace ID or name
        #[arg(value_name = "WORKSPACE")]
        workspace: String,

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

        /// Set active environment ID
        #[arg(long, short = 'e')]
        active_environment: Option<i32>,
    },

    /// Delete a workspace
    Delete {
        /// Workspace ID or name
        #[arg(value_name = "WORKSPACE")]
        workspace: String,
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

    /// Environment management (create, list, delete environments)
    Environment {
        #[command(subcommand)]
        command: environment::EnvironmentCommand,
    },

    /// Environment variables management
    Variable {
        #[command(subcommand)]
        command: variable::VariableCommand,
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
                        "active_environment_id": w.active_environment_id,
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

            let mut table = DockerTable::new(vec!["ID", "NAME", "CWD", "ACTIVE ENV"]);
                for w in &workspaces {
                    let active_env = match w.active_environment_id {
                        Some(id) => {
                            let envs = client.list_environments(w.id).await.unwrap_or_default();
                            envs.iter().find(|e| e.id == id).map(|e| e.name.clone()).unwrap_or_default()
                        }
                        None => String::new(),
                    };
                    table.add_row(vec![
                        w.id.to_string(),
                        w.name.clone(),
                        w.cwd.clone().unwrap_or_default(),
                        active_env,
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
                    "active_environment_id": ws.active_environment_id,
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
            let ws_id = resolve_workspace_id(client, &workspace).await?;
            let ws = client.get_workspace(ws_id).await?;
            let active_env_name = match ws.active_environment_id {
                Some(id) => {
                    let envs = client.list_environments(ws_id).await?;
                    envs.iter().find(|e| e.id == id).map(|e| e.name.clone())
                }
                None => None,
            };
            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({
                    "id": ws.id,
                    "name": ws.name,
                    "cwd": ws.cwd,
                    "icon": ws.icon,
                    "pinned": ws.pinned,
                    "position": ws.position,
                    "active_environment_id": ws.active_environment_id,
                    "active_environment": active_env_name,
                    "created_at": ws.created_at,
                    "updated_at": ws.updated_at,
                }))?);
                return Ok(());
            }
            println!("ID:         {}", ws.id);
            println!("Name:       {}", ws.name.cyan());
            println!("CWD:        {}", ws.cwd.unwrap_or_default());
            println!("Icon:       {}", ws.icon.unwrap_or_default());
            println!("Pinned:     {}", ws.pinned);
            println!("Position:   {}", ws.position);
            println!("Active Env: {}", active_env_name.unwrap_or_else(|| "none".to_string()));
            println!("Created:    {}", ws.created_at);
            println!("Updated:    {}", ws.updated_at);
        }

        WorkspaceCommand::Update {
            workspace,
            name,
            cwd,
            icon,
            pinned,
            active_environment,
        } => {
            let ws_id = resolve_workspace_id(client, &workspace).await?;
            let ws = client
                .update_workspace(
                    ws_id,
                    name.as_deref(),
                    cwd.as_deref(),
                    icon.as_deref(),
                    pinned,
                    active_environment,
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
                    "active_environment_id": ws.active_environment_id,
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
            let ws_id = resolve_workspace_id(client, &workspace).await?;
            let ws = client.get_workspace(ws_id).await?;
            client.delete_workspace(ws_id).await?;
            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({"ok": true}))?);
                return Ok(());
            }
            println!(
                "{} Workspace '{}' deleted",
                "✓".green().bold(),
                ws.name.cyan()
            );
        }

        WorkspaceCommand::Tab { command } => {
            return tab::run(command, client, json).await;
        }

        WorkspaceCommand::Pane { command } => {
            return pane::run(command, client, json).await;
        }

        WorkspaceCommand::Environment { command } => {
            return environment::run(command, client, json).await;
        }

        WorkspaceCommand::Variable { command } => {
            return variable::run(command, client, json).await;
        }

        WorkspaceCommand::Tasks { command } => {
            return tasks::run(command, client, json).await;
        }
    }

    Ok(())
}
