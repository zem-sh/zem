use clap::Subcommand;
use colored::Colorize;

use crate::client::GrpcClient;
use crate::resolver::resolve_workspace_id;
use crate::table::DockerTable;

#[derive(Subcommand, Clone)]
pub enum EnvironmentCommand {
    /// List environments for a workspace
    Ls {
        /// Workspace ID or name
        workspace: String,
    },

    /// Create a new environment
    Create {
        /// Workspace ID or name
        workspace: String,

        /// Environment name
        name: String,
    },

    /// Delete an environment
    Delete {
        /// Environment ID
        id: i32,
    },

    /// Show current active environment for a workspace
    Current {
        /// Workspace ID or name
        workspace: String,
    },

    /// Change the active environment for a workspace
    Change {
        /// Workspace ID or name
        workspace: String,

        /// Environment ID to activate
        id: i32,
    },
}

pub async fn run(cmd: EnvironmentCommand, client: &mut GrpcClient, json: bool) -> anyhow::Result<()> {
    match cmd {
        EnvironmentCommand::Ls { workspace } => {
            let ws_id = resolve_workspace_id(client, &workspace).await?;
            let envs = client.list_environments(ws_id).await?;

            if json {
                let items: Vec<serde_json::Value> = envs
                    .iter()
                    .map(|e| serde_json::json!({
                        "id": e.id,
                        "workspace_id": e.workspace_id,
                        "name": e.name,
                        "created_at": e.created_at,
                        "updated_at": e.updated_at,
                    }))
                    .collect();
                println!("{}", serde_json::to_string(&items)?);
                return Ok(());
            }

            if envs.is_empty() {
                println!("{}", "No environments configured.".dimmed());
                return Ok(());
            }

            let mut table = DockerTable::new(vec!["ID", "NAME", "CREATED"]);
            for e in &envs {
                table.add_row(vec![
                    e.id.to_string(),
                    e.name.clone(),
                    e.created_at.clone(),
                ]);
            }
            table.print();
        }

        EnvironmentCommand::Create { workspace, name } => {
            let ws_id = resolve_workspace_id(client, &workspace).await?;
            let env = client.create_environment(ws_id, &name).await?;

            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({
                    "id": env.id,
                    "workspace_id": env.workspace_id,
                    "name": env.name,
                    "created_at": env.created_at,
                    "updated_at": env.updated_at,
                }))?);
                return Ok(());
            }

            println!(
                "{} Environment '{}' created (id: {})",
                "✓".green().bold(),
                env.name.cyan(),
                env.id.to_string().dimmed()
            );
        }

        EnvironmentCommand::Delete { id } => {
            client.delete_environment(id).await?;

            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({"ok": true}))?);
                return Ok(());
            }

            println!("{} Environment deleted", "✓".green().bold());
        }

        EnvironmentCommand::Current { workspace } => {
            let ws_id = resolve_workspace_id(client, &workspace).await?;
            let ws = client.get_workspace(ws_id).await?;
            let active_id = ws.active_environment_id;

            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({
                    "workspace_id": ws.id,
                    "active_environment_id": active_id,
                }))?);
                return Ok(());
            }

            match active_id {
                Some(id) => {
                    let envs = client.list_environments(ws_id).await?;
                    let name = envs.iter().find(|e| e.id == id).map(|e| e.name.as_str()).unwrap_or("unknown");
                    println!("{} {} (id: {})", "Active environment:".dimmed(), name.cyan(), id.to_string().dimmed());
                }
                None => {
                    println!("{}", "No active environment set.".dimmed());
                }
            }
        }

        EnvironmentCommand::Change { workspace, id } => {
            let ws_id = resolve_workspace_id(client, &workspace).await?;
            let ws = client
                .update_workspace(ws_id, None, None, None, None, Some(id))
                .await?;

            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({
                    "workspace_id": ws.id,
                    "active_environment_id": ws.active_environment_id,
                }))?);
                return Ok(());
            }

            let envs = client.list_environments(ws_id).await?;
            let name = envs.iter().find(|e| e.id == id).map(|e| e.name.as_str()).unwrap_or("unknown");
            println!(
                "{} Active environment changed to '{}' (id: {})",
                "✓".green().bold(),
                name.cyan(),
                id.to_string().dimmed()
            );
        }
    }

    Ok(())
}
