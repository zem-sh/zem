use clap::Subcommand;
use colored::Colorize;

use crate::client::GrpcClient;
use crate::table::DockerTable;

#[derive(Subcommand)]
pub enum TerminalCommand {
    /// Terminal snapshot management
    Snapshot {
        #[command(subcommand)]
        command: SnapshotCommand,
    },
}

#[derive(Subcommand)]
pub enum SnapshotCommand {
    /// Save current terminal state
    Save {
        /// Pane UUID
        #[arg(value_name = "PUUID")]
        pane: String,

        /// Snapshot name (auto-generated if not provided)
        #[arg(long)]
        name: Option<String>,
    },

    /// List snapshots for a workspace
    Ls {
        /// Workspace UUID
        #[arg(long)]
        workspace: String,

        /// Filter by pane UUID
        #[arg(long)]
        pane: Option<String>,
    },

    /// Restore snapshot to a pane
    Restore {
        /// Snapshot UUID
        #[arg(value_name = "SNAPSHOT_UUID")]
        snapshot: String,

        /// Target pane UUID
        #[arg(long)]
        pane: String,
    },

    /// Delete a snapshot
    Delete {
        /// Snapshot UUID
        #[arg(value_name = "SNAPSHOT_UUID")]
        snapshot: String,
    },

    /// Show snapshot details
    Info {
        /// Snapshot UUID
        #[arg(value_name = "SNAPSHOT_UUID")]
        snapshot: String,
    },
}

pub async fn run(cmd: TerminalCommand, client: &mut GrpcClient, json: bool) -> anyhow::Result<()> {
    match cmd {
        TerminalCommand::Snapshot { command } => run_snapshot(command, client, json).await,
    }
}

async fn run_snapshot(cmd: SnapshotCommand, client: &mut GrpcClient, json: bool) -> anyhow::Result<()> {
    match cmd {
        SnapshotCommand::Save { pane, name } => {
            let snapshot = client
                .save_terminal_snapshot(&pane, name.as_deref())
                .await?;

            if json {
                let created_at_dt = chrono::DateTime::from_timestamp(snapshot.created_at, 0)
                    .map(|dt| dt.to_rfc3339())
                    .unwrap_or_default();
                println!("{}", serde_json::to_string(&serde_json::json!({
                    "uuid": snapshot.uuid,
                    "name": snapshot.name,
                    "pane_uuid": snapshot.pane_uuid,
                    "workspace_uuid": snapshot.workspace_uuid,
                    "cols": snapshot.cols,
                    "rows": snapshot.rows,
                    "cursor_row": snapshot.cursor_row,
                    "cursor_col": snapshot.cursor_col,
                    "cursor_visible": snapshot.cursor_visible,
                    "created_at": created_at_dt,
                }))?);
                return Ok(());
            }

            println!(
                "{} Snapshot '{}' saved",
                "✓".green().bold(),
                snapshot.name.cyan()
            );
            println!("  UUID: {}", snapshot.uuid.dimmed());
            println!("  Pane: {}", snapshot.pane_uuid);
            println!("  Size: {}x{}", snapshot.cols, snapshot.rows);
            println!("  Cursor: ({}, {})", snapshot.cursor_row, snapshot.cursor_col);
        }

        SnapshotCommand::Ls { workspace, pane } => {
            let snapshots = client
                .list_terminal_snapshots(&workspace, pane.as_deref())
                .await?;

            if json {
                let items: Vec<serde_json::Value> = snapshots
                    .iter()
                    .map(|s| {
                        let created_at_dt = chrono::DateTime::from_timestamp(s.created_at, 0)
                            .map(|dt| dt.to_rfc3339())
                            .unwrap_or_default();
                        serde_json::json!({
                            "id": s.uuid,
                            "name": s.name,
                            "pane_id": s.pane_uuid,
                            "cols": s.cols,
                            "rows": s.rows,
                            "cursor_row": s.cursor_row,
                            "cursor_col": s.cursor_col,
                            "created_at": created_at_dt,
                        })
                    })
                    .collect();
                println!("{}", serde_json::to_string(&items)?);
                return Ok(());
            }

            if snapshots.is_empty() {
                println!("{}", "No snapshots found.".dimmed());
                return Ok(());
            }

            let mut table = DockerTable::new(vec!["ID", "NAME", "PANE", "SIZE", "CREATED"]);
                for s in &snapshots {
                    let created_at_dt = chrono::DateTime::from_timestamp(s.created_at, 0)
                        .map(|dt| dt.format("%Y-%m-%d %H:%M:%S").to_string())
                        .unwrap_or_default();
                    table.add_row(vec![
                        s.uuid.clone(),
                        s.name.clone(),
                        s.pane_uuid.clone(),
                        format!("{}x{}", s.cols, s.rows),
                        created_at_dt,
                    ]);
                }
                table.print();
        }

        SnapshotCommand::Restore { snapshot, pane } => {
            let response = client
                .inject_terminal_snapshot(&snapshot, &pane)
                .await?;

            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({
                    "ok": true,
                    "screen_data_len": response.screen_data.len(),
                    "scrollback_data_len": response.scrollback_data.len(),
                    "cursor_row": response.cursor_row,
                    "cursor_col": response.cursor_col,
                    "cols": response.cols,
                    "rows": response.rows,
                }))?);
                return Ok(());
            }

            println!(
                "{} Snapshot restored to pane {}",
                "✓".green().bold(),
                pane.cyan()
            );
            println!("  Screen data: {} bytes", response.screen_data.len());
            println!("  Scrollback data: {} bytes", response.scrollback_data.len());
            println!("  Size: {}x{}", response.cols, response.rows);
            println!("  Cursor: ({}, {})", response.cursor_row, response.cursor_col);
        }

        SnapshotCommand::Delete { snapshot } => {
            client.delete_terminal_snapshot(&snapshot).await?;

            if json {
                println!("{}", serde_json::to_string(&serde_json::json!({"ok": true}))?);
                return Ok(());
            }

            println!("{} Snapshot deleted", "✓".green().bold());
        }

        SnapshotCommand::Info { snapshot } => {
            // For info, we list snapshots and find the one with matching UUID
            // This is a workaround since we don't have a get_snapshot RPC
            // In a real implementation, you'd add a GetTerminalSnapshot RPC
            println!("Snapshot UUID: {}", snapshot);
            println!("Note: Use 'list' command to see snapshot details");
        }
    }

    Ok(())
}
