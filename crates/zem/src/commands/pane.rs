use clap::Subcommand;
use colored::Colorize;

use crate::resolver::api_client;
use crate::table::DockerTable;

#[derive(Subcommand, Clone)]
pub enum PaneCommand {
    /// List panes in a session or tab
    Ls {
        #[arg(long, short = 'p')]
        session_id: Option<i32>,
        #[arg(long, short = 't')]
        tab_id: Option<i32>,
    },
    /// Create a new pane
    Create {
        #[arg(long, short = 't')]
        tab_id: i32,
        /// Pane id (`<addon id>:<pane name>`), e.g. `sh.zem.base:terminal`.
        #[arg(long, short = 'k', default_value = "sh.zem.base:terminal")]
        kind: String,
        name: String,
    },
    /// Get pane details
    Get { id: i32 },
    /// Delete a pane
    Rm { id: i32 },
}

pub async fn run(cmd: PaneCommand, json: bool) -> anyhow::Result<()> {
    let (client, url) = api_client("local")?;

    match cmd {
        PaneCommand::Ls { session_id, tab_id } => {
            let resp = if let Some(tid) = tab_id {
                client
                    .get(format!("{}/api/pane?tid={}", url, tid))
                    .send()
                    .await?
            } else if let Some(pid) = session_id {
                client
                    .get(format!("{}/api/pane?pid={}", url, pid))
                    .send()
                    .await?
            } else {
                anyhow::bail!("must specify either --session-id or --tab-id");
            };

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
                println!("{}", "No panes.".dimmed());
                return Ok(());
            }

            let mut table = DockerTable::new(vec!["ID", "KIND", "NAME", "STATUS"]);
            for p in &items {
                table.add_row(vec![
                    p["id"].to_string(),
                    p["kind"].as_str().unwrap_or("").to_string(),
                    p["name"].as_str().unwrap_or("").to_string(),
                    p["status"].as_str().unwrap_or("").to_string(),
                ]);
            }
            table.print();
        }

        PaneCommand::Create { tab_id, kind, name } => {
            // The layout engine owns pane creation: it places the pane in a
            // fresh column and returns the tab's layout snapshot with the new
            // pane focused.
            let resp = client
                .post(format!("{}/api/layout/{}/pane", url, tab_id))
                .json(&serde_json::json!({ "kind": kind, "name": name }))
                .send()
                .await?;
            if !resp.status().is_success() {
                let status = resp.status();
                let body: serde_json::Value = resp.json().await.unwrap_or_default();
                anyhow::bail!(
                    "failed to create pane: {} {}",
                    status,
                    body["error"].as_str().unwrap_or("")
                );
            }
            let body: serde_json::Value = resp.json().await?;
            let snapshot = &body["data"];

            if json {
                println!("{}", serde_json::to_string(snapshot)?);
                return Ok(());
            }

            let new_id = snapshot["focused_pane_id"].as_i64().unwrap_or(0);
            let pane = snapshot["panes"]
                .as_array()
                .and_then(|panes| panes.iter().find(|p| p["id"].as_i64() == Some(new_id)));
            let pane_name = pane
                .and_then(|p| p["resolved_name"].as_str())
                .or_else(|| pane.and_then(|p| p["name"].as_str()))
                .unwrap_or("");
            println!(
                "{} Pane '{}' created (id: {})",
                "✓".green().bold(),
                pane_name.cyan(),
                new_id.to_string().dimmed()
            );
        }

        PaneCommand::Get { id } => {
            let resp = client
                .get(format!("{}/api/pane/{}", url, id))
                .send()
                .await?;
            let body: serde_json::Value = resp.json().await?;

            if json {
                println!("{}", serde_json::to_string(&body["data"])?);
                return Ok(());
            }

            let p = &body["data"];
            println!("Pane: {}", p["name"].as_str().unwrap_or("").cyan());
            println!("  ID: {}", p["id"]);
            println!("  Kind: {}", p["kind"].as_str().unwrap_or(""));
            println!("  Status: {}", p["status"].as_str().unwrap_or(""));
        }

        PaneCommand::Rm { id } => {
            client
                .delete(format!("{}/api/pane/{}", url, id))
                .send()
                .await?;
            if json {
                println!(
                    "{}",
                    serde_json::to_string(&serde_json::json!({"ok": true}))?
                );
                return Ok(());
            }
            println!("{} Pane deleted", "✓".green().bold());
        }
    }

    Ok(())
}
