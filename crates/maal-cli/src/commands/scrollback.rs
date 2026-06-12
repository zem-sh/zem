use clap::Subcommand;
use colored::Colorize;

use crate::client::GrpcClient;

#[derive(Subcommand)]
pub enum ScrollbackCommand {
    /// Save scrollback for a pane
    Save {
        /// Pane ID
        #[arg(long)]
        pane: i32,

        /// Base64-encoded content
        #[arg(long)]
        content: String,
    },

    /// Load scrollback for a pane
    Load {
        /// Pane ID
        #[arg(long)]
        pane: i32,

        /// Output as raw JSON
        #[arg(long)]
        json: bool,
    },
}

pub async fn run(cmd: ScrollbackCommand, client: &mut GrpcClient, json: bool) -> anyhow::Result<()> {
    match cmd {
        ScrollbackCommand::Save { pane, content } => {
            let decoded = base64::decode(&content)
                .map_err(|e| anyhow::anyhow!("invalid base64: {}", e))?;
            client.save_pane_scrollback(pane, &decoded).await?;
            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({"ok": true}))?);
            } else {
                println!("{} Scrollback saved for pane '{}'", "✓".green().bold(), pane.to_string().cyan());
            }
        }

        ScrollbackCommand::Load { pane, json: json_flag } => {
            let content = client.load_pane_scrollback(pane).await?;
            if content.is_empty() {
                if json || json_flag {
                    println!("null");
                } else {
                    println!("{}", "No scrollback found.".dimmed());
                }
            } else if json || json_flag {
                let encoded = base64::encode(&content);
                println!("{}", serde_json::to_string(&serde_json::json!({
                    "pane_id": pane,
                    "content": encoded,
                    "size": content.len(),
                }))?);
            } else {
                let text = String::from_utf8_lossy(&content);
                println!("{text}");
            }
        }
    }

    Ok(())
}
