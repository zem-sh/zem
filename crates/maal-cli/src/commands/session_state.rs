use clap::Subcommand;
use colored::Colorize;

use crate::client::GrpcClient;

#[derive(Subcommand)]
pub enum SessionStateCommand {
    /// Save session state (focused workspace/pane)
    Save {
        /// Server name or UUID
        #[arg(long, default_value = "local")]
        server: String,

        /// Focused workspace index
        #[arg(long)]
        focused_ws: i32,

        /// Focused pane UUID
        #[arg(long)]
        focused_pane: Option<String>,
    },

    /// Load session state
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

pub async fn run(cmd: SessionStateCommand, client: &mut GrpcClient, json: bool) -> anyhow::Result<()> {
    match cmd {
        SessionStateCommand::Save { server, focused_ws, focused_pane } => {
            let server_uuid = resolve_server_uuid(client, &server).await?;
            client.save_session_state(&server_uuid, focused_ws, focused_pane.as_deref()).await?;
            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({"ok": true}))?);
            } else {
                println!("{} Session state saved for server '{}'", "✓".green().bold(), server.cyan());
            }
        }

        SessionStateCommand::Load { server, json: json_flag } => {
            let server_uuid = resolve_server_uuid(client, &server).await?;
            let (focused_ws, focused_pane_uuid) = client.load_session_state(&server_uuid).await?;

            if json || json_flag {
                println!("{}", serde_json::to_string(&serde_json::json!({
                    "focused_ws": focused_ws,
                    "focused_pane_uuid": focused_pane_uuid,
                }))?);
            } else {
                println!("Session state for server '{}':", server.cyan());
                println!("  Focused workspace: {focused_ws}");
                if let Some(pane) = &focused_pane_uuid {
                    println!("  Focused pane:      {pane}");
                }
            }
        }
    }

    Ok(())
}
