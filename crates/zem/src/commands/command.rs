use clap::Subcommand;
use colored::Colorize;

use crate::client::GrpcClient;
use crate::table::DockerTable;

#[derive(Subcommand, Clone)]
pub enum CommandCommand {
    /// List all available commands
    Ls,

    /// Run a command
    Run {
        /// Command name
        #[arg(value_name = "COMMAND")]
        command: String,

        /// Addon ID or short name (disambiguate if command exists in multiple addons)
        #[arg(long)]
        addon: Option<String>,

        /// Pane name (required for pane-specific commands)
        #[arg(long)]
        pane: Option<String>,

        /// Parameters as JSON string
        #[arg(long, short = 'P')]
        params: Option<String>,
    },
}

pub async fn run(cmd: CommandCommand, client: &mut GrpcClient, json: bool) -> anyhow::Result<()> {
    match cmd {
        CommandCommand::Ls => {
            let addons = client.list_addons().await?;

            if json {
                let items: Vec<serde_json::Value> = addons
                    .iter()
                    .flat_map(|a| {
                        a.commands.iter().map(|c| {
                            serde_json::json!({
                                "command": c.name,
                                "addon": a.name,
                                "pane": if c.pane.is_empty() { serde_json::Value::Null } else { serde_json::Value::String(c.pane.clone()) },
                                "description": c.description,
                                "global": c.pane.is_empty(),
                            })
                        })
                    })
                    .collect();
                println!("{}", serde_json::to_string(&items)?);
                return Ok(());
            }

            if addons.is_empty() {
                println!("{}", "No addons installed.".dimmed());
                return Ok(());
            }

            let mut table = DockerTable::new(vec!["COMMAND", "ADDON", "PANE", "DESCRIPTION"]);
            for a in &addons {
                for cmd in &a.commands {
                    let pane_display = if cmd.pane.is_empty() {
                        "(global)".to_string()
                    } else {
                        cmd.pane.clone()
                    };
                    table.add_row(vec![
                        cmd.name.clone(),
                        a.name.clone(),
                        pane_display,
                        cmd.description.clone(),
                    ]);
                }
            }
            table.print();
        }

        CommandCommand::Run {
            command,
            addon,
            pane,
            params,
        } => {
            let addons = client.list_addons().await?;

            // Find the addon to use
            let matched_addon = if let Some(ref addon_id) = addon {
                // Explicit addon specified
                addons.iter().find(|a| a.id == *addon_id || a.name == *addon_id)
                    .ok_or_else(|| anyhow::anyhow!("no addon with id '{}'", addon_id))?
            } else if let Some(ref pane_name) = pane {
                // Find addon that has this command (either global or for this pane)
                addons.iter().find(|a| {
                    a.commands.iter().any(|c| c.name == command && (c.pane.is_empty() || c.pane == *pane_name))
                }).ok_or_else(|| anyhow::anyhow!("no addon provides command '{}' for pane '{}'", command, pane_name))?
            } else {
                // No --addon or --pane specified - error
                return Err(anyhow::anyhow!(
                    "command '{}' requires --pane to specify which pane. Example: command run {} --pane general",
                    command, command
                ));
            };

            let raw = client
                .execute_addon_command(
                    &matched_addon.id,
                    &command,
                    params.as_deref().unwrap_or("{}"),
                    pane.as_deref(),
                    None,
                )
                .await?;

            let result: serde_json::Value = serde_json::from_str(&raw)
                .unwrap_or(serde_json::Value::String(raw.clone()));

            if json {
                println!("{}", serde_json::to_string(&result)?);
                return Ok(());
            }

            println!("{} Command '{}' executed on addon '{}' (pane: {})", "✓".green().bold(), command.cyan(), matched_addon.name.cyan(), pane.as_deref().unwrap_or("?"));
            println!("{}", serde_json::to_string_pretty(&result)?);
        }
    }

    Ok(())
}
