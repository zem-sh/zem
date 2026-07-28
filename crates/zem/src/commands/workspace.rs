use clap::Subcommand;
use colored::Colorize;

use crate::table::DockerTable;
use crate::resolver::api_client;

#[derive(Subcommand, Clone)]
pub enum WorkspaceCommand {
    /// Create a new workspace
    Create {
        name: String,
        /// Base directory for the workspace (optional)
        #[arg(long)]
        base_directory: Option<String>,
    },
    /// List all workspaces
    Ls,
    /// Get workspace info
    Get { id: i32 },
    /// Delete a workspace
    Delete { id: i32 },
    /// Rename a workspace
    Rename { id: i32, name: String },
    /// Set workspace base directory
    SetBaseDirectory {
        id: i32,
        /// Base directory path (use --clear to remove)
        #[arg(long)]
        directory: Option<String>,
        /// Clear the base directory
        #[arg(long)]
        clear: bool,
    },
    /// Lock a workspace
    Lock { id: i32 },
    /// Unlock a workspace
    Unlock { id: i32 },
    /// User management
    User {
        #[command(subcommand)]
        command: WorkspaceUserCommand,
    },
}

#[derive(Subcommand, Clone)]
pub enum WorkspaceUserCommand {
    /// List users in a workspace
    Ls {
        /// Workspace ID
        id: i32,
    },
    /// Add user to workspace
    Add {
        /// Workspace ID
        id: i32,
        /// User ID
        user_id: String,
        /// User role (owner, editor, viewer)
        role: String,
    },
    /// Remove user from workspace
    Rm {
        /// Workspace ID
        id: i32,
        /// User ID
        user_id: String,
    },
}

pub async fn run(cmd: WorkspaceCommand, json: bool) -> anyhow::Result<()> {
    let (client, url) = api_client("local")?;

    match cmd {
        WorkspaceCommand::Ls => {
            let resp = client.get(format!("{}/api/workspace", url)).send().await?;
            let body: serde_json::Value = resp.json().await?;
            let items = body["data"]["items"].as_array().cloned().unwrap_or_default();

            if json {
                println!("{}", serde_json::to_string(&items)?);
                return Ok(());
            }

            if items.is_empty() {
                println!("{}", "No workspaces.".dimmed());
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

        WorkspaceCommand::Create { name, base_directory } => {
            let resp = client.post(format!("{}/api/workspace", url))
                .json(&serde_json::json!({ "name": name, "base_directory": base_directory }))
                .send().await?;
            let body: serde_json::Value = resp.json().await?;

            if json {
                println!("{}", serde_json::to_string(&body["data"])?);
                return Ok(());
            }

            let s = &body["data"];
            println!("{} Created workspace '{}' (id: {})", "✓".green().bold(),
                s["name"].as_str().unwrap_or("").cyan(), s["id"].to_string().dimmed());
        }

        WorkspaceCommand::Get { id } => {
            let resp = client.get(format!("{}/api/workspace/{}", url, id)).send().await?;
            let body: serde_json::Value = resp.json().await?;

            if json {
                println!("{}", serde_json::to_string(&body["data"])?);
                return Ok(());
            }

            let s = &body["data"];
            println!("Workspace: {}", s["name"].as_str().unwrap_or("").cyan());
            println!("  ID: {}", s["id"]);
            println!("  Owner: {}", s["owner_user_id"].as_str().unwrap_or(""));
            println!("  Locked: {}", s["locked"]);
        }

        WorkspaceCommand::Delete { id } => {
            client.delete(format!("{}/api/workspace/{}", url, id)).send().await?;
            if json { println!("{}", serde_json::to_string(&serde_json::json!({"ok": true}))?); return Ok(()); }
            println!("{} Workspace deleted", "✓".green().bold());
        }

        WorkspaceCommand::Rename { id, name } => {
            client.put(format!("{}/api/workspace/{}/rename", url, id))
                .json(&serde_json::json!({ "name": name }))
                .send().await?;
            if json { println!("{}", serde_json::to_string(&serde_json::json!({"ok": true}))?); return Ok(()); }
            println!("{} Workspace renamed to '{}'", "✓".green().bold(), name.cyan());
        }

        WorkspaceCommand::SetBaseDirectory { id, directory, clear } => {
            let base_directory = if clear { None } else { directory.clone() };
            client.put(format!("{}/api/workspace/{}/base-directory", url, id))
                .json(&serde_json::json!({ "base_directory": base_directory }))
                .send().await?;
            if json { println!("{}", serde_json::to_string(&serde_json::json!({"ok": true}))?); return Ok(()); }
            if clear {
                println!("{} Workspace base directory cleared", "✓".green().bold());
            } else {
                println!("{} Workspace base directory set to '{}'", "✓".green().bold(),
                    directory.as_deref().unwrap_or("").cyan());
            }
        }

        WorkspaceCommand::Lock { id } => {
            client.post(format!("{}/api/workspace/{}/lock", url, id)).send().await?;
            if json { println!("{}", serde_json::to_string(&serde_json::json!({"ok": true}))?); return Ok(()); }
            println!("{} Workspace locked", "✓".green().bold());
        }

        WorkspaceCommand::Unlock { id } => {
            client.post(format!("{}/api/workspace/{}/unlock", url, id)).send().await?;
            if json { println!("{}", serde_json::to_string(&serde_json::json!({"ok": true}))?); return Ok(()); }
            println!("{} Workspace unlocked", "✓".green().bold());
        }

        WorkspaceCommand::User { command } => {
            match command {
                WorkspaceUserCommand::Ls { id } => {
                    let resp = client.get(format!("{}/api/workspace/{}/users", url, id)).send().await?;
                    let body: serde_json::Value = resp.json().await?;
                    let items = body["data"]["items"].as_array().cloned().unwrap_or_default();

                    if json { println!("{}", serde_json::to_string(&items)?); return Ok(()); }

                    if items.is_empty() {
                        println!("{}", "No users in this workspace.".dimmed());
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

                WorkspaceUserCommand::Add { id, user_id, role } => {
                    client.post(format!("{}/api/workspace/{}/users", url, id))
                        .json(&serde_json::json!({ "user_id": user_id, "role": role }))
                        .send().await?;
                    if json { println!("{}", serde_json::to_string(&serde_json::json!({"ok": true}))?); return Ok(()); }
                    println!("{} Added user '{}' to workspace", "✓".green().bold(), user_id.cyan());
                }

                WorkspaceUserCommand::Rm { id, user_id } => {
                    client.delete(format!("{}/api/workspace/{}/users/{}", url, id, user_id)).send().await?;
                    if json { println!("{}", serde_json::to_string(&serde_json::json!({"ok": true}))?); return Ok(()); }
                    println!("{} Removed user '{}' from workspace", "✓".green().bold(), user_id.cyan());
                }
            }
        }
    }

    Ok(())
}
