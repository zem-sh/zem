use clap::Subcommand;
use colored::Colorize;

use crate::client::GrpcClient;
use crate::table::DockerTable;

#[derive(Subcommand)]
pub enum ToolsCommand {
    /// List dev tools for workspace
    Ls {
        /// Workspace UUID
        workspace: String,
    },

    /// Add a dev tool
    Add {
        /// Workspace UUID
        workspace: String,

        /// Tool name (e.g., node, python, rust)
        name: String,

        /// Version (optional, defaults to "latest")
        #[arg(long)]
        version: Option<String>,
    },

    /// Remove a dev tool
    Remove {
        /// Workspace UUID
        workspace: String,

        /// Tool name
        name: String,
    },

    /// Install a dev tool
    Install {
        /// Workspace UUID
        workspace: String,

        /// Tool name
        name: String,
    },

    /// Uninstall a dev tool
    Uninstall {
        /// Workspace UUID
        workspace: String,

        /// Tool name
        name: String,
    },

    /// List available versions for a tool
    Versions {
        /// Workspace UUID
        workspace: String,

        /// Tool name
        name: String,
    },
}

pub async fn run(cmd: ToolsCommand, client: &mut GrpcClient, json: bool) -> anyhow::Result<()> {
    match cmd {
        ToolsCommand::Ls { workspace } => {
            let tools = client.list_dev_tools(&workspace).await?;

            if json {
                let items: Vec<serde_json::Value> = tools
                    .iter()
                    .map(|t| serde_json::json!({
                        "name": t.name,
                        "version": t.version,
                        "installed": t.installed,
                        "source": t.source,
                    }))
                    .collect();
                println!("{}", serde_json::to_string(&items)?);
                return Ok(());
            }

            if tools.is_empty() {
                println!("{}", "No dev tools configured.".dimmed());
                return Ok(());
            }

            let mut table = DockerTable::new(vec!["NAME", "VERSION", "INSTALLED", "SOURCE"]);
                for t in &tools {
                    table.add_row(vec![
                        t.name.clone(),
                        t.version.clone(),
                        if t.installed { "yes".green().to_string() } else { "no".red().to_string() },
                        t.source.clone(),
                    ]);
                }
                table.print();
        }

        ToolsCommand::Add { workspace, name, version } => {
            let tool = client.add_dev_tool(&workspace, &name, version.as_deref()).await?;

            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({
                    "name": tool.name,
                    "version": tool.version,
                    "installed": tool.installed,
                }))?);
                return Ok(());
            }

            println!(
                "{} Added tool '{}' version {}",
                "✓".green().bold(),
                tool.name.cyan(),
                tool.version.dimmed()
            );
        }

        ToolsCommand::Remove { workspace, name } => {
            client.remove_dev_tool(&workspace, &name).await?;

            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({"ok": true}))?);
                return Ok(());
            }

            println!("{} Removed tool '{}'", "✓".green().bold(), name.cyan());
        }

        ToolsCommand::Install { workspace, name } => {
            client.install_dev_tool(&workspace, &name).await?;

            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({"ok": true}))?);
                return Ok(());
            }

            println!("{} Installed tool '{}'", "✓".green().bold(), name.cyan());
        }

        ToolsCommand::Uninstall { workspace, name } => {
            client.uninstall_dev_tool(&workspace, &name).await?;

            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({"ok": true}))?);
                return Ok(());
            }

            println!("{} Uninstalled tool '{}'", "✓".green().bold(), name.cyan());
        }

        ToolsCommand::Versions { workspace, name } => {
            let versions = client.list_dev_tool_versions(&workspace, &name).await?;

            if json {
                println!("{}", serde_json::to_string(&versions)?);
                return Ok(());
            }

            if versions.is_empty() {
                println!("{}", "No versions available.".dimmed());
                return Ok(());
            }

            println!("Available versions for {}:", name.cyan());
            for v in &versions {
                println!("  {}", v);
            }
        }
    }

    Ok(())
}
