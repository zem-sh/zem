use std::collections::HashMap;
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use tokio::sync::{broadcast, Mutex};

use maal_common::pane_addon::{CommandDef, CommandResult, PaneAddon, PaneDb, PaneHandle};

use crate::ffi::OutputCallbacks;
use crate::pty_mux::PtyMux;
use crate::scrollback::ScrollbackManager;
use crate::scrollback_persister;

// ── Terminal-specific message types (JSON) ──────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type")]
pub enum TerminalInput {
    #[serde(rename = "init")]
    Init { cwd: Option<String> },
    #[serde(rename = "input")]
    Input { data: Vec<u8> },
    #[serde(rename = "resize")]
    Resize {
        cols: u16,
        rows: u16,
        width_px: u16,
        height_px: u16,
    },
    #[serde(rename = "focus")]
    Focus,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type")]
pub enum TerminalOutput {
    #[serde(rename = "output")]
    Output { data: Vec<u8> },
    #[serde(rename = "status")]
    Status { shell: String },
    #[serde(rename = "exit")]
    Exit { code: i32 },
    #[serde(rename = "error")]
    Error { message: String },
}

struct TerminalInner {
    pty_mux: Arc<Mutex<PtyMux>>,
    scrollback: Arc<Mutex<ScrollbackManager>>,
    db: Arc<dyn PaneDb>,
    output_callbacks: Option<OutputCallbacks>,
}

pub struct TerminalPaneAddon(Arc<TerminalInner>);

impl TerminalPaneAddon {
    pub async fn new(
        db: Arc<dyn PaneDb>,
        mut shutdown_rx: broadcast::Receiver<()>,
        output_callbacks: Option<OutputCallbacks>,
    ) -> Self {
        let scrollback = Arc::new(Mutex::new(ScrollbackManager::new()));
        let pty_mux = Arc::new(Mutex::new(PtyMux::new()));

        let _persister_handle =
            scrollback_persister::spawn_persister(scrollback.clone(), db.clone()).await;

        let inner = Arc::new(TerminalInner {
            pty_mux,
            scrollback,
            db,
            output_callbacks,
        });

        let sb = inner.scrollback.clone();
        let db_clone = inner.db.clone();
        tokio::spawn(async move {
            let _ = shutdown_rx.recv().await;
            tracing::info!("TerminalAddon: flushing scrollback...");
            scrollback_persister::flush_now(&sb, &*db_clone).await;
        });

        Self(inner)
    }

    async fn kill_pane_and_cleanup(&self, session_id: i32, pane_id: i32) {
        {
            let mut mux = self.0.pty_mux.lock().await;
            mux.kill_pane(session_id, pane_id);
        }
        {
            let mut mgr = self.0.scrollback.lock().await;
            mgr.remove_buffer(pane_id);
        }
    }
}

#[async_trait::async_trait]
impl PaneAddon for TerminalPaneAddon {
    fn name(&self) -> &str {
        "terminal"
    }

    fn kind(&self) -> &str {
        "pane"
    }

    fn pane_kinds(&self) -> Vec<String> {
        vec!["terminal".to_string()]
    }

    fn commands(&self) -> Vec<CommandDef> {
        vec![
            CommandDef {
                name: "get-scrollback-history".to_string(),
                description: "Get in-memory scrollback for a pane".to_string(),
            },
            CommandDef {
                name: "get-initial-data".to_string(),
                description: "Get persisted scrollback from DB on reattach".to_string(),
            },
        ]
    }

    async fn execute_command(
        &self,
        command: &str,
        _params: serde_json::Value,
        pane_id: Option<i32>,
    ) -> CommandResult {
        match command {
            "get-scrollback-history" => {
                let pid = match pane_id {
                    Some(id) => id,
                    None => return CommandResult::err("pane_id required"),
                };
                let data = match self.0.scrollback.try_lock() {
                    Ok(mgr) => mgr.get_history(pid),
                    Err(_) => Vec::new(),
                };
                if data.is_empty() {
                    CommandResult::ok(serde_json::Value::Null)
                } else {
                    use base64::Engine;
                    let encoded = base64::engine::general_purpose::STANDARD.encode(&data);
                    CommandResult::ok(serde_json::json!({
                        "content": encoded,
                        "size": data.len(),
                    }))
                }
            }
            "get-initial-data" => {
                let pid = match pane_id {
                    Some(id) => id,
                    None => return CommandResult::err("pane_id required"),
                };
                match self.0.db.load_pane_data(pid, "scrollback").await {
                    Ok(Some(data)) if !data.is_empty() => {
                        use base64::Engine;
                        let encoded = base64::engine::general_purpose::STANDARD.encode(&data);
                        CommandResult::ok(serde_json::json!({
                            "content": encoded,
                            "size": data.len(),
                        }))
                    }
                    _ => CommandResult::ok(serde_json::Value::Null),
                }
            }
            _ => CommandResult::err(format!("unknown command: {command}")),
        }
    }

    async fn spawn_pane(
        &self,
        pane_id: i32,
        cwd: Option<&str>,
        cols: u16,
        rows: u16,
        env_vars: &HashMap<String, String>,
    ) -> Result<PaneHandle, String> {
        {
            let mut mgr = self.0.scrollback.lock().await;
            mgr.create_buffer(pane_id);
        }

        let handle = {
            let mut mux = self.0.pty_mux.lock().await;
            mux.spawn_pane(
                0,
                pane_id,
                cwd,
                cols,
                rows,
                env_vars,
                self.0.scrollback.clone(),
                self.0.db.clone(),
                self.0.output_callbacks.clone(),
            )?
        };

        Ok(PaneHandle {
            pane_id,
            output_tx: handle.output_tx,
            output_rx: None,
        })
    }

    async fn attach_pane(&self, session_id: i32, pane_id: i32) -> Result<PaneHandle, String> {
        let handle = {
            let mut mux = self.0.pty_mux.lock().await;
            mux.attach_pane(session_id, pane_id)?
        };

        Ok(PaneHandle {
            pane_id,
            output_tx: handle.output_tx,
            output_rx: None,
        })
    }

    async fn kill_pane(&self, session_id: i32, pane_id: i32) {
        self.kill_pane_and_cleanup(session_id, pane_id).await;
    }

    async fn resize_pane(
        &self,
        session_id: i32,
        pane_id: i32,
        cols: u16,
        rows: u16,
        width_px: u16,
        height_px: u16,
    ) -> Result<(), String> {
        let mut mux = self.0.pty_mux.lock().await;
        mux.resize_pane(session_id, pane_id, cols, rows, width_px, height_px)
    }

    async fn write_input(&self, pane_id: i32, data: &[u8]) -> Result<(), String> {
        let mux = self.0.pty_mux.lock().await;
        mux.write_input(0, pane_id, data)
    }

    async fn has_pane(&self, session_id: i32, pane_id: i32) -> bool {
        let mux = self.0.pty_mux.lock().await;
        mux.has_pane(session_id, pane_id)
    }

    async fn detach_pane(&self, session_id: i32, pane_id: i32) {
        let mut mux = self.0.pty_mux.lock().await;
        mux.detach_pane(session_id, pane_id);
    }
}
