use clap::Subcommand;
use colored::Colorize;

use crate::table::DockerTable;
use crate::resolver::{base_url, resolve_workspace_id, resolve_environment};

#[derive(Subcommand, Clone)]
pub enum VariableCommand {
    /// List environment variables for workspace
    Ls {
        workspace: String,
        #[arg(long, short = 'e')]
        environment: Option<String>,
    },

    /// Get an environment variable
    Get {
        workspace: String,
        key: String,
        #[arg(long, short = 'e')]
        environment: Option<String>,
    },

    /// Set an environment variable
    Set {
        workspace: String,
        key: String,
        value: String,
        #[arg(long, short = 'e')]
        environment: Option<String>,
    },

    /// Remove an environment variable
    Remove {
        workspace: String,
        key: String,
        #[arg(long, short = 'e')]
        environment: Option<String>,
    },

    /// Show resolved environment for workspace
    Current {
        workspace: String,
        #[arg(long, short = 'e')]
        environment: Option<String>,
    },
}

pub async fn run(cmd: VariableCommand, json: bool) -> anyhow::Result<()> {
    let url = base_url("local")?;
    let client = reqwest::Client::new();

    match cmd {
        VariableCommand::Ls { workspace, environment } => {
            let ws_id = resolve_workspace_id(&url, &workspace).await?;
            let env_name = resolve_environment(&url, ws_id, environment.as_deref()).await?;

            let resp = client.get(format!("{}/api/variables/by-workspace/{}?environment={}", url, ws_id, env_name)).send().await?;
            let body: serde_json::Value = resp.json().await?;
            let items = body["data"]["items"].as_array().cloned().unwrap_or_default();

            if json { println!("{}", serde_json::to_string(&items)?); return Ok(()); }

            if items.is_empty() {
                println!("{}", "No environment variables configured.".dimmed());
                return Ok(());
            }

            let mut table = DockerTable::new(vec!["KEY", "VALUE", "ENVIRONMENT"]);
            for v in &items {
                table.add_row(vec![
                    v["key"].as_str().unwrap_or("").to_string(),
                    v["value"].as_str().unwrap_or("").to_string(),
                    v["environment"].as_str().unwrap_or("").to_string(),
                ]);
            }
            table.print();
        }

        VariableCommand::Get { workspace, key, environment } => {
            let ws_id = resolve_workspace_id(&url, &workspace).await?;
            let env_name = resolve_environment(&url, ws_id, environment.as_deref()).await?;
            let resp = client.get(format!("{}/api/variables/by-workspace/{}/key/{}?environment={}", url, ws_id, key, env_name)).send().await?;
            let body: serde_json::Value = resp.json().await?;

            if json { println!("{}", serde_json::to_string(&body["data"])?); return Ok(()); }

            let v = &body["data"];
            println!("{}={} ({})", v["key"].as_str().unwrap_or("").cyan(),
                v["value"].as_str().unwrap_or(""), v["environment"].as_str().unwrap_or("").dimmed());
        }

        VariableCommand::Set { workspace, key, value, environment } => {
            let ws_id = resolve_workspace_id(&url, &workspace).await?;
            let env_name = resolve_environment(&url, ws_id, environment.as_deref()).await?;
            let resp = client.put(format!("{}/api/variables/by-workspace/{}/key/{}", url, ws_id, key))
                .json(&serde_json::json!({ "value": value, "environment": env_name }))
                .send().await?;
            let body: serde_json::Value = resp.json().await?;

            if json { println!("{}", serde_json::to_string(&body["data"])?); return Ok(()); }

            let v = &body["data"];
            println!("{} Set {}={} ({})", "✓".green().bold(),
                v["key"].as_str().unwrap_or("").cyan(),
                v["value"].as_str().unwrap_or(""),
                v["environment"].as_str().unwrap_or("").dimmed());
        }

        VariableCommand::Remove { workspace, key, environment } => {
            let ws_id = resolve_workspace_id(&url, &workspace).await?;
            let env_name = resolve_environment(&url, ws_id, environment.as_deref()).await?;
            client.delete(format!("{}/api/variables/by-workspace/{}/key/{}?environment={}", url, ws_id, key, env_name)).send().await?;

            if json { println!("{}", serde_json::to_string(&serde_json::json!({"ok": true}))?); return Ok(()); }
            println!("{} Removed '{}' from '{}'", "✓".green().bold(), key.cyan(), env_name.dimmed());
        }

        VariableCommand::Current { workspace, environment } => {
            let ws_id = resolve_workspace_id(&url, &workspace).await?;
            let env_name = resolve_environment(&url, ws_id, environment.as_deref()).await?;
            let resp = client.get(format!("{}/api/variables/by-workspace/{}/resolve?environment={}", url, ws_id, env_name)).send().await?;
            let body: serde_json::Value = resp.json().await?;

            if json { println!("{}", serde_json::to_string(&body["data"])?); return Ok(()); }

            let data = &body["data"];
            if data.is_null() || data.as_object().map_or(false, |m| m.is_empty()) {
                println!("{}", "No environment variables resolved.".dimmed());
                return Ok(());
            }

            println!("Resolved environment ({}):", env_name.dimmed());
            if let Some(obj) = data.as_object() {
                let mut sorted: Vec<_> = obj.iter().collect();
                sorted.sort_by_key(|k| k.0);
                for (k, v) in &sorted {
                    println!("  {}={}", k.cyan(), v.as_str().unwrap_or(""));
                }
            }
        }
    }

    Ok(())
}
