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
    /// Reload addons from disk without restarting the server
    Reload {
        /// Restart every addon, even the ones whose files did not change
        #[arg(long)]
        force: bool,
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
        AddonCommand::Reload { force } => {
            println!("{}", "Reloading addons from disk...".dimmed());

            let reload_url = format!("{}/api/addon/reload?force={force}", url);
            // `zem server restart` stops the old process before starting the new
            // one, leaving a short window where the port refuses connections.
            // Retry briefly so a reload racing a restart waits for the server
            // instead of failing outright.
            let mut attempt = 0;
            let resp = loop {
                match client.post(&reload_url).send().await {
                    Ok(resp) => break resp,
                    Err(err) if err.is_connect() && attempt < 50 => {
                        attempt += 1;
                        tokio::time::sleep(std::time::Duration::from_millis(100)).await;
                    }
                    Err(err) => {
                        anyhow::bail!(
                            "could not reach the zem server at {url} ({err}); is it running? (`zem server start`)"
                        );
                    }
                }
            };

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

            if json {
                println!("{}", serde_json::to_string(data)?);
                return Ok(());
            }

            let ids = |value: &serde_json::Value| -> Vec<String> {
                value
                    .as_array()
                    .map(|items| {
                        items
                            .iter()
                            .filter_map(|item| item.as_str().map(str::to_string))
                            .collect()
                    })
                    .unwrap_or_default()
            };
            let reloaded = ids(&data["reloaded"]);
            let added = ids(&data["added"]);
            let unchanged = ids(&data["unchanged"]);
            let removed = ids(&data["removed"]);
            let failed = data["failed"].as_array().cloned().unwrap_or_default();

            for id in &reloaded {
                println!("  {} {}", "reloaded:".green(), id);
            }
            for id in &added {
                println!("  {} {}", "added:".green(), id);
            }
            for id in &unchanged {
                println!("  {} {}", "unchanged:".dimmed(), id);
            }
            for id in &removed {
                println!("  {} {}", "removed:".yellow(), id);
            }
            for failure in &failed {
                println!(
                    "  {} {} — {}",
                    "failed:".red(),
                    failure["path"].as_str().unwrap_or(""),
                    failure["error"].as_str().unwrap_or("")
                );
            }

            if reloaded.is_empty()
                && added.is_empty()
                && unchanged.is_empty()
                && removed.is_empty()
                && failed.is_empty()
            {
                println!("{}", "No addons found.".dimmed());
            }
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
