use clap::Subcommand;
use colored::Colorize;

use crate::commands::{environment, pane, tab, task, variable};
use crate::resolver::api_client;
use crate::table::DockerTable;

#[derive(Subcommand, Clone)]
pub enum ProjectCommand {
    /// List projects
    Ls {
        #[arg(short, long)]
        workspace: i32,
        #[arg(short, long, default_value = "local")]
        connection: String,
    },
    /// Create a project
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
    /// Get project details
    Get { id: i32 },
    /// Update a project
    Update {
        id: i32,
        #[arg(short, long)]
        name: Option<String>,
        #[arg(short, long)]
        cwd: Option<String>,
        #[arg(long)]
        base_directory: Option<String>,
    },
    /// Delete a project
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

pub async fn run(cmd: ProjectCommand, json: bool) -> anyhow::Result<()> {
    match cmd {
        ProjectCommand::Ls {
            workspace,
            connection,
        } => {
            let (client, url) = api_client(&connection)?;
            let resp = client
                .get(format!("{}/api/project?workspace_id={}", url, workspace))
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
                println!("{}", "No projects.".dimmed());
                return Ok(());
            }

            let mut table = DockerTable::new(vec!["ID", "NAME", "RESOLVED_CWD", "BASE_DIR"]);
            for project in &items {
                table.add_row(vec![
                    project["id"].to_string(),
                    project["name"].as_str().unwrap_or("").to_string(),
                    project["resolved_cwd"].as_str().unwrap_or("").to_string(),
                    project["base_directory"].as_str().unwrap_or("").to_string(),
                ]);
            }
            table.print();
            Ok(())
        }

        ProjectCommand::Create {
            name,
            workspace,
            cwd,
            base_directory,
            connection,
        } => {
            let (client, url) = api_client(&connection)?;
            let resp = client
                .post(format!("{}/api/project", url))
                .json(&serde_json::json!({ "name": name, "workspace_id": workspace, "cwd": cwd, "base_directory": base_directory }))
                .send()
                .await?;
            let body: serde_json::Value = resp.json().await?;

            if json {
                println!("{}", serde_json::to_string(&body["data"])?);
                return Ok(());
            }

            let project = &body["data"];
            println!(
                "{} Created project '{}' (id: {})",
                "✓".green().bold(),
                project["name"].as_str().unwrap_or("").cyan(),
                project["id"].to_string().dimmed(),
            );
            Ok(())
        }

        ProjectCommand::Get { id } => {
            let (client, url) = api_client("local")?;
            let resp = client
                .get(format!("{}/api/project/{}", url, id))
                .send()
                .await?;
            let body: serde_json::Value = resp.json().await?;

            if json {
                println!("{}", serde_json::to_string(&body["data"])?);
                return Ok(());
            }

            let project = &body["data"];
            println!("Project: {}", project["name"].as_str().unwrap_or("").cyan());
            println!("  ID: {}", project["id"]);
            println!("  Resolved CWD: {}", project["resolved_cwd"].as_str().unwrap_or("-"));
            println!(
                "  Base Directory: {}",
                project["base_directory"].as_str().unwrap_or("-")
            );
            println!("  Pinned: {}", project["pinned"]);
            Ok(())
        }

        ProjectCommand::Update {
            id,
            name,
            cwd,
            base_directory,
        } => {
            let (client, url) = api_client("local")?;
            let resp = client
                .put(format!("{}/api/project/{}", url, id))
                .json(&serde_json::json!({ "name": name, "cwd": cwd, "base_directory": base_directory }))
                .send()
                .await?;
            let body: serde_json::Value = resp.json().await?;

            if json {
                println!("{}", serde_json::to_string(&body["data"])?);
                return Ok(());
            }

            println!("{} Project updated", "✓".green().bold());
            Ok(())
        }

        ProjectCommand::Rm { id } => {
            let (client, url) = api_client("local")?;
            client
                .delete(format!("{}/api/project/{}", url, id))
                .send()
                .await?;

            if json {
                println!(
                    "{}",
                    serde_json::to_string(&serde_json::json!({"ok": true}))?
                );
                return Ok(());
            }

            println!("{} Project deleted", "✓".green().bold());
            Ok(())
        }

        // ─── Nested subcommand dispatch ─────────────────────────────────
        ProjectCommand::Tab { command } => tab::run(command, json).await,
        ProjectCommand::Pane { command } => pane::run(command, json).await,
        ProjectCommand::Task { command } => task::run(command, json).await,
        ProjectCommand::Environment { command } => environment::run(command, json).await,
        ProjectCommand::Variable { command } => variable::run(command, json).await,
    }
}
