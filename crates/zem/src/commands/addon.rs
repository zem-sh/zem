use std::io::Write;

use clap::Subcommand;
use colored::Colorize;

use crate::resolver::api_client;
use crate::table::DockerTable;

#[derive(Subcommand, Clone)]
pub enum AddonCommand {
    /// List installed addons
    Ls,
    /// Install an addon (e.g., "owner/repo", "owner/repo@0.2.1", or a GitHub URL)
    Install {
        /// Addon source: owner/repo, owner/repo@version, or https://github.com/owner/repo
        source: String,
    },
    /// Uninstall an addon
    Uninstall {
        /// Addon ID
        id: String,
        /// Skip confirmation
        #[arg(long)]
        force: bool,
    },
    /// Update an addon to latest version
    Update {
        /// Addon ID (or "all" for all addons)
        id: String,
    },
    /// Show addon details
    Info {
        /// Addon ID
        id: String,
    },
}

pub async fn run(cmd: AddonCommand, json: bool) -> anyhow::Result<()> {
    let (client, url) = api_client("local")?;

    match cmd {
        AddonCommand::Ls => {
            let resp = client.get(format!("{}/api/addon", url)).send().await?;
            let body: serde_json::Value = resp.json().await?;
            let items = body["data"].as_array().cloned().unwrap_or_default();

            if json {
                println!("{}", serde_json::to_string(&items)?);
                return Ok(());
            }

            if items.is_empty() {
                println!("{}", "No addons installed.".dimmed());
                return Ok(());
            }

            let mut table = DockerTable::new(vec!["ID", "NAME", "VERSION"]);
            for a in &items {
                table.add_row(vec![
                    a["id"].as_str().unwrap_or("").to_string(),
                    a["name"].as_str().unwrap_or("").to_string(),
                    a["version"].as_str().unwrap_or("").to_string(),
                ]);
            }
            table.print();
        }
        AddonCommand::Install { source } => {
            println!("{} {}", "Installing addon:".dimmed(), source);

            let resp = client
                .post(format!("{}/api/addon/install", url))
                .json(&serde_json::json!({ "source": source }))
                .send()
                .await?;

            let body: serde_json::Value = resp.json().await?;

            if let Some(error) = body.get("error") {
                println!(
                    "{} {}",
                    "Error:".red(),
                    error.as_str().unwrap_or("Unknown error")
                );
                return Ok(());
            }

            let data = &body["data"];
            println!(
                "{} {} v{}",
                "Installed:".green().bold(),
                data["name"].as_str().unwrap_or("unknown"),
                data["version"].as_str().unwrap_or("unknown")
            );
            println!("  {} {}", "ID:".dimmed(), data["id"].as_str().unwrap_or(""));
            println!(
                "  {} {}",
                "Author:".dimmed(),
                data["author"].as_str().unwrap_or("")
            );
        }
        AddonCommand::Uninstall { id, force } => {
            if !force {
                println!("{} {}", "Uninstalling addon:".dimmed(), id);
                print!("{} ", "Continue? [y/N]".bold());
                std::io::stdout().flush()?;

                let mut answer = String::new();
                std::io::stdin().read_line(&mut answer)?;
                match answer.trim().to_ascii_lowercase().as_str() {
                    "y" | "yes" => {}
                    _ => {
                        println!("{}", "Aborted.".dimmed());
                        return Ok(());
                    }
                }
            }

            let resp = client
                .delete(format!("{}/api/addon/{}", url, id))
                .send()
                .await?;

            let body: serde_json::Value = resp.json().await?;

            if let Some(error) = body.get("error") {
                println!(
                    "{} {}",
                    "Error:".red(),
                    error.as_str().unwrap_or("Unknown error")
                );
                return Ok(());
            }

            println!("{} {}", "Uninstalled:".green().bold(), id);
        }
        AddonCommand::Update { id } => {
            println!("{} {}", "Updating addon:".dimmed(), id);

            let resp = client
                .post(format!("{}/api/addon/{}/update", url, id))
                .send()
                .await?;

            let body: serde_json::Value = resp.json().await?;

            if let Some(error) = body.get("error") {
                println!(
                    "{} {}",
                    "Error:".red(),
                    error.as_str().unwrap_or("Unknown error")
                );
                return Ok(());
            }

            let data = &body["data"];
            println!(
                "{} {} v{}",
                "Updated:".green().bold(),
                data["name"].as_str().unwrap_or("unknown"),
                data["version"].as_str().unwrap_or("unknown")
            );
        }
        AddonCommand::Info { id } => {
            let resp = client
                .get(format!("{}/api/addon/{}", url, id))
                .send()
                .await?;
            let body: serde_json::Value = resp.json().await?;

            if let Some(error) = body.get("error") {
                println!(
                    "{} {}",
                    "Error:".red(),
                    error.as_str().unwrap_or("Unknown error")
                );
                return Ok(());
            }

            let data = &body["data"];
            println!("{}", "Addon Details:".bold());
            println!("  {} {}", "ID:".dimmed(), data["id"].as_str().unwrap_or(""));
            println!(
                "  {} {}",
                "Name:".dimmed(),
                data["name"].as_str().unwrap_or("")
            );
            println!(
                "  {} {}",
                "Version:".dimmed(),
                data["version"].as_str().unwrap_or("")
            );
            println!(
                "  {} {}",
                "Description:".dimmed(),
                data["description"].as_str().unwrap_or("")
            );
            println!(
                "  {} {}",
                "Author:".dimmed(),
                data["author"].as_str().unwrap_or("")
            );
            println!(
                "  {} {}",
                "License:".dimmed(),
                data["license"].as_str().unwrap_or("")
            );
            println!(
                "  {} {}",
                "Source:".dimmed(),
                data["source"].as_str().unwrap_or("")
            );
        }
    }

    Ok(())
}
