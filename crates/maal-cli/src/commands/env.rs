use clap::Subcommand;
use colored::Colorize;

use crate::client::GrpcClient;
use crate::table::DockerTable;

#[derive(Subcommand)]
pub enum EnvCommand {
    /// List environment variables for workspace
    Ls {
        /// Workspace ID
        workspace: i32,

        /// Filter by environment name
        #[arg(long, short = 'e')]
        environment: Option<String>,
    },

    /// Get an environment variable
    Get {
        /// Workspace ID
        workspace: i32,

        /// Variable key
        key: String,

        /// Filter by environment name
        #[arg(long, short = 'e')]
        environment: Option<String>,
    },

    /// Set an environment variable
    Set {
        /// Workspace ID
        workspace: i32,

        /// Variable key
        key: String,

        /// Variable value
        value: String,

        /// Environment name (default: development)
        #[arg(long, short = 'e', default_value = "development")]
        environment: String,
    },

    /// Remove an environment variable
    Remove {
        /// Workspace ID
        workspace: i32,

        /// Variable key
        key: String,

        /// Filter by environment name
        #[arg(long, short = 'e')]
        environment: Option<String>,
    },

    /// Show resolved environment for workspace
    Current {
        /// Workspace ID
        workspace: i32,

        /// Filter by environment name
        #[arg(long, short = 'e')]
        environment: Option<String>,
    },
}

pub async fn run(cmd: EnvCommand, client: &mut GrpcClient, json: bool) -> anyhow::Result<()> {
    match cmd {
        EnvCommand::Ls { workspace, environment } => {
            // If no environment filter, list all environments and their vars
            let Some(env_name) = environment else {
                let envs = client.list_environments(workspace).await?;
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
                    let vars = client.list_env(workspace, &env.name).await?;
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

            // Filtered by environment
            let vars = client.list_env(workspace, &env_name).await?;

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

        EnvCommand::Get { workspace, key, environment } => {
            let Some(env_name) = environment else {
                // No environment filter - search all
                let envs = client.list_environments(workspace).await?;
                for env in &envs {
                    if let Ok(var) = client.get_env(workspace, &env.name, &key).await {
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
                        return Ok(());
                    }
                }
                anyhow::bail!("Environment variable '{}' not found", key);
            };

            let var = client.get_env(workspace, &env_name, &key).await?;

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

        EnvCommand::Set { workspace, key, value, environment } => {
            let var = client.set_env(workspace, &environment, &key, &value).await?;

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

        EnvCommand::Remove { workspace, key, environment } => {
            let Some(env_name) = environment else {
                // No environment filter - remove from all
                let envs = client.list_environments(workspace).await?;
                let mut removed = false;
                for env in &envs {
                    if client.remove_env(workspace, &env.name, &key).await.is_ok() {
                        removed = true;
                    }
                }
                if !removed {
                    anyhow::bail!("Environment variable '{}' not found", key);
                }
                if json {
                    println!("{}", serde_json::to_string(&serde_json::json!({"ok": true}))?);
                    return Ok(());
                }
                println!("{} Removed environment variable '{}'", "✓".green().bold(), key.cyan());
                return Ok(());
            };

            client.remove_env(workspace, &env_name, &key).await?;

            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({"ok": true}))?);
                return Ok(());
            }

            println!("{} Removed environment variable '{}' from '{}'", "✓".green().bold(), key.cyan(), env_name.dimmed());
        }

        EnvCommand::Current { workspace, environment } => {
            let Some(env_name) = environment else {
                // No filter - show all
                let envs = client.list_environments(workspace).await?;
                if envs.is_empty() {
                    if json {
                        println!("[]");
                    } else {
                        println!("{}", "No environments configured.".dimmed());
                    }
                    return Ok(());
                }

                let mut all_vars = std::collections::HashMap::new();
                for env in &envs {
                    let vars = client.resolve_env(workspace, &env.name).await?;
                    for (k, v) in vars {
                        all_vars.insert(format!("{} ({})", k, env.name), v);
                    }
                }

                if json {
                    println!("{}", serde_json::to_string(&all_vars)?);
                    return Ok(());
                }

                if all_vars.is_empty() {
                    println!("{}", "No environment variables resolved.".dimmed());
                    return Ok(());
                }

                let mut sorted_vars: Vec<_> = all_vars.iter().collect();
                sorted_vars.sort_by_key(|k| k.0);

                println!("Resolved environment:");
                for (k, v) in &sorted_vars {
                    println!("  {}={}", k.cyan(), v);
                }
                return Ok(());
            };

            let vars = client.resolve_env(workspace, &env_name).await?;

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
