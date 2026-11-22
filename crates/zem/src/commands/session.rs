use clap::Subcommand;
use colored::Colorize;

use crate::commands::{environment, pane, tab, task, variable};
use crate::resolver::api_client;
use crate::table::DockerTable;

#[derive(Subcommand, Clone)]
pub enum SessionCommand {
    /// List sessions
    Ls {
        #[arg(short, long)]
        workspace: i32,
        #[arg(short, long, default_value = "local")]
        connection: String,
    },
    /// Create a session
    Create {
        name: String,
        #[arg(short, long)]
        workspace: i32,
        #[arg(long)]
        cwd: Option<String>,
        #[arg(long)]
        base_directory: Option<String>,
        #[arg(short, long, default_value = "local")]
        connection: String,
    },
    /// Get session details
    Get { id: i32 },
    /// Update a session
    Update {
        id: i32,
        #[arg(short, long)]
        name: Option<String>,
        #[arg(short, long)]
        cwd: Option<String>,
        #[arg(long)]
        base_directory: Option<String>,
    },
    /// Delete a session
    Rm { id: i32 },

    // ─── Nested subcommands ─────────────────────────────────────────────
    /// Tab management
    Tab {
        #[command(subcommand)]
        command: tab::TabCommand,
    },

    /// Pane management
    Pane {
        #[command(subcommand)]
        command: pane::PaneCommand,
    },

    /// Task management
    Task {
        #[command(subcommand)]
        command: task::TaskCommand,
    },

    /// Environment management
    Environment {
        #[command(subcommand)]
        command: environment::EnvironmentCommand,
    },

    /// Variable management
    Variable {
        #[command(subcommand)]
        command: variable::VariableCommand,
    },
}

pub async fn run(cmd: SessionCommand, json: bool) -> anyhow::Result<()> {
    match cmd {
        SessionCommand::Ls {
            workspace,
            connection,
        } => {
            let (client, url) = api_client(&connection)?;
            let resp = client
                .get(format!("{}/api/session?workspace_id={}", url, workspace))
                .send()
                .await?;
            let body: serde_json::Value = resp.json().await?;
            let items = body["data"]["items"]
                .as_array()
                .cloned()
                .unwrap_or_default();

            if json {
                println!("{}", serde_json::to_string(&items)?);
                return Ok(());
            }

            if items.is_empty() {
                println!("{}", "No sessions.".dimmed());
                return Ok(());
            }

            let mut table = DockerTable::new(vec!["ID", "NAME", "RESOLVED_CWD", "BASE_DIR"]);
            for session in &items {
                table.add_row(vec![
                    session["id"].to_string(),
                    session["name"].as_str().unwrap_or("").to_string(),
                    session["resolved_cwd"].as_str().unwrap_or("").to_string(),
                    session["base_directory"].as_str().unwrap_or("").to_string(),
                ]);
            }
            table.print();
            Ok(())
        }

        SessionCommand::Create {
            name,
            workspace,
            cwd,
            base_directory,
            connection,
        } => {
            let (client, url) = api_client(&connection)?;
            let resp = client
                .post(format!("{}/api/session", url))
                .json(&serde_json::json!({ "name": name, "workspace_id": workspace, "cwd": cwd, "base_directory": base_directory }))
                .send()
                .await?;
            let body: serde_json::Value = resp.json().await?;

            if json {
                println!("{}", serde_json::to_string(&body["data"])?);
                return Ok(());
            }

            let session = &body["data"];
            println!(
                "{} Created session '{}' (id: {})",
                "✓".green().bold(),
                session["name"].as_str().unwrap_or("").cyan(),
                session["id"].to_string().dimmed(),
            );
            Ok(())
        }

        SessionCommand::Get { id } => {
            let (client, url) = api_client("local")?;
            let resp = client
                .get(format!("{}/api/session/{}", url, id))
                .send()
                .await?;
            let body: serde_json::Value = resp.json().await?;

            if json {
                println!("{}", serde_json::to_string(&body["data"])?);
                return Ok(());
            }

            let session = &body["data"];
            println!("Session: {}", session["name"].as_str().unwrap_or("").cyan());
            println!("  ID: {}", session["id"]);
            println!("  Resolved CWD: {}", session["resolved_cwd"].as_str().unwrap_or("-"));
            println!(
                "  Base Directory: {}",
                session["base_directory"].as_str().unwrap_or("-")
            );
            println!("  Pinned: {}", session["pinned"]);
            Ok(())
        }

        SessionCommand::Update {
            id,
            name,
            cwd,
            base_directory,
        } => {
            let (client, url) = api_client("local")?;
            let resp = client
                .put(format!("{}/api/session/{}", url, id))
                .json(&serde_json::json!({ "name": name, "cwd": cwd, "base_directory": base_directory }))
                .send()
                .await?;
            let body: serde_json::Value = resp.json().await?;

            if json {
                println!("{}", serde_json::to_string(&body["data"])?);
                return Ok(());
            }

            println!("{} Session updated", "✓".green().bold());
            Ok(())
        }

        SessionCommand::Rm { id } => {
            let (client, url) = api_client("local")?;
            client
                .delete(format!("{}/api/session/{}", url, id))
                .send()
                .await?;

            if json {
                println!(
                    "{}",
                    serde_json::to_string(&serde_json::json!({"ok": true}))?
                );
                return Ok(());
            }

            println!("{} Session deleted", "✓".green().bold());
            Ok(())
        }

        // ─── Nested subcommand dispatch ─────────────────────────────────
        SessionCommand::Tab { command } => tab::run(command, json).await,
        SessionCommand::Pane { command } => pane::run(command, json).await,
        SessionCommand::Task { command } => task::run(command, json).await,
        SessionCommand::Environment { command } => environment::run(command, json).await,
        SessionCommand::Variable { command } => variable::run(command, json).await,
    }
}
