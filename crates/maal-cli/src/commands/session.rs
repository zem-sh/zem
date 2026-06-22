use clap::Subcommand;
use colored::Colorize;

use crate::client::GrpcClient;

#[derive(Subcommand)]
pub enum SessionCommand {
    /// Save current session state
    Save {
        /// Connection name to use
        #[arg(long, short = 'c', default_value = "local")]
        connection: String,

        /// Session data (JSON string, or @filename to read from file)
        #[arg(long, short = 'd')]
        data: String,

        /// Focused workspace index
        #[arg(long)]
        focused_ws: Option<i32>,

        /// Focused pane ID
        #[arg(long)]
        focused_pane: Option<i32>,

        /// Focused tab ID
        #[arg(long)]
        focused_tab: Option<i32>,
    },

    /// Load saved session state
    Load {
        /// Connection name to use
        #[arg(long, short = 'c', default_value = "local")]
        connection: String,

        /// Output as raw JSON
        #[arg(long)]
        json: bool,
    },

    /// Show session status
    Status,
}

pub async fn run(cmd: SessionCommand, client: &mut GrpcClient, json: bool) -> anyhow::Result<()> {
    match cmd {
        SessionCommand::Save { connection: _, data, focused_ws, focused_pane, focused_tab } => {
            let session_data = if let Some(path) = data.strip_prefix('@') {
                tokio::fs::read_to_string(path).await?
            } else {
                data
            };

            if serde_json::from_str::<serde_json::Value>(&session_data).is_err() {
                anyhow::bail!("Invalid JSON data");
            }

            client.save_session(&session_data, focused_ws, focused_pane, focused_tab).await?;
            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({"ok": true}))?);
                return Ok(());
            }
            println!(
                "{} Session saved",
                "✓".green().bold(),
            );
        }

        SessionCommand::Load { connection: _, json: json_flag } => {
            let (data, focused_ws, focused_pane_id, focused_tab_id) = client.load_session().await?;

            if data == "{}" || data.is_empty() {
                if json {
                    println!("null");
                } else {
                    println!("{}", "No saved session found.".dimmed());
                }
                return Ok(());
            }

            if json || json_flag {
                println!("{data}");
            } else {
                if let Ok(parsed) = serde_json::from_str::<serde_json::Value>(&data) {
                    println!("{}", serde_json::to_string_pretty(&parsed)?);
                } else {
                    println!("{data}");
                }
                println!("  Focused workspace: {focused_ws}");
                if let Some(tab) = &focused_tab_id {
                    println!("  Focused tab:       {tab}");
                }
                if let Some(pane) = &focused_pane_id {
                    println!("  Focused pane:      {pane}");
                }
            }
        }

        SessionCommand::Status => {
            let (data, _focused_ws, _focused_pane_id, _focused_tab_id) = client.load_session().await?;

            if data == "{}" || data.is_empty() {
                if json {
                    println!("{}", serde_json::to_string(&serde_json::json!({"workspaces": 0, "panes": 0}))?);
                } else {
                    println!("No saved session found.");
                }
            } else {
                if let Ok(parsed) = serde_json::from_str::<serde_json::Value>(&data) {
                    let workspaces = parsed
                        .get("workspaces")
                        .and_then(|v| v.as_array())
                        .map(|a| a.len())
                        .unwrap_or(0);
                    let panes = parsed
                        .get("panes")
                        .and_then(|v| v.as_array())
                        .map(|a| a.len())
                        .unwrap_or(0);

                    if json {
                        println!("{}", serde_json::to_string(&serde_json::json!({
                            "workspaces": workspaces,
                            "panes": panes,
                            "updated_at": parsed.get("updated_at").and_then(|v| v.as_str()),
                        }))?);
                    } else {
                        println!("Session status:");
                        println!("  Workspaces: {workspaces}");
                        println!("  Panes:      {panes}");

                        if let Some(updated) = parsed.get("updated_at").and_then(|v| v.as_str()) {
                            println!("  Updated:    {updated}");
                        }
                    }
                } else if json {
                    println!("{}", serde_json::to_string(&serde_json::json!({"error": "invalid json"}))?);
                } else {
                    println!("Session exists but is not valid JSON");
                }
            }
        }
    }

    Ok(())
}
