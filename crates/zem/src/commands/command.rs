use clap::Subcommand;
use colored::Colorize;

use crate::resolver::api_client;

#[derive(Subcommand, Clone)]
pub enum CommandCommand {
    /// List all available commands
    Ls,

    /// Run a command
    Run {
        /// Command name
        #[arg(value_name = "COMMAND")]
        command: String,

        /// Addon ID or short name
        #[arg(long)]
        addon: Option<String>,

        /// Pane name
        #[arg(long)]
        pane: Option<String>,

        /// JSON params
        #[arg(long)]
        params: Option<String>,
    },
}

pub async fn run(cmd: CommandCommand, json: bool) -> anyhow::Result<()> {
    let (client, url) = api_client("local")?;

    match cmd {
        CommandCommand::Ls => {
            let resp = client.get(format!("{}/api/addon", url)).send().await?;
            let body: serde_json::Value = resp.json().await?;
            let addons = body["data"].as_array().cloned().unwrap_or_default();

            // Fetch manifest for each addon to get commands
            let mut all_entries: Vec<(String, serde_json::Value)> = Vec::new();
            for addon in &addons {
                let addon_id = addon["id"].as_str().unwrap_or("");
                if addon_id.is_empty() { continue; }
                if let Ok(manifest_resp) = client.get(format!("{}/api/addon/{}/manifest", url, addon_id)).send().await {
                    if let Ok(manifest_body) = manifest_resp.json::<serde_json::Value>().await {
                        if let Some(manifest) = manifest_body["data"].as_object() {
                            all_entries.push((addon_id.to_string(), serde_json::json!(manifest)));
                        }
                    }
                }
            }

            if json {
                let all_cmds: Vec<&serde_json::Value> = all_entries.iter()
                    .flat_map(|(_, m)| m["commands"].as_array().map(|v| v.iter()).unwrap_or_default())
                    .collect();
                println!("{}", serde_json::to_string(&all_cmds)?);
                return Ok(());
            }

            let mut has_commands = false;
            for (addon_id, manifest) in &all_entries {
                let cmds = manifest["commands"].as_array().cloned().unwrap_or_default();
                if cmds.is_empty() { continue; }
                has_commands = true;
                println!("{}:", addon_id.cyan());
                for cmd in &cmds {
                    let name = cmd["name"].as_str().unwrap_or("");
                    let desc = cmd["description"].as_str().unwrap_or("");
                    println!("  {} - {}", name.green(), desc.dimmed());
                }
            }

            if !has_commands {
                println!("{}", "No commands available.".dimmed());
            }
        }

        CommandCommand::Run { command, addon, pane, params } => {
            let addon_id = addon.unwrap_or_default();
            let resp = client
                .post(format!("{}/api/addon/{}/commands/{}", url, addon_id, command))
                .json(&serde_json::json!({ "params": params, "pane": pane }))
                .send()
                .await?;
            let body: serde_json::Value = resp.json().await?;

            if json {
                println!("{}", serde_json::to_string(&body)?);
                return Ok(());
            }

            let data = &body["data"];
            if let Some(err) = data["error"].as_str() {
                if !err.is_empty() {
                    eprintln!("{} {}", "Error:".red().bold(), err);
                    return Ok(());
                }
            }

            if let Some(result) = data["result"].as_str() {
                if !result.is_empty() {
                    println!("{}", result);
                }
            }
        }
    }

    Ok(())
}
