use clap::Subcommand;
use colored::Colorize;

use crate::client::GrpcClient;

#[derive(Subcommand)]
pub enum SessionStateCommand {
    /// Save session state (focused workspace/pane)
    Save {
        /// Server ID
        #[arg(long, default_value_t = 0)]
        server: i32,

        /// Focused workspace index
        #[arg(long)]
        focused_ws: i32,

        /// Focused pane ID
        #[arg(long)]
        focused_pane: Option<i32>,
    },

    /// Load session state
    Load {
        /// Server ID
        #[arg(long, default_value_t = 0)]
        server: i32,

        /// Output as raw JSON
        #[arg(long)]
        json: bool,
    },
}

pub async fn run(cmd: SessionStateCommand, client: &mut GrpcClient, json: bool) -> anyhow::Result<()> {
    match cmd {
        SessionStateCommand::Save { server, focused_ws, focused_pane } => {
            client.save_session_state(server, focused_ws, focused_pane).await?;
            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({"ok": true}))?);
            } else {
                println!("{} Session state saved for server '{}'", "✓".green().bold(), server.to_string().cyan());
            }
        }

        SessionStateCommand::Load { server, json: json_flag } => {
            let (focused_ws, focused_pane_id) = client.load_session_state(server).await?;

            if json || json_flag {
                println!("{}", serde_json::to_string(&serde_json::json!({
                    "focused_ws": focused_ws,
                    "focused_pane_id": focused_pane_id,
                }))?);
            } else {
                println!("Session state for server '{}':", server.to_string().cyan());
                println!("  Focused workspace: {focused_ws}");
                if let Some(pane) = &focused_pane_id {
                    println!("  Focused pane:      {pane}");
                }
            }
        }
    }

    Ok(())
}
