use clap::Subcommand;
use colored::Colorize;

use crate::client::GrpcClient;

#[derive(Subcommand)]
pub enum SessionCommand {
    /// Save current session state
    Save {
        /// Server name or UUID
        #[arg(long, default_value = "local")]
        server: String,

        /// Session data (JSON string, or @filename to read from file)
        #[arg(long)]
        data: String,
    },

    /// Load saved session state
    Load {
        /// Server name or UUID
        #[arg(long, default_value = "local")]
        server: String,

        /// Output as raw JSON
        #[arg(long)]
        json: bool,
    },

    /// Show session status
    Status {
        /// Server name or UUID
        #[arg(long, default_value = "local")]
        server: String,
    },
}

async fn resolve_server_uuid(client: &mut GrpcClient, name_or_uuid: &str) -> anyhow::Result<String> {
    if name_or_uuid == "local" {
        let servers = client.list_servers().await?;
        return servers
            .iter()
            .find(|s| s.is_local)
            .map(|s| s.uuid.clone())
            .ok_or_else(|| anyhow::anyhow!("no local server found"));
    }

    let servers = client.list_servers().await?;
    servers
        .iter()
        .find(|s| s.name == name_or_uuid || s.uuid == name_or_uuid)
        .map(|s| s.uuid.clone())
        .ok_or_else(|| anyhow::anyhow!("server '{}' not found", name_or_uuid))
}

pub async fn run(cmd: SessionCommand, client: &mut GrpcClient, json: bool) -> anyhow::Result<()> {
    match cmd {
        SessionCommand::Save { server, data } => {
            let server_uuid = resolve_server_uuid(client, &server).await?;

            let session_data = if let Some(path) = data.strip_prefix('@') {
                tokio::fs::read_to_string(path).await?
            } else {
                data
            };

            if serde_json::from_str::<serde_json::Value>(&session_data).is_err() {
                anyhow::bail!("Invalid JSON data");
            }

            client.save_session(&server_uuid, &session_data).await?;
            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({"ok": true}))?);
                return Ok(());
            }
            println!(
                "{} Session saved for server '{}'",
                "✓".green().bold(),
                server.cyan()
            );
        }

        SessionCommand::Load { server, json: json_flag } => {
            let server_uuid = resolve_server_uuid(client, &server).await?;
            let data = client.load_session(&server_uuid).await?;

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
            }
        }

        SessionCommand::Status { server } => {
            let server_uuid = resolve_server_uuid(client, &server).await?;
            let data = client.load_session(&server_uuid).await?;

            if data == "{}" || data.is_empty() {
                if json {
                    println!("{}", serde_json::to_string(&serde_json::json!({"workspaces": 0, "panes": 0}))?);
                } else {
                    println!("No saved session for server '{}'", server.cyan());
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
                        println!("Session for server '{}':", server.cyan());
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
