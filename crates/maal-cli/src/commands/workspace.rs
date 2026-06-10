use clap::Subcommand;
use colored::Colorize;

use crate::client::GrpcClient;
use crate::table::DockerTable;
use super::{tools, env, tasks};

#[derive(Subcommand)]
pub enum WorkspaceCommand {
    /// List workspaces on a server
    Ls {
        /// Server name or UUID
        #[arg(long, default_value = "local")]
        server: String,
    },

    /// Create a new workspace
    Create {
        /// Server name or UUID
        #[arg(long, default_value = "local")]
        server: String,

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
        /// Server name or UUID
        #[arg(long, default_value = "local")]
        server: String,

        /// Workspace UUID
        #[arg(value_name = "WUUID")]
        workspace: String,
    },

    /// Update a workspace
    Update {
        /// Server name or UUID
        #[arg(long, default_value = "local")]
        server: String,

        /// Workspace UUID
        #[arg(value_name = "WUUID")]
        workspace: String,

        /// New name
        #[arg(long)]
        name: Option<String>,

        /// New working directory
        #[arg(long)]
        cwd: Option<String>,

        /// New icon
        #[arg(long)]
        icon: Option<String>,
    },

    /// Delete a workspace
    Delete {
        /// Server name or UUID
        #[arg(long, default_value = "local")]
        server: String,

        /// Workspace UUID
        #[arg(value_name = "WUUID")]
        workspace: String,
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

async fn resolve_server_uuid(client: &mut GrpcClient, name_or_uuid: &str) -> anyhow::Result<String> {
    if name_or_uuid == "local" {
        let servers = client.list_servers().await?;
        return servers
            .iter()
            .find(|s| s.is_local)
            .map(|s| s.uuid.clone())
            .ok_or_else(|| anyhow::anyhow!("no local server found"));
    }

    let servers = client.list_servers().await?;
    servers
        .iter()
        .find(|s| s.name == name_or_uuid || s.uuid == name_or_uuid)
        .map(|s| s.uuid.clone())
        .ok_or_else(|| anyhow::anyhow!("server '{}' not found", name_or_uuid))
}

pub async fn run(cmd: WorkspaceCommand, client: &mut GrpcClient, json: bool) -> anyhow::Result<()> {
    match cmd {
        WorkspaceCommand::Ls { server } => {
            let server_uuid = resolve_server_uuid(client, &server).await?;
            let workspaces = client.list_workspaces(&server_uuid).await?;

            if json {
                let items: Vec<serde_json::Value> = workspaces
                    .iter()
                    .map(|w| serde_json::json!({
                        "id": w.uuid,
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
                        w.uuid.clone(),
                        w.name.clone(),
                        w.cwd.clone().unwrap_or_default(),
                        w.icon.clone().unwrap_or_default(),
                    ]);
                }
                table.print();
        }

        WorkspaceCommand::Create {
            server,
            name,
            cwd,
            icon,
        } => {
            let server_uuid = resolve_server_uuid(client, &server).await?;
            let ws = client
                .create_workspace(
                    &server_uuid,
                    &name,
                    cwd.as_deref(),
                    icon.as_deref(),
                )
                .await?;
            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({
                    "uuid": ws.uuid,
                    "server_uuid": ws.server_uuid,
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
                "{} Workspace '{}' created (uuid: {})",
                "✓".green().bold(),
                ws.name.cyan(),
                ws.uuid.dimmed()
            );
        }

        WorkspaceCommand::Get { server: _, workspace } => {
            let ws = client.get_workspace(&workspace).await?;
            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({
                    "uuid": ws.uuid,
                    "server_uuid": ws.server_uuid,
                    "name": ws.name,
                    "cwd": ws.cwd,
                    "icon": ws.icon,
                    "position": ws.position,
                    "created_at": ws.created_at,
                    "updated_at": ws.updated_at,
                }))?);
                return Ok(());
            }
            println!("UUID:      {}", ws.uuid);
            println!("Name:      {}", ws.name.cyan());
            println!("Server:    {}", ws.server_uuid);
            println!("CWD:       {}", ws.cwd.unwrap_or_default());
            println!("Icon:      {}", ws.icon.unwrap_or_default());
            println!("Position:  {}", ws.position);
            println!("Created:   {}", ws.created_at);
            println!("Updated:   {}", ws.updated_at);
        }

        WorkspaceCommand::Update {
            server: _,
            workspace,
            name,
            cwd,
            icon,
        } => {
            let ws = client
                .update_workspace(
                    &workspace,
                    name.as_deref(),
                    cwd.as_deref(),
                    icon.as_deref(),
                )
                .await?;
            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({
                    "uuid": ws.uuid,
                    "server_uuid": ws.server_uuid,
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
                "{} Workspace '{}' updated",
                "✓".green().bold(),
                ws.name.cyan()
            );
        }

        WorkspaceCommand::Delete { server: _, workspace } => {
            client.delete_workspace(&workspace).await?;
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
