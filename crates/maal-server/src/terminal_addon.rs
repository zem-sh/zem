use std::collections::HashMap;
use std::sync::Arc;

use tokio::sync::Mutex;

use maal_common::pane_addon::{PaneAddon, PaneHandle};

use crate::pty_mux::PtyMux;
use crate::scrollback::ScrollbackManager;

pub struct TerminalAddon {
    pty_mux: Arc<Mutex<PtyMux>>,
    scrollback: Arc<Mutex<ScrollbackManager>>,
    db: Arc<Mutex<crate::db::Database>>,
}

impl TerminalAddon {
    pub fn new(
        pty_mux: Arc<Mutex<PtyMux>>,
        scrollback: Arc<Mutex<ScrollbackManager>>,
        db: Arc<Mutex<crate::db::Database>>,
    ) -> Self {
        Self {
            pty_mux,
            scrollback,
            db,
        }
    }

    pub fn pty_mux(&self) -> &Arc<Mutex<PtyMux>> {
        &self.pty_mux
    }

    pub fn scrollback(&self) -> &Arc<Mutex<ScrollbackManager>> {
        &self.scrollback
    }
}

#[async_trait::async_trait]
impl PaneAddon for TerminalAddon {
    fn name(&self) -> &str {
        "terminal"
    }

    fn pane_kinds(&self) -> Vec<String> {
        vec!["terminal".to_string()]
    }

    async fn spawn_pane(
        &self,
        pane_id: i32,
        cwd: Option<&str>,
        cols: u16,
        rows: u16,
        env_vars: &HashMap<String, String>,
    ) -> Result<PaneHandle, String> {
        // Create scrollback buffer
        {
            let mut mgr = self.scrollback.lock().await;
            mgr.create_buffer(pane_id);
        }

        // Spawn PTY through PtyMux (which now emits PaneOutputEvent directly)
        let handle = {
            let mut mux = self.pty_mux.lock().await;
            mux.spawn_pane(
                0,
                pane_id,
                cwd,
                cols,
                rows,
                env_vars,
                self.scrollback.clone(),
                self.db.clone(),
            )?
        };

        Ok(PaneHandle {
            pane_id,
            output_tx: handle.output_tx,
        })
    }

    async fn attach_pane(
        &self,
        session_id: i32,
        pane_id: i32,
    ) -> Result<PaneHandle, String> {
        let handle = {
            let mut mux = self.pty_mux.lock().await;
            mux.attach_pane(session_id, pane_id)?
        };

        Ok(PaneHandle {
            pane_id,
            output_tx: handle.output_tx,
        })
    }

    async fn kill_pane(&self, session_id: i32, pane_id: i32) {
        let mut mux = self.pty_mux.lock().await;
        mux.kill_pane(session_id, pane_id);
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
        let mut mux = self.pty_mux.lock().await;
        mux.resize_pane(session_id, pane_id, cols, rows, width_px, height_px)
    }

    async fn write_input(&self, pane_id: i32, data: &[u8]) -> Result<(), String> {
        let mux = self.pty_mux.lock().await;
        mux.write_input(0, pane_id, data)
    }

    fn get_scrollback(&self, pane_id: i32) -> Vec<u8> {
        // This is sync because it's called from non-async contexts
        // Use try_lock or block_in_place if needed
        match self.scrollback.try_lock() {
            Ok(mgr) => mgr.get_history(pane_id),
            Err(_) => Vec::new(),
        }
    }

    async fn has_pane(&self, session_id: i32, pane_id: i32) -> bool {
        let mux = self.pty_mux.lock().await;
        mux.has_pane(session_id, pane_id)
    }

    async fn detach_pane(&self, session_id: i32, pane_id: i32) {
        let mut mux = self.pty_mux.lock().await;
        mux.detach_pane(session_id, pane_id);
    }
}
