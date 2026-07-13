use clap::Subcommand;
use colored::Colorize;

use crate::table::DockerTable;
use crate::resolver::base_url;

#[derive(Subcommand, Clone)]
pub enum TaskCommand {
    /// List tasks
    Ls {
        #[arg(long, short = 'w')]
        workspace_id: i32,
    },
    /// Get task details
    Get {
        #[arg(long, short = 'w')]
        workspace_id: i32,
        name: String,
    },
    /// Add a new task
    Add {
        #[arg(long, short = 'w')]
        workspace_id: i32,
        name: String,
        command: String,
        #[arg(long)]
        description: Option<String>,
    },
    /// Update a task
    Update {
        #[arg(long, short = 'w')]
        workspace_id: i32,
        name: String,
        #[arg(long)]
        command: Option<String>,
    },
    /// Remove a task
    Rm {
        #[arg(long, short = 'w')]
        workspace_id: i32,
        name: String,
    },
    /// Run a task
    Run {
        #[arg(long, short = 'w')]
        workspace_id: i32,
        name: String,
    },
    /// List task runs
    Runs {
        #[arg(long, short = 'w')]
        workspace_id: i32,
        name: String,
    },
}

pub async fn run(cmd: TaskCommand, json: bool) -> anyhow::Result<()> {
    let url = base_url("local")?;
    let client = reqwest::Client::new();

    match cmd {
        TaskCommand::Ls { workspace_id } => {
            let resp = client.get(format!("{}/api/tasks/by-workspace/{}", url, workspace_id)).send().await?;
            let body: serde_json::Value = resp.json().await?;
            let items = body["data"]["items"].as_array().cloned().unwrap_or_default();

            if json { println!("{}", serde_json::to_string(&items)?); return Ok(()); }

            if items.is_empty() {
                println!("{}", "No tasks.".dimmed());
                return Ok(());
            }

            let mut table = DockerTable::new(vec!["NAME", "COMMAND", "STATUS"]);
            for t in &items {
                table.add_row(vec![
                    t["name"].as_str().unwrap_or("").to_string(),
                    t["command"].as_str().unwrap_or("").to_string(),
                    t["status"].as_str().unwrap_or("").to_string(),
                ]);
            }
            table.print();
        }

        TaskCommand::Get { workspace_id, name } => {
            let resp = client.get(format!("{}/api/tasks/{}/{}", url, workspace_id, name)).send().await?;
            let body: serde_json::Value = resp.json().await?;

            if json { println!("{}", serde_json::to_string(&body["data"])?); return Ok(()); }

            let t = &body["data"];
            println!("Task: {}", t["name"].as_str().unwrap_or("").cyan());
            println!("  Command: {}", t["command"].as_str().unwrap_or(""));
            println!("  Status: {}", t["status"].as_str().unwrap_or(""));
        }

        TaskCommand::Add { workspace_id, name, command, description } => {
            let resp = client.post(format!("{}/api/tasks", url))
                .json(&serde_json::json!({ "workspace_id": workspace_id, "name": name, "command": command, "description": description }))
                .send().await?;
            let body: serde_json::Value = resp.json().await?;

            if json { println!("{}", serde_json::to_string(&body["data"])?); return Ok(()); }

            println!("{} Task '{}' created", "✓".green().bold(), name.cyan());
        }

        TaskCommand::Update { workspace_id, name, command } => {
            let resp = client.put(format!("{}/api/tasks/{}/{}", url, workspace_id, name))
                .json(&serde_json::json!({ "command": command }))
                .send().await?;
            let body: serde_json::Value = resp.json().await?;

            if json { println!("{}", serde_json::to_string(&body["data"])?); return Ok(()); }

            println!("{} Task '{}' updated", "✓".green().bold(), name.cyan());
        }

        TaskCommand::Rm { workspace_id, name } => {
            client.delete(format!("{}/api/tasks/{}/{}", url, workspace_id, name)).send().await?;
            if json { println!("{}", serde_json::to_string(&serde_json::json!({"ok": true}))?); return Ok(()); }
            println!("{} Task '{}' removed", "✓".green().bold(), name.cyan());
        }

        TaskCommand::Run { workspace_id, name } => {
            let resp = client.post(format!("{}/api/tasks/{}/{}", url, workspace_id, name))
                .json(&serde_json::json!({ "user_id": "" }))
                .send().await?;
            let body: serde_json::Value = resp.json().await?;

            if json { println!("{}", serde_json::to_string(&body["data"])?); return Ok(()); }

            let data = &body["data"];
            let exit_code = data["exit_code"].as_i64().unwrap_or(-1);
            if exit_code == 0 {
                println!("{} Task '{}' completed successfully", "✓".green().bold(), name.cyan());
            } else {
                println!("{} Task '{}' failed (exit code: {})", "×".red().bold(), name.cyan(), exit_code);
            }

            if let Some(output) = data["output"].as_str() {
                if !output.is_empty() {
                    println!("{}", output);
                }
            }
        }

        TaskCommand::Runs { workspace_id, name } => {
            let resp = client.get(format!("{}/api/tasks/{}/{}", url, workspace_id, name)).send().await?;
            let body: serde_json::Value = resp.json().await?;

            if json { println!("{}", serde_json::to_string(&body["data"])?); return Ok(()); }

            println!("Task runs for '{}':", name.cyan());
            // The task detail doesn't include runs, we'd need a separate endpoint
            println!("  (runs list not yet implemented in this CLI)");
        }
    }

    Ok(())
}
