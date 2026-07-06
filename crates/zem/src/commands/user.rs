use clap::Subcommand;
use colored::Colorize;

use crate::client::GrpcClient;

#[derive(Subcommand, Clone)]
pub enum UserCommand {
    /// Get user info
    Get,

    /// Set focus state
    SetFocus {
        /// Focused workspace ID
        #[arg(long)]
        workspace_id: Option<i32>,

        /// Focused tab ID
        #[arg(long)]
        tab_id: Option<i32>,

        /// Focused pane ID
        #[arg(long)]
        pane_id: Option<i32>,
    },
}

pub async fn run(cmd: UserCommand, client: &mut GrpcClient, json: bool) -> anyhow::Result<()> {
    match cmd {
        UserCommand::Get => {
            let uuid = "00000000-0000-0000-0000-000000000000";
            let resp = client.get_user_info(uuid).await?;
            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({
                    "uuid": resp.uuid,
                    "username": resp.username,
                    "active_session_id": resp.active_session_id,
                }))?);
                return Ok(());
            }
            println!("{}:     {}", "UUID".bold(), resp.uuid);
            println!("{}: {}", "Username".bold(), resp.username);
            if let Some(session_id) = resp.active_session_id {
                println!("{}:  {}", "Session".bold(), session_id);
            }
        }

        UserCommand::SetFocus {
            workspace_id,
            tab_id,
            pane_id,
        } => {
            client.set_focus(workspace_id, tab_id, pane_id).await?;
            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({"ok": true}))?);
                return Ok(());
            }
            println!("{} Focus state updated", "✓".green().bold());
        }
    }

    Ok(())
}
