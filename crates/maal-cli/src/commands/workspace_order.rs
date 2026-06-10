use clap::Subcommand;
use colored::Colorize;

use crate::client::GrpcClient;

#[derive(Subcommand)]
pub enum WorkspaceOrderCommand {
    /// Save workspace order
    Save {
        /// Server name or UUID
        #[arg(long, default_value = "local")]
        server: String,

        /// Workspace UUID and position pairs (e.g., "uuid1:0,uuid2:1")
        #[arg(long)]
        positions: String,
    },

    /// Load workspace order
    Load {
        /// Server name or UUID
        #[arg(long, default_value = "local")]
        server: String,

        /// Output as raw JSON
        #[arg(long)]
        json: bool,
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

pub async fn run(cmd: WorkspaceOrderCommand, client: &mut GrpcClient, json: bool) -> anyhow::Result<()> {
    match cmd {
        WorkspaceOrderCommand::Save { server, positions } => {
            let server_uuid = resolve_server_uuid(client, &server).await?;
            let parsed: Vec<(String, i32)> = positions
                .split(',')
                .filter(|s| !s.is_empty())
                .map(|pair| {
                    let parts: Vec<&str> = pair.split(':').collect();
                    if parts.len() != 2 {
                        return Err(anyhow::anyhow!("invalid format, expected 'uuid:position'"));
                    }
                    let uuid = parts[0].to_string();
                    let pos = parts[1].parse::<i32>()
                        .map_err(|e| anyhow::anyhow!("invalid position: {}", e))?;
                    Ok((uuid, pos))
                })
                .collect::<anyhow::Result<_>>()?;

            client.save_workspace_order(&server_uuid, &parsed).await?;
            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({"ok": true}))?);
            } else {
                println!("{} Workspace order saved for server '{}'", "✓".green().bold(), server.cyan());
            }
        }

        WorkspaceOrderCommand::Load { server, json: json_flag } => {
            let server_uuid = resolve_server_uuid(client, &server).await?;
            let entries = client.load_workspace_order(&server_uuid).await?;

            if json || json_flag {
                let arr: Vec<serde_json::Value> = entries
                    .iter()
                    .map(|(uuid, pos)| serde_json::json!({
                        "workspace_uuid": uuid,
                        "position": pos,
                    }))
                    .collect();
                println!("{}", serde_json::to_string(&arr)?);
            } else {
                if entries.is_empty() {
                    println!("{}", "No workspace order saved.".dimmed());
                } else {
                    println!("Workspace order for server '{}':", server.cyan());
                    let mut sorted = entries.clone();
                    sorted.sort_by_key(|(_, pos)| *pos);
                    for (uuid, pos) in &sorted {
                        println!("  {pos}: {uuid}");
                    }
                }
            }
        }
    }

    Ok(())
}
