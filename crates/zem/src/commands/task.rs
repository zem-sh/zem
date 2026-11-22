use clap::Subcommand;
use colored::Colorize;

use crate::resolver::api_client;
use crate::table::DockerTable;

#[derive(Subcommand, Clone)]
pub enum TaskCommand {
    /// List tasks
    Ls {
        #[arg(long, short = 'p')]
        session_id: i32,
    },
    /// Get task details
    Get {
        #[arg(long, short = 'p')]
        session_id: i32,
        name: String,
    },
    /// Add a new task
    Add {
        #[arg(long, short = 'p')]
        session_id: i32,
        name: String,
        script: String,
        #[arg(long)]
        description: Option<String>,
    },
    /// Update a task
    Update {
        #[arg(long, short = 'p')]
        session_id: i32,
        name: String,
        #[arg(long)]
        script: Option<String>,
    },
    /// Remove a task
    Rm {
        #[arg(long, short = 'p')]
        session_id: i32,
        name: String,
    },
    /// Run a task
    Run {
        #[arg(long, short = 'p')]
        session_id: i32,
        name: String,
    },
    /// List task runs
    Runs {
        #[arg(long, short = 'p')]
        session_id: i32,
        name: String,
    },
}

pub async fn run(cmd: TaskCommand, json: bool) -> anyhow::Result<()> {
    let (client, url) = api_client("local")?;

    match cmd {
        TaskCommand::Ls { session_id } => {
            let resp = client
                .get(format!("{}/api/task?pid={}", url, session_id))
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
                println!("{}", "No tasks.".dimmed());
                return Ok(());
            }

            let mut table = DockerTable::new(vec!["NAME", "SCRIPT", "STATUS"]);
            for t in &items {
                table.add_row(vec![
                    t["name"].as_str().unwrap_or("").to_string(),
                    t["script"].as_str().unwrap_or("").to_string(),
                    t["status"].as_str().unwrap_or("").to_string(),
                ]);
            }
            table.print();
        }

        TaskCommand::Get { session_id, name } => {
            let resp = client
                .get(format!("{}/api/task?pid={}&name={}", url, session_id, name))
                .send()
                .await?;
            let body: serde_json::Value = resp.json().await?;
            let task = body["data"]["items"]
                .as_array()
                .and_then(|items| items.first())
                .cloned()
                .unwrap_or(serde_json::Value::Null);

            if json {
                println!("{}", serde_json::to_string(&task)?);
                return Ok(());
            }

            println!("Task: {}", task["name"].as_str().unwrap_or("").cyan());
            println!("  Script: {}", task["script"].as_str().unwrap_or(""));
            println!("  Status: {}", task["status"].as_str().unwrap_or(""));
        }

        TaskCommand::Add {
            session_id,
            name,
            script,
            description,
        } => {
            let resp = client.post(format!("{}/api/task", url))
                .json(&serde_json::json!({ "session_id": session_id, "name": name, "script": script, "description": description }))
                .send().await?;
            let body: serde_json::Value = resp.json().await?;

            if json {
                println!("{}", serde_json::to_string(&body["data"])?);
                return Ok(());
            }

            println!("{} Task '{}' created", "✓".green().bold(), name.cyan());
        }

        TaskCommand::Update {
            session_id,
            name,
            script,
        } => {
            let resp = client
                .put(format!("{}/api/task?pid={}&name={}", url, session_id, name))
                .json(&serde_json::json!({ "script": script }))
                .send()
                .await?;
            let body: serde_json::Value = resp.json().await?;

            if json {
                println!("{}", serde_json::to_string(&body["data"])?);
                return Ok(());
            }

            println!("{} Task '{}' updated", "✓".green().bold(), name.cyan());
        }

        TaskCommand::Rm { session_id, name } => {
            client
                .delete(format!("{}/api/task?pid={}&name={}", url, session_id, name))
                .send()
                .await?;
            if json {
                println!(
                    "{}",
                    serde_json::to_string(&serde_json::json!({"ok": true}))?
                );
                return Ok(());
            }
            println!("{} Task '{}' removed", "✓".green().bold(), name.cyan());
        }

        TaskCommand::Run { session_id, name } => {
            let resp = client
                .post(format!(
                    "{}/api/task/run?pid={}&name={}",
                    url, session_id, name
                ))
                .json(&serde_json::json!({ "user_id": "" }))
                .send()
                .await?;
            let body: serde_json::Value = resp.json().await?;

            if json {
                println!("{}", serde_json::to_string(&body["data"])?);
                return Ok(());
            }

            let data = &body["data"];
            let exit_code = data["exit_code"].as_i64().unwrap_or(-1);
            if exit_code == 0 {
                println!(
                    "{} Task '{}' completed successfully",
                    "✓".green().bold(),
                    name.cyan()
                );
            } else {
                println!(
                    "{} Task '{}' failed (exit code: {})",
                    "×".red().bold(),
                    name.cyan(),
                    exit_code
                );
            }

            if let Some(output) = data["output"].as_str() {
                if !output.is_empty() {
                    println!("{}", output);
                }
            }
        }

        TaskCommand::Runs { session_id, name } => {
            let resp = client
                .get(format!(
                    "{}/api/task/runs?pid={}&name={}",
                    url, session_id, name
                ))
                .send()
                .await?;
            let body: serde_json::Value = resp.json().await?;

            if json {
                println!("{}", serde_json::to_string(&body["data"])?);
                return Ok(());
            }

            let items = body["data"]["items"]
                .as_array()
                .cloned()
                .unwrap_or_default();
            if items.is_empty() {
                println!("{}", "No runs found.".dimmed());
                return Ok(());
            }

            println!("Task runs for '{}':", name.cyan());
            let mut table = DockerTable::new(vec!["ID", "STATUS", "EXIT", "STARTED"]);
            for run in &items {
                table.add_row(vec![
                    run["id"].as_i64().unwrap_or(0).to_string(),
                    run["status"].as_str().unwrap_or("").to_string(),
                    run["exit_code"]
                        .as_i64()
                        .map(|c| c.to_string())
                        .unwrap_or_default(),
                    run["started_at"].as_str().unwrap_or("").to_string(),
                ]);
            }
            table.print();
        }
    }

    Ok(())
}
