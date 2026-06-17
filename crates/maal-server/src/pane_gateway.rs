use std::collections::HashMap;
use std::sync::Arc;

use tokio::sync::broadcast;

use maal_common::pane_addon::{CommandAddon, PaneAddon, PaneDb, PaneHandle};

pub struct PaneGateway {
    addons: Vec<Box<dyn PaneAddon>>,
    kind_to_addon: HashMap<String, usize>,
    command_addons: Vec<Arc<dyn CommandAddon>>,
    kind_to_command: HashMap<String, usize>,
    shutdown_tx: broadcast::Sender<()>,
}

impl PaneGateway {
    pub fn new() -> (Self, broadcast::Receiver<()>) {
        let (shutdown_tx, shutdown_rx) = broadcast::channel(1);
        (
            Self {
                addons: Vec::new(),
                kind_to_addon: HashMap::new(),
                command_addons: Vec::new(),
                kind_to_command: HashMap::new(),
                shutdown_tx,
            },
            shutdown_rx,
        )
    }

    pub fn register(&mut self, addon: Box<dyn PaneAddon>) {
        let idx = self.addons.len();
        let kinds = addon.pane_kinds();
        self.addons.push(addon);
        for kind in kinds {
            self.kind_to_addon.insert(kind, idx);
        }
    }

    pub fn register_command(&mut self, addon: Arc<dyn CommandAddon>) {
        let idx = self.command_addons.len();
        let kinds = addon.pane_kinds();
        self.command_addons.push(addon);
        for kind in kinds {
            self.kind_to_command.insert(kind, idx);
        }
    }

    fn addon_for_kind(&self, kind: &str) -> Result<&dyn PaneAddon, String> {
        let idx = self
            .kind_to_addon
            .get(kind)
            .ok_or_else(|| format!("no addon registered for pane kind '{}'", kind))?;
        Ok(self.addons[*idx].as_ref())
    }

    fn command_addon_for_kind(&self, kind: &str) -> Result<Arc<dyn CommandAddon>, String> {
        let idx = self
            .kind_to_command
            .get(kind)
            .ok_or_else(|| format!("no command addon registered for pane kind '{}'", kind))?;
        Ok(self.command_addons[*idx].clone())
    }

    // ── High-level pane lifecycle ────────────────────────────────────────

    /// Initialize a pane: spawn or attach. Addons handle their own internals
    /// (scrollback buffers, PTY, etc.). Returns handle + scrollback history.
    pub async fn init_pane(
        &self,
        pane_id: i32,
        kind: &str,
        db: &(dyn PaneDb + Send + Sync),
    ) -> Result<(PaneHandle, Vec<u8>), String> {
        let existing = self.has_pane(kind, 0, pane_id).await;

        if existing {
            tracing::info!("Reattaching to existing pane {}", pane_id);
            let h = self.attach_pane(kind, 0, pane_id).await?;

            // Ask the addon for scrollback history via command
            let scrollback = match self
                .execute_command(
                    kind,
                    "get-scrollback-history",
                    serde_json::Value::Null,
                    Some(pane_id),
                )
                .await
            {
                Ok(val) => {
                    if val.is_null() {
                        Vec::new()
                    } else if let Some(encoded) = val.get("content").and_then(|v| v.as_str()) {
                        use base64::Engine;
                        base64::engine::general_purpose::STANDARD
                            .decode(encoded)
                            .unwrap_or_default()
                    } else {
                        Vec::new()
                    }
                }
                Err(_) => Vec::new(),
            };

            // Fall back to persisted scrollback if in-memory is empty
            let scrollback = if scrollback.is_empty() {
                db.load_pane_data(pane_id, "scrollback")
                    .await
                    .unwrap_or(None)
                    .unwrap_or_default()
            } else {
                scrollback
            };

            return Ok((h, scrollback));
        }

        tracing::info!("Spawning new pane {}", pane_id);

        // Load persisted CWD from DB
        let effective_cwd = db
            .get_pane_cwd(pane_id)
            .await
            .unwrap_or(None)
            .or_else(|| dirs::home_dir().map(|p| p.to_string_lossy().into_owned()));

        // Load persisted scrollback from DB
        let persisted_scrollback = db
            .load_pane_data(pane_id, "scrollback")
            .await
            .unwrap_or(None)
            .unwrap_or_default();

        let env_vars = HashMap::new();
        let cols = 80u16;
        let rows = 24u16;

        let h = self
            .spawn_pane(
                kind,
                pane_id,
                effective_cwd.as_deref(),
                cols,
                rows,
                &env_vars,
            )
            .await?;

        Ok((h, persisted_scrollback))
    }

    /// Delete a pane: let the addon handle its own cleanup, then clear DB.
    pub async fn delete_pane(&self, pane_id: i32, db: &(dyn PaneDb + Send + Sync)) {
        // Let each addon clean up its own resources
        let kinds: Vec<String> = self.kind_to_addon.keys().cloned().collect();
        for kind in &kinds {
            let _ = self.kill_pane(kind, 0, pane_id).await;
        }
        // Generic DB cleanup
        if let Err(e) = db.clear_pane_data(pane_id, "scrollback").await {
            tracing::warn!("Failed to clear scrollback for {}: {}", pane_id, e);
        }
    }

    /// Shutdown: signal all addons to flush their state.
    pub async fn on_shutdown(&self) {
        let _ = self.shutdown_tx.send(());
        // Give addons a moment to flush
        tokio::time::sleep(std::time::Duration::from_millis(200)).await;
    }

    // ── Delegate to addons ──────────────────────────────────────────────

    pub async fn spawn_pane(
        &self,
        kind: &str,
        pane_id: i32,
        cwd: Option<&str>,
        cols: u16,
        rows: u16,
        env_vars: &HashMap<String, String>,
    ) -> Result<PaneHandle, String> {
        if self.kind_to_addon.contains_key(kind) {
            let addon = self.addon_for_kind(kind)?;
            addon.spawn_pane(pane_id, cwd, cols, rows, env_vars).await
        } else if self.kind_to_command.contains_key(kind) {
            let (tx, _rx) = tokio::sync::broadcast::channel(1);
            Ok(PaneHandle {
                pane_id,
                output_tx: tx,
            })
        } else {
            Err(format!("no addon registered for pane kind '{}'", kind))
        }
    }

    pub async fn attach_pane(
        &self,
        kind: &str,
        session_id: i32,
        pane_id: i32,
    ) -> Result<PaneHandle, String> {
        if self.kind_to_addon.contains_key(kind) {
            let addon = self.addon_for_kind(kind)?;
            addon.attach_pane(session_id, pane_id).await
        } else if self.kind_to_command.contains_key(kind) {
            let (tx, _rx) = tokio::sync::broadcast::channel(1);
            Ok(PaneHandle {
                pane_id,
                output_tx: tx,
            })
        } else {
            Err(format!("no addon registered for pane kind '{}'", kind))
        }
    }

    pub async fn kill_pane(&self, kind: &str, session_id: i32, pane_id: i32) {
        if let Ok(addon) = self.addon_for_kind(kind) {
            addon.kill_pane(session_id, pane_id).await;
        }
    }

    pub async fn resize_pane(
        &self,
        kind: &str,
        session_id: i32,
        pane_id: i32,
        cols: u16,
        rows: u16,
        width_px: u16,
        height_px: u16,
    ) -> Result<(), String> {
        if self.kind_to_addon.contains_key(kind) {
            let addon = self.addon_for_kind(kind)?;
            addon
                .resize_pane(session_id, pane_id, cols, rows, width_px, height_px)
                .await
        } else {
            Ok(())
        }
    }

    pub async fn write_input(&self, kind: &str, pane_id: i32, data: &[u8]) -> Result<(), String> {
        if self.kind_to_addon.contains_key(kind) {
            let addon = self.addon_for_kind(kind)?;
            addon.write_input(pane_id, data).await
        } else {
            Ok(())
        }
    }

    pub async fn has_pane(&self, kind: &str, session_id: i32, pane_id: i32) -> bool {
        let idx = match self.kind_to_addon.get(kind) {
            Some(i) => *i,
            None => return false,
        };
        self.addons[idx].has_pane(session_id, pane_id).await
    }

    pub async fn detach_pane(&self, kind: &str, session_id: i32, pane_id: i32) {
        if let Ok(addon) = self.addon_for_kind(kind) {
            addon.detach_pane(session_id, pane_id).await;
        }
    }

    pub async fn execute_command(
        &self,
        kind: &str,
        command: &str,
        params: serde_json::Value,
        pane_id: Option<i32>,
    ) -> Result<serde_json::Value, String> {
        let addon = self.command_addon_for_kind(kind)?;
        let result = addon.execute_command(command, params, pane_id).await;
        serde_json::to_value(result).map_err(|e| e.to_string())
    }

    pub fn list_addon_names(&self) -> Vec<&str> {
        self.addons.iter().map(|a| a.name()).collect()
    }

    pub fn list_command_addon_names(&self) -> Vec<&str> {
        self.command_addons.iter().map(|a| a.name()).collect()
    }

    pub fn get_command_addon_info(&self) -> Vec<(&str, Vec<String>)> {
        self.command_addons
            .iter()
            .map(|a| (a.name(), a.commands().into_iter().map(|c| c.name).collect()))
            .collect()
    }
}
