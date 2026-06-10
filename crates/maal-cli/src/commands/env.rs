use clap::Subcommand;
use colored::Colorize;

use crate::client::GrpcClient;
use crate::table::DockerTable;

#[derive(Subcommand)]
pub enum EnvCommand {
    /// List environment variables for workspace
    Ls {
        /// Workspace UUID
        workspace: String,
    },

    /// Get an environment variable
    Get {
        /// Workspace UUID
        workspace: String,

        /// Variable key
        key: String,
    },

    /// Set an environment variable
    Set {
        /// Workspace UUID
        workspace: String,

        /// Variable key
        key: String,

        /// Variable value
        value: String,
    },

    /// Remove an environment variable
    Remove {
        /// Workspace UUID
        workspace: String,

        /// Variable key
        key: String,
    },

    /// Show resolved environment for workspace
    Current {
        /// Workspace UUID
        workspace: String,

        /// Optional working directory
        #[arg(long)]
        cwd: Option<String>,
    },
}

pub async fn run(cmd: EnvCommand, client: &mut GrpcClient, json: bool) -> anyhow::Result<()> {
    match cmd {
        EnvCommand::Ls { workspace } => {
            let vars = client.list_env_vars(&workspace).await?;

            if json {
                let items: Vec<serde_json::Value> = vars
                    .iter()
                    .map(|v| serde_json::json!({
                        "key": v.key,
                        "value": v.value,
                    }))
                    .collect();
                println!("{}", serde_json::to_string(&items)?);
                return Ok(());
            }

            if vars.is_empty() {
                println!("{}", "No environment variables configured.".dimmed());
                return Ok(());
            }

            let mut table = DockerTable::new(vec!["KEY", "VALUE"]);
                for v in &vars {
                    table.add_row(vec![
                        v.key.clone(),
                        v.value.clone(),
                    ]);
                }
                table.print();
        }

        EnvCommand::Get { workspace, key } => {
            let var = client.get_env_var(&workspace, &key).await?;

            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({
                    "key": var.key,
                    "value": var.value,
                }))?);
                return Ok(());
            }

            println!("{}={}", var.key.cyan(), var.value);
        }

        EnvCommand::Set { workspace, key, value } => {
            let var = client.set_env_var(&workspace, &key, &value).await?;

            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({
                    "key": var.key,
                    "value": var.value,
                }))?);
                return Ok(());
            }

            println!(
                "{} Set {}={}",
                "✓".green().bold(),
                var.key.cyan(),
                var.value
            );
        }

        EnvCommand::Remove { workspace, key } => {
            client.remove_env_var(&workspace, &key).await?;

            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({"ok": true}))?);
                return Ok(());
            }

            println!("{} Removed environment variable '{}'", "✓".green().bold(), key.cyan());
        }

        EnvCommand::Current { workspace, cwd } => {
            let vars = client.resolve_env(&workspace, cwd.as_deref()).await?;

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

            println!("Resolved environment:");
            for (k, v) in &sorted_vars {
                println!("  {}={}", k.cyan(), v);
            }
        }
    }

    Ok(())
}
