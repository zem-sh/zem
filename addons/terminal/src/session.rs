use std::collections::HashMap;
use std::sync::Arc;

use tokio::sync::mpsc;
use tokio::sync::Mutex;

use zem_addon_sdk::AddonContext;
use zem_addon_sdk::OutputEvent;

use crate::osc::Osc1337Event;
use crate::pty::{self, PtySession};

pub const DEFAULT_SCROLLBACK_SIZE: usize = 10 * 1024 * 1024;

pub struct SessionManager {
    sessions: Arc<Mutex<HashMap<i32, PtySession>>>,
    ctx: Arc<Mutex<AddonContext>>,
    settings: Arc<Mutex<serde_json::Value>>,
}

impl Clone for SessionManager {
    fn clone(&self) -> Self {
        Self {
            sessions: Arc::clone(&self.sessions),
            ctx: Arc::clone(&self.ctx),
            settings: Arc::clone(&self.settings),
        }
    }
}

impl SessionManager {
    pub fn new(ctx: AddonContext) -> Self {
        Self {
            sessions: Arc::new(Mutex::new(HashMap::new())),
            ctx: Arc::new(Mutex::new(ctx)),
            settings: Arc::new(Mutex::new(serde_json::Value::Object(serde_json::Map::new()))),
        }
    }

    pub async fn load_settings(&self) {
        let ctx = self.ctx.lock().await;
        if let Ok(settings) = ctx.get_settings().await {
            let mut s = self.settings.lock().await;
            *s = settings;
        }
    }

    pub fn get_scrollback_size(&self) -> usize {
        let settings = self.settings.blocking_lock();
        settings.get("max_scrollback_size")
            .and_then(|v| v.as_u64())
            .map(|v| (v * 1024 * 1024) as usize)
            .unwrap_or(DEFAULT_SCROLLBACK_SIZE)
    }

    pub fn is_pinned(&self) -> bool {
        let settings = self.settings.blocking_lock();
        settings.get("pinned")
            .and_then(|v| v.as_bool())
            .unwrap_or(false)
    }

    pub fn sessions(&self) -> Arc<Mutex<HashMap<i32, PtySession>>> {
        self.sessions.clone()
    }

    pub fn ctx(&self) -> Arc<Mutex<AddonContext>> {
        self.ctx.clone()
    }

    pub async fn create(&self, pane_id: i32, cwd: &str, command: Option<&str>, args: &[String]) -> Result<(), String> {
        // Stop old session if any (don't save scrollback to DB — it's per-pane)
        {
            let mut sessions = self.sessions.lock().await;
            if let Some(mut old) = sessions.remove(&pane_id) {
                tracing::info!("pane {} - stopping existing session", pane_id);
                old.stop();
                drop(old.writer);
                drop(old.child);
            }
        }

        let scrollback_size = self.get_scrollback_size();

        // Create new PTY
        let mut parts = pty::open_pty(pane_id, cwd, command, args)?;
        let reader = std::mem::replace(&mut parts.reader, Box::new(std::io::empty()));
        let session = PtySession::new(pane_id, cwd, parts, scrollback_size);

        // Set up channels for background tasks
        let (_cwd_tx, cwd_rx) = mpsc::channel::<String>(4);
        let (_status_tx, status_rx) = mpsc::channel::<Osc1337Event>(16);

        // Spawn CWD watcher
        let ctx_cwd = self.ctx.clone();
        let pane_id_cwd = pane_id;
        tokio::spawn(async move {
            Self::watch_cwd(ctx_cwd, pane_id_cwd, cwd_rx).await;
        });

        // Spawn status watcher
        let ctx_status = self.ctx.clone();
        let pane_id_status = pane_id;
        tokio::spawn(async move {
            Self::watch_status(ctx_status, pane_id_status, status_rx).await;
        });

        // Spawn reader thread
        pty::spawn_reader(
            pane_id,
            reader,
            session.output_tx.clone(),
            session.reader_running.clone(),
            session.scrollback.clone(),
            session.cwd.clone(),
            _cwd_tx,
            _status_tx,
        );

        // Store session
        self.sessions.lock().await.insert(pane_id, session);
        tracing::info!("created PTY session for pane {}", pane_id);

        Ok(())
    }

    pub async fn attach(&self, pane_id: i32) {
        let mut sessions = self.sessions.lock().await;
        if let Some(session) = sessions.get_mut(&pane_id) {
            tracing::info!("pane {} - reusing existing session", pane_id);
            session
                .reader_running
                .store(true, std::sync::atomic::Ordering::Relaxed);
        } else {
            tracing::warn!("pane {} - no session found", pane_id);
        }
    }

    pub async fn destroy(&self, pane_id: i32, reason: &str) {
        tracing::info!("on_destroy pane {} ({})", pane_id, reason);
        let mut sessions = self.sessions.lock().await;
        if let Some(mut session) = sessions.remove(&pane_id) {
            session.stop();
            drop(session.writer);
            drop(session.child);
        }
    }

    pub async fn subscribe(
        &self,
        pane_id: i32,
    ) -> Result<mpsc::Receiver<OutputEvent>, String> {
        let sessions = self.sessions.lock().await;
        if let Some(session) = sessions.get(&pane_id) {
            let scrollback = Arc::clone(&session.scrollback);
            let output_tx = session.output_tx.clone();
            drop(sessions);

            let scrollback_data = scrollback.lock().await.get_all();
            let mut rx = output_tx.subscribe();

            let (output_tx, output_rx) = mpsc::channel(256);
            if !scrollback_data.is_empty() {
                let _ = output_tx
                    .send(OutputEvent {
                        data: scrollback_data,
                        exited: false,
                    })
                    .await;
            }
            tokio::spawn(async move {
                while let Ok(event) = rx.recv().await {
                    if output_tx.send(event).await.is_err() {
                        break;
                    }
                }
            });
            Ok(output_rx)
        } else {
            drop(sessions);
            let (_output_tx, output_rx) = mpsc::channel(256);
            Ok(output_rx)
        }
    }

    pub async fn write_input(&self, pane_id: i32, data: &[u8]) {
        let mut sessions = self.sessions.lock().await;
        if let Some(session) = sessions.get_mut(&pane_id) {
            session.write_input(data);
        } else {
            tracing::warn!("no session found for pane {} to write input", pane_id);
        }
    }

    async fn watch_cwd(
        ctx: Arc<Mutex<AddonContext>>,
        pane_id: i32,
        mut rx: mpsc::Receiver<String>,
    ) {
        while let Some(new_cwd) = rx.recv().await {
            let mut ctx = ctx.lock().await;
            if let Err(e) = ctx.set_cwd(&new_cwd).await {
                tracing::warn!("Failed to save CWD for pane {}: {}", pane_id, e);
            }
        }
    }

    async fn watch_status(
        ctx: Arc<Mutex<AddonContext>>,
        pane_id: i32,
        mut rx: mpsc::Receiver<Osc1337Event>,
    ) {
        let mut last_cmd = String::new();
        while let Some(event) = rx.recv().await {
            let mut ctx = ctx.lock().await;
            ctx.set_pane_id(pane_id);
            match event {
                Osc1337Event::CmdText(text) => {
                    last_cmd = text;
                }
                Osc1337Event::CmdStart => {
                    let _ = ctx.set_status("running").await;
                    let extra =
                        serde_json::json!({"last_command": last_cmd, "running": true});
                    let _ = ctx.set_extra(&extra).await;
                }
                Osc1337Event::CmdEnd(exit_code) => {
                    let status = if exit_code == 0 { "idle" } else { "error" };
                    let _ = ctx.set_status(status).await;
                    let extra = serde_json::json!({
                        "last_command": last_cmd,
                        "running": false,
                        "exit_code": exit_code
                    });
                    let _ = ctx.set_extra(&extra).await;
                }
            }
        }
    }
}
