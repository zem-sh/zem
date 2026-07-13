use clap::Subcommand;
use colored::Colorize;

use crate::resolver::base_url;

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
    let url = base_url("local")?;
    let client = reqwest::Client::new();

    match cmd {
        CommandCommand::Ls => {
            let resp = client.get(format!("{}/api/addons", url)).send().await?;
            let body: serde_json::Value = resp.json().await?;
            let addons = body["data"].as_array().cloned().unwrap_or_default();

            if json {
                let all_cmds: Vec<&serde_json::Value> = addons.iter()
                    .flat_map(|a| a["commands"].as_array().map(|v| v.iter()).unwrap_or_default())
                    .collect();
                println!("{}", serde_json::to_string(&all_cmds)?);
                return Ok(());
            }

            let mut has_commands = false;
            for addon in &addons {
                let addon_id = addon["id"].as_str().unwrap_or("");
                let cmds = addon["commands"].as_array().cloned().unwrap_or_default();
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
                .post(format!("{}/api/addons/{}/commands/{}", url, addon_id, command))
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
