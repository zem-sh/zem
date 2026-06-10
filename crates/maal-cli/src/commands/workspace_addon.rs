use clap::Subcommand;
use colored::Colorize;

use crate::client::GrpcClient;
use crate::table::DockerTable;

#[derive(Subcommand)]
pub enum WorkspaceAddonCommand {
    /// List installed workspace addons
    Ls,

    /// Show available commands for a workspace
    GetCommands {
        /// Workspace UUID
        #[arg(value_name = "WUUID")]
        workspace: String,
    },

    /// Execute a workspace addon command
    Run {
        /// Workspace UUID
        #[arg(value_name = "WUUID")]
        workspace: String,

        /// Command name to execute
        command: String,

        /// Parameters as JSON string
        #[arg(long, default_value = "{}")]
        params: String,
    },
}

pub async fn run(
    cmd: WorkspaceAddonCommand,
    client: &mut GrpcClient,
    json: bool,
) -> anyhow::Result<()> {
    match cmd {
        WorkspaceAddonCommand::Ls => {
            let addons = client.list_workspace_addons().await?;

            if json {
                let output: Vec<serde_json::Value> = addons
                    .iter()
                    .map(|a| {
                        serde_json::json!({
                            "name": a.name,
                            "version": a.version,
                            "description": a.description,
                            "author": a.author,
                            "loaded": a.loaded,
                            "error": a.error,
                        })
                    })
                    .collect();
                println!("{}", serde_json::to_string_pretty(&output)?);
            } else {
                if addons.is_empty() {
                    println!("No workspace addons installed.");
                    println!(
                        "Install addons to: {}/.maal/workspace-addons/",
                        dirs::home_dir()
                            .map(|h| h.to_string_lossy().to_string())
                            .unwrap_or_else(|| "~".to_string())
                    );
                    return Ok(());
                }

                let mut table = DockerTable::new(vec!["NAME", "VERSION", "LOADED"]);
                for a in &addons {
                    table.add_row(vec![
                        a.name.clone(),
                        a.version.clone(),
                        if a.loaded {
                            "yes".green().to_string()
                        } else {
                            "no".red().to_string()
                        },
                    ]);
                }
                table.print();
            }
        }

        WorkspaceAddonCommand::GetCommands { workspace } => {
            let commands = client.workspace_addon_commands(&workspace).await?;

            if json {
                let items: Vec<serde_json::Value> = commands
                    .iter()
                    .map(|c| {
                        let params: Vec<serde_json::Value> = c
                            .parameters
                            .iter()
                            .map(|p| {
                                serde_json::json!({
                                    "name": p.name,
                                    "type": p.r#type,
                                    "description": p.description,
                                    "optional": p.optional,
                                })
                            })
                            .collect();
                        serde_json::json!({
                            "name": c.name,
                            "description": c.description,
                            "addon_name": c.addon_name,
                            "parameters": params,
                        })
                    })
                    .collect();
                println!("{}", serde_json::to_string_pretty(&items)?);
                return Ok(());
            }

            if commands.is_empty() {
                println!("{}", "No workspace addon commands available.".dimmed());
                return Ok(());
            }

            println!("{}", "Available workspace addon commands:".bold());
            for cmd in &commands {
                println!(
                    "  {} ({}) - {}",
                    cmd.name.cyan(),
                    cmd.addon_name.yellow(),
                    cmd.description
                );
                if !cmd.parameters.is_empty() {
                    for p in &cmd.parameters {
                        let optional = if p.optional { " (optional)" } else { "" };
                        println!(
                            "    {} {}{} - {}",
                            p.name.dimmed(),
                            p.r#type.dimmed(),
                            optional,
                            p.description
                        );
                    }
                }
            }
        }

        WorkspaceAddonCommand::Run {
            workspace,
            command,
            params,
        } => {
            let (success, data, error) = client
                .run_workspace_addon_command(&workspace, &command, &params)
                .await?;

            if json {
                let output = serde_json::json!({
                    "success": success,
                    "data": serde_json::from_str::<serde_json::Value>(&data)
                        .unwrap_or(serde_json::Value::String(data.clone())),
                    "error": error,
                });
                println!("{}", serde_json::to_string_pretty(&output)?);
                return Ok(());
            }

            if success {
                println!(
                    "{} Command '{}' executed successfully",
                    "✓".green().bold(),
                    command.cyan()
                );
                if !data.is_empty() && data != "{}" {
                    let parsed: serde_json::Value = serde_json::from_str(&data)?;
                    println!("{}", serde_json::to_string_pretty(&parsed)?);
                }
            } else {
                eprintln!(
                    "{} Command '{}' failed: {}",
                    "✗".red().bold(),
                    command.cyan(),
                    error
                        .unwrap_or_else(|| "unknown error".to_string())
                        .red()
                );
                std::process::exit(1);
            }
        }
    }

    Ok(())
}
