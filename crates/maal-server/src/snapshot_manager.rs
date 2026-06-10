use std::collections::HashMap;
use std::sync::Arc;
use tokio::sync::Mutex;
use vt100::Parser;

use crate::db;

pub struct SnapshotManager {
    parsers: HashMap<String, Parser>,
}

#[derive(Debug, Clone)]
pub struct TerminalSnapshotData {
    pub screen_content: String,
    pub cursor_row: u16,
    pub cursor_col: u16,
    pub cols: u16,
    pub rows: u16,
}

impl SnapshotManager {
    pub fn new() -> Self {
        Self {
            parsers: HashMap::new(),
        }
    }

    pub fn create_parser(&mut self, pane_uuid: &str, cols: u16, rows: u16) {
        let parser = Parser::new(rows, cols, 5000);
        self.parsers.insert(pane_uuid.to_string(), parser);
    }

    pub fn feed_output(&mut self, pane_uuid: &str, data: &[u8]) {
        if let Some(parser) = self.parsers.get_mut(pane_uuid) {
            parser.process(data);
        }
    }

    pub fn get_snapshot(&self, pane_uuid: &str) -> Option<TerminalSnapshotData> {
        let parser = self.parsers.get(pane_uuid)?;
        let screen = parser.screen();

        let (row, col) = screen.cursor_position();
        let (rows, cols) = screen.size();

        Some(TerminalSnapshotData {
            screen_content: screen.contents(),
            cursor_row: row,
            cursor_col: col,
            cols,
            rows,
        })
    }

    pub fn remove_parser(&mut self, pane_uuid: &str) {
        self.parsers.remove(pane_uuid);
    }
}

pub struct AutoSaveManager {
    interval_secs: u64,
    max_snapshots_per_pane: u32,
}

impl AutoSaveManager {
    pub fn new(interval_secs: u64, max_snapshots_per_pane: u32) -> Self {
        Self {
            interval_secs,
            max_snapshots_per_pane,
        }
    }

    pub fn interval(&self) -> std::time::Duration {
        std::time::Duration::from_secs(self.interval_secs)
    }

    pub fn max_snapshots(&self) -> u32 {
        self.max_snapshots_per_pane
    }

    pub async fn save_snapshot(
        &self,
        pane_uuid: &str,
        workspace_uuid: &str,
        name: Option<String>,
        snapshot_manager: &Arc<Mutex<SnapshotManager>>,
        db: &Arc<Mutex<db::Database>>,
    ) -> anyhow::Result<db::TerminalSnapshot> {
        let snapshot_data = {
            let mgr = snapshot_manager.lock().await;
            mgr.get_snapshot(pane_uuid)
                .ok_or_else(|| anyhow::anyhow!("no snapshot data for pane {}", pane_uuid))?
        };

        let now = chrono::Utc::now();
        let name = name.unwrap_or_else(|| format!("snapshot-{}", now.format("%Y%m%d-%H%M%S")));

        let compressed_screen = zstd::encode_all(snapshot_data.screen_content.as_bytes(), 3)?;
        let empty_scrollback: &[u8] = b"";
        let compressed_scrollback = zstd::encode_all(empty_scrollback, 3)?;

        let db_lock = db.lock().await;
        let snapshot = db_lock
            .save_terminal_snapshot(
                pane_uuid,
                workspace_uuid,
                &name,
                &compressed_screen,
                &compressed_scrollback,
                snapshot_data.cursor_row,
                snapshot_data.cursor_col,
                true,
                snapshot_data.cols,
                snapshot_data.rows,
                None,
                &HashMap::new(),
            )
            .await?;

        // Enforce limit
        let count = db_lock.count_snapshots_for_pane(pane_uuid).await?;
        if count > self.max_snapshots_per_pane {
            let to_delete = count - self.max_snapshots_per_pane;
            db_lock.delete_oldest_snapshots(pane_uuid, to_delete).await?;
        }

        Ok(snapshot)
    }

    pub async fn save_all_active_panes(
        &self,
        snapshot_manager: &Arc<Mutex<SnapshotManager>>,
        db: &Arc<Mutex<db::Database>>,
    ) {
        let panes = {
            let mgr = snapshot_manager.lock().await;
            mgr.parsers.keys().cloned().collect::<Vec<_>>()
        };

        for pane_uuid in panes {
            let pane_info = {
                let db_lock = db.lock().await;
                match db_lock.get_pane(&pane_uuid).await {
                    Ok(Some(p)) => {
                        let ws_uuid = p.workspace_uuid.clone();
                        Some((ws_uuid, p))
                    }
                    _ => None,
                }
            };

            if let Some((workspace_uuid, _)) = pane_info {
                if let Err(e) = self
                    .save_snapshot(&pane_uuid, &workspace_uuid, None, snapshot_manager, db)
                    .await
                {
                    tracing::warn!("auto-save failed for pane {}: {}", pane_uuid, e);
                }
            }
        }
    }
}
