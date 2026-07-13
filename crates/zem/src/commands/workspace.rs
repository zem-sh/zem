use clap::Subcommand;
use colored::Colorize;

use crate::table::DockerTable;
use crate::resolver::base_url;

#[derive(Subcommand, Clone)]
pub enum WorkspaceCommand {
    /// List workspaces
    Ls {
        #[arg(short, long)]
        session: i32,
        #[arg(short, long, default_value = "local")]
        connection: String,
    },
    /// Create a workspace
    Create {
        name: String,
        #[arg(short, long)]
        session: i32,
        #[arg(long)]
        cwd: Option<String>,
        #[arg(short, long, default_value = "local")]
        connection: String,
    },
    /// Get workspace details
    Get {
        id: i32,
    },
    /// Update a workspace
    Update {
        id: i32,
        #[arg(short, long)]
        name: Option<String>,
        #[arg(short, long)]
        cwd: Option<String>,
    },
    /// Delete a workspace
    Rm {
        id: i32,
    },
}

pub async fn run(cmd: WorkspaceCommand, json: bool) -> anyhow::Result<()> {
    match cmd {
        WorkspaceCommand::Ls { session, connection } => {
            let url = base_url(&connection)?;
            let client = reqwest::Client::new();
            let resp = client.get(format!("{}/api/workspaces?session_id={}", url, session)).send().await?;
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

            let mut table = DockerTable::new(vec!["ID", "NAME", "CWD"]);
            for ws in &items {
                table.add_row(vec![
                    ws["id"].to_string(),
                    ws["name"].as_str().unwrap_or("").to_string(),
                    ws["cwd"].as_str().unwrap_or("").to_string(),
                ]);
            }
            table.print();
        }

        WorkspaceCommand::Create { name, session, cwd, connection } => {
            let url = base_url(&connection)?;
            let client = reqwest::Client::new();
            let resp = client
                .post(format!("{}/api/workspaces", url))
                .json(&serde_json::json!({ "name": name, "session_id": session, "cwd": cwd }))
                .send()
                .await?;
            let body: serde_json::Value = resp.json().await?;

            if json {
                println!("{}", serde_json::to_string(&body["data"])?);
                return Ok(());
            }

            let ws = &body["data"];
            println!(
                "{} Created workspace '{}' (id: {})",
                "✓".green().bold(),
                ws["name"].as_str().unwrap_or("").cyan(),
                ws["id"].to_string().dimmed(),
            );
        }

        WorkspaceCommand::Get { id } => {
            let url = base_url("local")?;
            let client = reqwest::Client::new();
            let resp = client.get(format!("{}/api/workspaces/{}", url, id)).send().await?;
            let body: serde_json::Value = resp.json().await?;

            if json {
                println!("{}", serde_json::to_string(&body["data"])?);
                return Ok(());
            }

            let ws = &body["data"];
            println!("Workspace: {}", ws["name"].as_str().unwrap_or("").cyan());
            println!("  ID: {}", ws["id"]);
            println!("  CWD: {}", ws["cwd"].as_str().unwrap_or("-"));
            println!("  Pinned: {}", ws["pinned"]);
        }

        WorkspaceCommand::Update { id, name, cwd } => {
            let url = base_url("local")?;
            let client = reqwest::Client::new();
            let resp = client
                .put(format!("{}/api/workspaces/{}", url, id))
                .json(&serde_json::json!({ "name": name, "cwd": cwd }))
                .send()
                .await?;
            let body: serde_json::Value = resp.json().await?;

            if json {
                println!("{}", serde_json::to_string(&body["data"])?);
                return Ok(());
            }

            println!("{} Workspace updated", "✓".green().bold());
        }

        WorkspaceCommand::Rm { id } => {
            let url = base_url("local")?;
            let client = reqwest::Client::new();
            client.delete(format!("{}/api/workspaces/{}", url, id)).send().await?;

            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({"ok": true}))?);
                return Ok(());
            }

            println!("{} Workspace deleted", "✓".green().bold());
        }
    }

    Ok(())
}
