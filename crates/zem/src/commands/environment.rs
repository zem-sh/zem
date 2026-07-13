use clap::Subcommand;
use colored::Colorize;

use crate::table::DockerTable;
use crate::resolver::{base_url, resolve_workspace_id};

#[derive(Subcommand, Clone)]
pub enum EnvironmentCommand {
    /// List environments for a workspace
    Ls {
        workspace: String,
    },

    /// Create a new environment
    Create {
        workspace: String,
        name: String,
    },

    /// Delete an environment
    Delete {
        id: i32,
    },

    /// Show current active environment for a workspace
    Current {
        workspace: String,
    },

    /// Change the active environment for a workspace
    Change {
        workspace: String,
        id: i32,
    },
}

pub async fn run(cmd: EnvironmentCommand, json: bool) -> anyhow::Result<()> {
    let url = base_url("local")?;
    let client = reqwest::Client::new();

    match cmd {
        EnvironmentCommand::Ls { workspace } => {
            let ws_id = resolve_workspace_id(&url, &workspace).await?;
            let resp = client.get(format!("{}/api/environments/by-workspace/{}", url, ws_id)).send().await?;
            let body: serde_json::Value = resp.json().await?;
            let items = body["data"]["items"].as_array().cloned().unwrap_or_default();

            if json { println!("{}", serde_json::to_string(&items)?); return Ok(()); }

            if items.is_empty() {
                println!("{}", "No environments configured.".dimmed());
                return Ok(());
            }

            let mut table = DockerTable::new(vec!["ID", "NAME", "CREATED"]);
            for e in &items {
                table.add_row(vec![
                    e["id"].to_string(),
                    e["name"].as_str().unwrap_or("").to_string(),
                    e["created_at"].as_str().unwrap_or("").to_string(),
                ]);
            }
            table.print();
        }

        EnvironmentCommand::Create { workspace, name } => {
            let ws_id = resolve_workspace_id(&url, &workspace).await?;
            let resp = client.post(format!("{}/api/environments/by-workspace/{}", url, ws_id))
                .json(&serde_json::json!({ "name": name }))
                .send().await?;
            let body: serde_json::Value = resp.json().await?;

            if json { println!("{}", serde_json::to_string(&body["data"])?); return Ok(()); }

            let env = &body["data"];
            println!("{} Environment '{}' created (id: {})", "✓".green().bold(),
                env["name"].as_str().unwrap_or("").cyan(), env["id"].to_string().dimmed());
        }

        EnvironmentCommand::Delete { id } => {
            client.delete(format!("{}/api/environments/{}", url, id)).send().await?;
            if json { println!("{}", serde_json::to_string(&serde_json::json!({"ok": true}))?); return Ok(()); }
            println!("{} Environment deleted", "✓".green().bold());
        }

        EnvironmentCommand::Current { workspace } => {
            let ws_id = resolve_workspace_id(&url, &workspace).await?;
            let resp = client.get(format!("{}/api/workspaces/{}", url, ws_id)).send().await?;
            let body: serde_json::Value = resp.json().await?;
            let ws = &body["data"];

            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({
                    "workspace_id": ws["id"],
                    "active_environment_id": ws["active_environment_id"],
                }))?);
                return Ok(());
            }

            match ws["active_environment_id"].as_i64() {
                Some(active_id) => {
                    let resp = client.get(format!("{}/api/environments/by-workspace/{}", url, ws_id)).send().await?;
                    let env_body: serde_json::Value = resp.json().await?;
                    let envs = env_body["data"]["items"].as_array().cloned().unwrap_or_default();
                    let name = envs.iter().find(|e| e["id"].as_i64() == Some(active_id))
                        .and_then(|e| e["name"].as_str()).unwrap_or("unknown");
                    println!("{} {} (id: {})", "Active environment:".dimmed(), name.cyan(), active_id.to_string().dimmed());
                }
                None => {
                    println!("{}", "No active environment set.".dimmed());
                }
            }
        }

        EnvironmentCommand::Change { workspace, id } => {
            let ws_id = resolve_workspace_id(&url, &workspace).await?;
            client.put(format!("{}/api/workspaces/{}", url, ws_id))
                .json(&serde_json::json!({ "active_environment_id": id }))
                .send().await?;

            if json { println!("{}", serde_json::to_string(&serde_json::json!({"ok": true}))?); return Ok(()); }

            let resp = client.get(format!("{}/api/environments/by-workspace/{}", url, ws_id)).send().await?;
            let env_body: serde_json::Value = resp.json().await?;
            let envs = env_body["data"]["items"].as_array().cloned().unwrap_or_default();
            let name = envs.iter().find(|e| e["id"].as_i64() == Some(id as i64))
                .and_then(|e| e["name"].as_str()).unwrap_or("unknown");
            println!("{} Active environment changed to '{}' (id: {})", "✓".green().bold(), name.cyan(), id.to_string().dimmed());
        }
    }

    Ok(())
}
