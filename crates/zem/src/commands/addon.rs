use clap::Subcommand;
use colored::Colorize;

use crate::table::DockerTable;
use crate::resolver::base_url;

#[derive(Subcommand, Clone)]
pub enum AddonCommand {
    /// List installed addons
    Ls,
}

pub async fn run(cmd: AddonCommand, json: bool) -> anyhow::Result<()> {
    let url = base_url("local")?;
    let client = reqwest::Client::new();

    match cmd {
        AddonCommand::Ls => {
            let resp = client.get(format!("{}/api/addons", url)).send().await?;
            let body: serde_json::Value = resp.json().await?;
            let items = body["data"].as_array().cloned().unwrap_or_default();

            if json { println!("{}", serde_json::to_string(&items)?); return Ok(()); }

            if items.is_empty() {
                println!("{}", "No addons installed.".dimmed());
                return Ok(());
            }

            let mut table = DockerTable::new(vec!["ID", "NAME", "VERSION", "COMMANDS"]);
            for a in &items {
                let cmds: Vec<String> = a["commands"].as_array()
                    .map(|arr| arr.iter().filter_map(|c| c["name"].as_str().map(String::from)).collect())
                    .unwrap_or_default();
                table.add_row(vec![
                    a["id"].as_str().unwrap_or("").to_string(),
                    a["name"].as_str().unwrap_or("").to_string(),
                    a["version"].as_str().unwrap_or("").to_string(),
                    cmds.join(", "),
                ]);
            }
            table.print();
        }
    }

    Ok(())
}
