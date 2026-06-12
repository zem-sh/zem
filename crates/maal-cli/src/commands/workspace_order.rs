use clap::Subcommand;
use colored::Colorize;

use crate::client::GrpcClient;

#[derive(Subcommand)]
pub enum WorkspaceOrderCommand {
    /// Save workspace order
    Save {
        /// Server ID
        #[arg(long, default_value_t = 0)]
        server: i32,

        /// Workspace ID and position pairs (e.g., "1:0,2:1")
        #[arg(long)]
        positions: String,
    },

    /// Load workspace order
    Load {
        /// Server ID
        #[arg(long, default_value_t = 0)]
        server: i32,

        /// Output as raw JSON
        #[arg(long)]
        json: bool,
    },
}

pub async fn run(cmd: WorkspaceOrderCommand, client: &mut GrpcClient, json: bool) -> anyhow::Result<()> {
    match cmd {
        WorkspaceOrderCommand::Save { server, positions } => {
            let parsed: Vec<(i32, i32)> = positions
                .split(',')
                .filter(|s| !s.is_empty())
                .map(|pair| {
                    let parts: Vec<&str> = pair.split(':').collect();
                    if parts.len() != 2 {
                        return Err(anyhow::anyhow!("invalid format, expected 'id:position'"));
                    }
                    let id = parts[0].parse::<i32>()
                        .map_err(|e| anyhow::anyhow!("invalid id: {}", e))?;
                    let pos = parts[1].parse::<i32>()
                        .map_err(|e| anyhow::anyhow!("invalid position: {}", e))?;
                    Ok((id, pos))
                })
                .collect::<anyhow::Result<_>>()?;

            client.save_workspace_order(server, &parsed).await?;
            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({"ok": true}))?);
            } else {
                println!("{} Workspace order saved for server '{}'", "✓".green().bold(), server.to_string().cyan());
            }
        }

        WorkspaceOrderCommand::Load { server, json: json_flag } => {
            let entries = client.load_workspace_order(server).await?;

            if json || json_flag {
                let arr: Vec<serde_json::Value> = entries
                    .iter()
                    .map(|(id, pos)| serde_json::json!({
                        "workspace_id": id,
                        "position": pos,
                    }))
                    .collect();
                println!("{}", serde_json::to_string(&arr)?);
            } else {
                if entries.is_empty() {
                    println!("{}", "No workspace order saved.".dimmed());
                } else {
                    println!("Workspace order for server '{}':", server.to_string().cyan());
                    let mut sorted = entries.clone();
                    sorted.sort_by_key(|(_, pos)| *pos);
                    for (id, pos) in &sorted {
                        println!("  {pos}: {id}");
                    }
                }
            }
        }
    }

    Ok(())
}
