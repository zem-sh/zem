use clap::Subcommand;
use colored::Colorize;

use crate::table::DockerTable;
use crate::resolver::base_url;

#[derive(Subcommand, Clone)]
pub enum SessionCommand {
    /// Create a new session
    Create { name: String },
    /// List all sessions
    Ls,
    /// Get session info
    Get { id: i32 },
    /// Delete a session
    Delete { id: i32 },
    /// Rename a session
    Rename { id: i32, name: String },
    /// Lock a session
    Lock { id: i32 },
    /// Unlock a session
    Unlock { id: i32 },
    /// User management
    User {
        #[command(subcommand)]
        command: SessionUserCommand,
    },
}

#[derive(Subcommand, Clone)]
pub enum SessionUserCommand {
    /// List users in a session
    Ls {
        /// Session ID
        id: i32,
    },
    /// Add user to session
    Add {
        /// Session ID
        id: i32,
        /// User ID
        user_id: String,
        /// User role (owner, editor, viewer)
        role: String,
    },
    /// Remove user from session
    Rm {
        /// Session ID
        id: i32,
        /// User ID
        user_id: String,
    },
}

pub async fn run(cmd: SessionCommand, json: bool) -> anyhow::Result<()> {
    let url = base_url("local")?;
    let client = reqwest::Client::new();

    match cmd {
        SessionCommand::Ls => {
            let resp = client.get(format!("{}/api/sessions", url)).send().await?;
            let body: serde_json::Value = resp.json().await?;
            let items = body["data"]["items"].as_array().cloned().unwrap_or_default();

            if json {
                println!("{}", serde_json::to_string(&items)?);
                return Ok(());
            }

            if items.is_empty() {
                println!("{}", "No sessions.".dimmed());
                return Ok(());
            }

            let mut table = DockerTable::new(vec!["ID", "NAME", "OWNER"]);
            for s in &items {
                table.add_row(vec![
                    s["id"].to_string(),
                    s["name"].as_str().unwrap_or("").to_string(),
                    s["owner_user_id"].as_str().unwrap_or("").to_string(),
                ]);
            }
            table.print();
        }

        SessionCommand::Create { name } => {
            let resp = client.post(format!("{}/api/sessions", url))
                .json(&serde_json::json!({ "name": name }))
                .send().await?;
            let body: serde_json::Value = resp.json().await?;

            if json {
                println!("{}", serde_json::to_string(&body["data"])?);
                return Ok(());
            }

            let s = &body["data"];
            println!("{} Created session '{}' (id: {})", "✓".green().bold(),
                s["name"].as_str().unwrap_or("").cyan(), s["id"].to_string().dimmed());
        }

        SessionCommand::Get { id } => {
            let resp = client.get(format!("{}/api/sessions/{}", url, id)).send().await?;
            let body: serde_json::Value = resp.json().await?;

            if json {
                println!("{}", serde_json::to_string(&body["data"])?);
                return Ok(());
            }

            let s = &body["data"];
            println!("Session: {}", s["name"].as_str().unwrap_or("").cyan());
            println!("  ID: {}", s["id"]);
            println!("  Owner: {}", s["owner_user_id"].as_str().unwrap_or(""));
            println!("  Locked: {}", s["locked"]);
        }

        SessionCommand::Delete { id } => {
            client.delete(format!("{}/api/sessions/{}", url, id)).send().await?;
            if json { println!("{}", serde_json::to_string(&serde_json::json!({"ok": true}))?); return Ok(()); }
            println!("{} Session deleted", "✓".green().bold());
        }

        SessionCommand::Rename { id, name } => {
            client.put(format!("{}/api/sessions/{}/rename", url, id))
                .json(&serde_json::json!({ "name": name }))
                .send().await?;
            if json { println!("{}", serde_json::to_string(&serde_json::json!({"ok": true}))?); return Ok(()); }
            println!("{} Session renamed to '{}'", "✓".green().bold(), name.cyan());
        }

        SessionCommand::Lock { id } => {
            client.post(format!("{}/api/sessions/{}/lock", url, id)).send().await?;
            if json { println!("{}", serde_json::to_string(&serde_json::json!({"ok": true}))?); return Ok(()); }
            println!("{} Session locked", "✓".green().bold());
        }

        SessionCommand::Unlock { id } => {
            client.post(format!("{}/api/sessions/{}/unlock", url, id)).send().await?;
            if json { println!("{}", serde_json::to_string(&serde_json::json!({"ok": true}))?); return Ok(()); }
            println!("{} Session unlocked", "✓".green().bold());
        }

        SessionCommand::User { command } => {
            match command {
                SessionUserCommand::Ls { id } => {
                    let resp = client.get(format!("{}/api/sessions/{}/users", url, id)).send().await?;
                    let body: serde_json::Value = resp.json().await?;
                    let items = body["data"]["items"].as_array().cloned().unwrap_or_default();

                    if json { println!("{}", serde_json::to_string(&items)?); return Ok(()); }

                    if items.is_empty() {
                        println!("{}", "No users in this session.".dimmed());
                        return Ok(());
                    }

                    let mut table = DockerTable::new(vec!["USER_ID", "ROLE"]);
                    for u in &items {
                        table.add_row(vec![
                            u["user_id"].as_str().unwrap_or("").to_string(),
                            u["role"].as_str().unwrap_or("").to_string(),
                        ]);
                    }
                    table.print();
                }

                SessionUserCommand::Add { id, user_id, role } => {
                    client.post(format!("{}/api/sessions/{}/users", url, id))
                        .json(&serde_json::json!({ "user_id": user_id, "role": role }))
                        .send().await?;
                    if json { println!("{}", serde_json::to_string(&serde_json::json!({"ok": true}))?); return Ok(()); }
                    println!("{} Added user '{}' to session", "✓".green().bold(), user_id.cyan());
                }

                SessionUserCommand::Rm { id, user_id } => {
                    client.delete(format!("{}/api/sessions/{}/users/{}", url, id, user_id)).send().await?;
                    if json { println!("{}", serde_json::to_string(&serde_json::json!({"ok": true}))?); return Ok(()); }
                    println!("{} Removed user '{}' from session", "✓".green().bold(), user_id.cyan());
                }
            }
        }
    }

    Ok(())
}
