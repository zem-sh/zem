use anyhow::{Context, Result};
use colored::Colorize;

use crate::table::DockerTable;

use super::{get_data_dir, read_server_info, ServerUserCommand};

pub(crate) async fn handle_user_command(cmd: &ServerUserCommand, json: bool) -> Result<()> {
    let data_dir = get_data_dir(None);
    let server_info = read_server_info(&data_dir)
        .context("Server is not running. Start it first with: zem server start")?;
    let host = server_info
        .get("host")
        .and_then(|h| h.as_str())
        .unwrap_or("127.0.0.1");
    let port = server_info
        .get("port")
        .and_then(|p| p.as_u64())
        .map(|p| p as u16)
        .unwrap_or(50051);
    let base_url = format!("http://{}:{}", host, port);

    match cmd {
        ServerUserCommand::Add { username } => {
            let client = reqwest::Client::new();
            let resp = client
                .post(format!("{}/api/admin/users", base_url))
                .json(&serde_json::json!({ "username": username }))
                .send()
                .await
                .context("failed to connect to server")?;
            let body: serde_json::Value = resp.json().await.context("failed to parse response")?;
            if json {
                println!("{}", serde_json::to_string(&body)?);
                return Ok(());
            }
            let user = &body["data"];
            println!(
                "{} Created user: {} ({})",
                "✓".green().bold(),
                user["username"].as_str().unwrap_or("").cyan(),
                user["uuid"].as_str().unwrap_or("").dimmed()
            );
        }
        ServerUserCommand::Rm { user: identifier } => {
            let client = reqwest::Client::new();
            let resp = client
                .delete(format!("{}/api/admin/users/{}", base_url, identifier))
                .send()
                .await
                .context("failed to connect to server")?;
            let body: serde_json::Value = resp.json().await.context("failed to parse response")?;
            if json {
                println!("{}", serde_json::to_string(&body)?);
                return Ok(());
            }
            let user = &body["data"];
            println!(
                "{} Removed user: {} ({})",
                "✓".green().bold(),
                user["username"].as_str().unwrap_or("").cyan(),
                user["uuid"].as_str().unwrap_or("").dimmed()
            );
        }
        ServerUserCommand::Ls => {
            let client = reqwest::Client::new();
            let resp = client
                .get(format!("{}/api/admin/users", base_url))
                .send()
                .await
                .context("failed to connect to server")?;
            let body: serde_json::Value = resp.json().await.context("failed to parse response")?;
            let users = body["data"]["items"]
                .as_array()
                .cloned()
                .unwrap_or_default();
            if json {
                println!("{}", serde_json::to_string(&users)?);
                return Ok(());
            }
            if users.is_empty() {
                println!("{}", "No users configured.".dimmed());
            } else {
                let mut table = DockerTable::new(vec!["Username", "UUID"]);
                for user in &users {
                    table.add_row(vec![
                        user["username"].as_str().unwrap_or("").to_string(),
                        user["uuid"].as_str().unwrap_or("").to_string(),
                    ]);
                }
                table.print();
            }
        }
    }

    Ok(())
}
