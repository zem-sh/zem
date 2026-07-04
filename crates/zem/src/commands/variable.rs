use clap::Subcommand;
use colored::Colorize;

use crate::client::GrpcClient;
use crate::resolver::{resolve_workspace_id, resolve_environment};
use crate::table::DockerTable;

#[derive(Subcommand, Clone)]
pub enum VariableCommand {
    /// List environment variables for workspace
    Ls {
        /// Workspace ID or name
        workspace: String,

        /// Environment name (uses active environment if not set)
        #[arg(long, short = 'e')]
        environment: Option<String>,
    },

    /// Get an environment variable
    Get {
        /// Workspace ID or name
        workspace: String,

        /// Variable key
        key: String,

        /// Environment name (uses active environment if not set)
        #[arg(long, short = 'e')]
        environment: Option<String>,
    },

    /// Set an environment variable
    Set {
        /// Workspace ID or name
        workspace: String,

        /// Variable key
        key: String,

        /// Variable value
        value: String,

        /// Environment name (uses active environment if not set)
        #[arg(long, short = 'e')]
        environment: Option<String>,
    },

    /// Remove an environment variable
    Remove {
        /// Workspace ID or name
        workspace: String,

        /// Variable key
        key: String,

        /// Environment name (uses active environment if not set)
        #[arg(long, short = 'e')]
        environment: Option<String>,
    },

    /// Show resolved environment for workspace
    Current {
        /// Workspace ID or name
        workspace: String,

        /// Environment name (uses active environment if not set)
        #[arg(long, short = 'e')]
        environment: Option<String>,
    },
}

pub async fn run(cmd: VariableCommand, client: &mut GrpcClient, json: bool) -> anyhow::Result<()> {
    match cmd {
        VariableCommand::Ls { workspace, environment } => {
            let ws_id = resolve_workspace_id(client, &workspace).await?;

            // If no environment specified, try active env; if none set, list all
            let env_name = match environment {
                Some(ref name) => Some(name.clone()),
                None => {
                    let ws = client.get_workspace(ws_id).await?;
                    match ws.active_environment_id {
                        Some(id) => {
                            let envs = client.list_environments(ws_id).await?;
                            envs.iter().find(|e| e.id == id).map(|e| e.name.clone())
                        }
                        None => None,
                    }
                }
            };

            let Some(env_name) = env_name else {
                // No environment specified and no active env — list all
                let envs = client.list_environments(ws_id).await?;
                if envs.is_empty() {
                    if json {
                        println!("[]");
                    } else {
                        println!("{}", "No environments configured.".dimmed());
                    }
                    return Ok(());
                }

                let mut all_vars = Vec::new();
                for env in &envs {
                    let vars = client.list_variable(ws_id, &env.name).await?;
                    for v in vars {
                        all_vars.push(v);
                    }
                }

                if json {
                    let items: Vec<serde_json::Value> = all_vars
                        .iter()
                        .map(|v| serde_json::json!({
                            "key": v.key,
                            "value": v.value,
                            "environment": v.environment,
                            "created_at": v.created_at,
                            "updated_at": v.updated_at,
                        }))
                        .collect();
                    println!("{}", serde_json::to_string(&items)?);
                    return Ok(());
                }

                if all_vars.is_empty() {
                    println!("{}", "No environment variables configured.".dimmed());
                    return Ok(());
                }

                let mut table = DockerTable::new(vec!["KEY", "VALUE", "ENVIRONMENT"]);
                for v in &all_vars {
                    table.add_row(vec![
                        v.key.clone(),
                        v.value.clone(),
                        v.environment.clone(),
                    ]);
                }
                table.print();
                return Ok(());
            };

            let vars = client.list_variable(ws_id, &env_name).await?;

            if json {
                let items: Vec<serde_json::Value> = vars
                    .iter()
                    .map(|v| serde_json::json!({
                        "key": v.key,
                        "value": v.value,
                        "environment": v.environment,
                        "created_at": v.created_at,
                        "updated_at": v.updated_at,
                    }))
                    .collect();
                println!("{}", serde_json::to_string(&items)?);
                return Ok(());
            }

            if vars.is_empty() {
                println!("{}", "No environment variables configured.".dimmed());
                return Ok(());
            }

            let mut table = DockerTable::new(vec!["KEY", "VALUE", "ENVIRONMENT"]);
            for v in &vars {
                table.add_row(vec![
                    v.key.clone(),
                    v.value.clone(),
                    v.environment.clone(),
                ]);
            }
            table.print();
        }

        VariableCommand::Get { workspace, key, environment } => {
            let ws_id = resolve_workspace_id(client, &workspace).await?;
            let env_name = resolve_environment(client, ws_id, environment.as_deref()).await?;
            let var = client.get_variable(ws_id, &env_name, &key).await?;

            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({
                    "key": var.key,
                    "value": var.value,
                    "environment": var.environment,
                    "created_at": var.created_at,
                    "updated_at": var.updated_at,
                }))?);
                return Ok(());
            }

            println!("{}={} ({})", var.key.cyan(), var.value, var.environment.dimmed());
        }

        VariableCommand::Set { workspace, key, value, environment } => {
            let ws_id = resolve_workspace_id(client, &workspace).await?;
            let env_name = resolve_environment(client, ws_id, environment.as_deref()).await?;
            let var = client.set_variable(ws_id, &env_name, &key, &value).await?;

            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({
                    "key": var.key,
                    "value": var.value,
                    "environment": var.environment,
                    "created_at": var.created_at,
                    "updated_at": var.updated_at,
                }))?);
                return Ok(());
            }

            println!(
                "{} Set {}={} ({})",
                "✓".green().bold(),
                var.key.cyan(),
                var.value,
                var.environment.dimmed()
            );
        }

        VariableCommand::Remove { workspace, key, environment } => {
            let ws_id = resolve_workspace_id(client, &workspace).await?;
            let env_name = resolve_environment(client, ws_id, environment.as_deref()).await?;
            client.remove_variable(ws_id, &env_name, &key).await?;

            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({"ok": true}))?);
                return Ok(());
            }

            println!("{} Removed environment variable '{}' from '{}'", "✓".green().bold(), key.cyan(), env_name.dimmed());
        }

        VariableCommand::Current { workspace, environment } => {
            let ws_id = resolve_workspace_id(client, &workspace).await?;
            let env_name = resolve_environment(client, ws_id, environment.as_deref()).await?;
            let vars = client.resolve_variable(ws_id, &env_name).await?;

            if json {
                println!("{}", serde_json::to_string(&vars)?);
                return Ok(());
            }

            if vars.is_empty() {
                println!("{}", "No environment variables resolved.".dimmed());
                return Ok(());
            }

            let mut sorted_vars: Vec<_> = vars.iter().collect();
            sorted_vars.sort_by_key(|k| k.0);

            println!("Resolved environment ({}):", env_name.dimmed());
            for (k, v) in &sorted_vars {
                println!("  {}={}", k.cyan(), v);
            }
        }
    }

    Ok(())
}
