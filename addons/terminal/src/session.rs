use std::collections::HashMap;
use std::sync::Arc;

use tokio::sync::mpsc;
use tokio::sync::Mutex;

use zem_addon_sdk::AddonContext;
use zem_addon_sdk::OutputEvent;

use crate::osc::Osc1337Event;
use crate::pty::{self, PtySession};

const DEFAULT_AUTOSAVE_INTERVAL_SECS: u64 = 10;

pub const DEFAULT_SCROLLBACK_SIZE: usize = 10 * 1024 * 1024;

pub struct SessionManager {
    sessions: Arc<Mutex<HashMap<i32, PtySession>>>,
    ctx: Arc<Mutex<AddonContext>>,
    settings: Arc<Mutex<serde_json::Value>>,
    create_lock: Arc<tokio::sync::Mutex<()>>,
}

impl Clone for SessionManager {
    fn clone(&self) -> Self {
        Self {
            sessions: Arc::clone(&self.sessions),
            ctx: Arc::clone(&self.ctx),
            settings: Arc::clone(&self.settings),
            create_lock: Arc::clone(&self.create_lock),
        }
    }
}

impl SessionManager {
    pub fn new(ctx: AddonContext) -> Self {
        Self {
            sessions: Arc::new(Mutex::new(HashMap::new())),
            ctx: Arc::new(Mutex::new(ctx)),
            settings: Arc::new(Mutex::new(serde_json::Value::Object(serde_json::Map::new()))),
            create_lock: Arc::new(tokio::sync::Mutex::new(())),
        }
    }

    pub async fn load_settings(&self) {
        let ctx = self.ctx.lock().await;
        if let Ok(settings) = ctx.get_settings().await {
            let mut s = self.settings.lock().await;
            *s = settings;
        }
    }

    pub async fn get_scrollback_size(&self) -> usize {
        let settings = self.settings.lock().await;
        settings.get("max_scrollback_size")
            .and_then(|v| v.as_u64())
            .map(|v| (v * 1024 * 1024) as usize)
            .unwrap_or(DEFAULT_SCROLLBACK_SIZE)
    }

    pub async fn get_autosave_interval(&self) -> std::time::Duration {
        let settings = self.settings.lock().await;
        let secs = settings.get("autosave_interval_seconds")
            .and_then(|v| v.as_u64())
            .unwrap_or(DEFAULT_AUTOSAVE_INTERVAL_SECS);
        std::time::Duration::from_secs(secs.clamp(1, 300))
    }

    pub fn sessions(&self) -> Arc<Mutex<HashMap<i32, PtySession>>> {
        self.sessions.clone()
    }

    pub async fn has_session(&self, pane_id: i32) -> bool {
        self.sessions.lock().await.contains_key(&pane_id)
    }

    pub fn ctx(&self) -> Arc<Mutex<AddonContext>> {
        self.ctx.clone()
    }

    pub async fn create(&self, pane_id: i32, cwd: &str, extra: &serde_json::Value) -> Result<(), String> {
        // Stop old session if any (save scrollback to DB first)
        {
            let mut sessions = self.sessions.lock().await;
            if let Some(mut old) = sessions.remove(&pane_id) {
                tracing::info!("pane {} - stopping existing session", pane_id);
                let scrollback_data = old.scrollback.lock().await.get_all();
                old.stop();
                self.save_scrollback_data(pane_id, scrollback_data).await;
            }
        }

        let scrollback_size = self.get_scrollback_size().await;

        // Create new PTY
        let launch = extra.get("launch").unwrap_or(&serde_json::Value::Null);
        let explicit_args: Vec<String> = launch.get("args")
            .and_then(|v| v.as_array())
            .map(|arr| arr.iter().filter_map(|v| v.as_str().map(|s| s.to_string())).collect())
            .unwrap_or_default();
        let (command, args) = match launch.get("command").and_then(|v| v.as_str()) {
            Some(raw) => {
                let mut parts = raw.split_whitespace();
                let prog = parts.next().unwrap_or_default();
                let mut split_args: Vec<String> = parts.map(|s| s.to_string()).collect();
                if !explicit_args.is_empty() {
                    split_args = explicit_args;
                }
                (if prog.is_empty() { None } else { Some(prog) }, split_args)
            }
            None => (None, explicit_args),
        };
        let mut parts = pty::open_pty(pane_id, cwd, command, &args)?;
        let reader = std::mem::replace(&mut parts.reader, Box::new(std::io::empty()));
        let session = PtySession::new(pane_id, cwd, parts, scrollback_size);

        // Load saved scrollback from DB and replay it into the new session's buffer
        let saved_scrollback = self.load_scrollback_from_db(pane_id).await;
        if !saved_scrollback.is_empty() {
            session.scrollback.lock().await.write(&saved_scrollback);
            tracing::info!("pane {} - loaded {} bytes of scrollback from DB", pane_id, saved_scrollback.len());
        }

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

        // Spawn periodic scrollback saver
        let save_interval = self.get_autosave_interval().await;
        self.spawn_scrollback_saver(pane_id, save_interval);

        // Store session
        self.sessions.lock().await.insert(pane_id, session);
        tracing::info!("created PTY session for pane {}", pane_id);

        // Type the last command as PTY input so it actually runs after reconnect
        if let Some(last_cmd) = extra.get("last_command").and_then(|v| v.as_str()) {
            if !last_cmd.is_empty() {
                if let Some(session) = self.sessions.lock().await.get_mut(&pane_id) {
                    let input = format!("{}\n", last_cmd);
                    session.write_input(input.as_bytes());
                    tracing::info!("typed last command for pane {}: {}", pane_id, last_cmd);
                }
            }
        }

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

    /// Reuse an existing session if present, otherwise create one. Serialized
    /// so concurrent attaches from multiple clients can't double-create.
    pub async fn create_or_attach(&self, pane_id: i32, cwd: &str, extra: &serde_json::Value) -> Result<(), String> {
        let _guard = self.create_lock.lock().await;
        {
            let mut sessions = self.sessions.lock().await;
            if let Some(session) = sessions.get_mut(&pane_id) {
                tracing::info!("pane {} - reusing existing session (concurrent attach)", pane_id);
                session
                    .reader_running
                    .store(true, std::sync::atomic::Ordering::Relaxed);
                return Ok(());
            }
        }
        self.create(pane_id, cwd, extra).await
    }

    pub async fn destroy(&self, pane_id: i32, reason: &str) {
        tracing::info!("on_destroy pane {} ({})", pane_id, reason);
        let mut sessions = self.sessions.lock().await;
        if let Some(mut session) = sessions.remove(&pane_id) {
            let scrollback_data = session.scrollback.lock().await.get_all();
            self.save_scrollback_data(pane_id, scrollback_data).await;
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

    pub async fn resize(&self, pane_id: i32, cols: u16, rows: u16, width_px: u16, height_px: u16) {
        let mut sessions = self.sessions.lock().await;
        if let Some(session) = sessions.get_mut(&pane_id) {
            session.resize(cols, rows, width_px, height_px);
            tracing::info!("pane {} resized to {}x{} ({}x{}px)", pane_id, cols, rows, width_px, height_px);
        } else {
            tracing::warn!("no session found for pane {} to resize", pane_id);
        }
    }

    async fn watch_cwd(
        ctx: Arc<Mutex<AddonContext>>,
        pane_id: i32,
        mut rx: mpsc::Receiver<String>,
    ) {
        while let Some(new_cwd) = rx.recv().await {
            let mut ctx = ctx.lock().await;
            ctx.set_pane_id(pane_id);
            if let Err(e) = ctx.set_cwd(&new_cwd).await {
                tracing::warn!("Failed to save CWD for pane {}: {}", pane_id, e);
            }
        }
    }

    async fn save_scrollback_data(&self, pane_id: i32, data: Vec<u8>) {
        if data.is_empty() {
            return;
        }
        let mut ctx = self.ctx.lock().await;
        ctx.set_pane_id(pane_id);
        if let Err(e) = ctx.set_pane_data(pane_id, "scrollback", &data).await {
            tracing::warn!("Failed to save scrollback for pane {}: {}", pane_id, e);
        }
    }

    async fn load_scrollback_from_db(&self, pane_id: i32) -> Vec<u8> {
        let mut ctx = self.ctx.lock().await;
        ctx.set_pane_id(pane_id);
        ctx.get_data("scrollback").await.unwrap_or_default()
    }

    fn spawn_scrollback_saver(&self, pane_id: i32, interval: std::time::Duration) {
        let ctx = self.ctx.clone();
        let sessions = self.sessions.clone();
        tokio::spawn(async move {
            loop {
                tokio::time::sleep(interval).await;
                let sessions = sessions.lock().await;
                if let Some(session) = sessions.get(&pane_id) {
                    if !session.reader_running.load(std::sync::atomic::Ordering::Relaxed) {
                        break;
                    }
                    let scrollback = session.scrollback.lock().await;
                    let data = scrollback.get_all();
                    drop(scrollback);
                    if data.is_empty() {
                        continue;
                    }
                    let mut ctx = ctx.lock().await;
                    ctx.set_pane_id(pane_id);
                    if let Err(e) = ctx.set_pane_data(pane_id, "scrollback", &data).await {
                        tracing::warn!("Scrollback autosave failed for pane {}: {}", pane_id, e);
                    }
                } else {
                    break;
                }
            }
        });
    }

    /// Save scrollback for all active sessions (called on server_stopped)
    pub async fn save_all_scrollback(&self) {
        let pane_ids: Vec<i32> = self.sessions.lock().await.keys().copied().collect();
        for pane_id in pane_ids {
            let sessions = self.sessions.lock().await;
            if let Some(session) = sessions.get(&pane_id) {
                let data = session.scrollback.lock().await.get_all();
                drop(sessions);
                self.save_scrollback_data(pane_id, data).await;
            }
        }
    }

    /// Merge launch params (if any) into the status extra before persisting, so
    /// the pane's configured launch command survives status updates.
    async fn set_status_extra_preserving_launch(
        ctx: &Arc<Mutex<AddonContext>>,
        pane_id: i32,
        base: &serde_json::Value,
    ) {
        let mut ctx = ctx.lock().await;
        ctx.set_pane_id(pane_id);
        let mut merged = base.clone();
        if let Ok(current) = ctx.get_extra_json().await {
            if let Some(launch) = current.get("launch") {
                if let Some(obj) = merged.as_object_mut() {
                    obj.insert("launch".to_string(), launch.clone());
                }
            }
        }
        let _ = ctx.set_extra(&merged).await;
    }

    async fn watch_status(
        ctx: Arc<Mutex<AddonContext>>,
        pane_id: i32,
        mut rx: mpsc::Receiver<Osc1337Event>,
    ) {
        let mut last_cmd = String::new();
        // Commands shorter than this won't trigger the "running" status (e.g. `ls`, `pwd`).
        let debounce = std::time::Duration::from_millis(100);

        while let Some(event) = rx.recv().await {
            match event {
                Osc1337Event::CmdText(text) => {
                    last_cmd = text;
                }
                Osc1337Event::CmdStart => {
                    // Debounce: wait before marking as "running".
                    // If CmdEnd arrives before the timer fires (e.g. a quick `ls`),
                    // skip the "running" intermediate state entirely.
                    let timer = tokio::time::sleep(debounce);
                    tokio::pin!(timer);

                    loop {
                        tokio::select! {
                            _ = &mut timer => {
                                // Debounce window expired — mark as running
                                {
                                    let ctx_lock = ctx.lock().await;
                                    let _ = ctx_lock.set_status("running").await;
                                }
                                Self::set_status_extra_preserving_launch(
                                    &ctx,
                                    pane_id,
                                    &serde_json::json!({"last_command": last_cmd, "running": true}),
                                ).await;
                                break;
                            }
                            event = rx.recv() => {
                                match event {
                                    Some(Osc1337Event::CmdEnd(exit_code)) => {
                                        // Command finished within the debounce window
                                        Self::finalize_status(&ctx, pane_id, &last_cmd, exit_code).await;
                                        break; // Return to the main event loop for future commands
                                    }
                                    Some(Osc1337Event::CmdText(text)) => {
                                        last_cmd = text;
                                        // Continue the debounce wait
                                    }
                                    Some(Osc1337Event::CmdStart) => {
                                        // A new command started — restart the debounce window
                                        timer.as_mut().reset(tokio::time::Instant::now() + debounce);
                                    }
                                    None => return,
                                }
                            }
                        }
                    }
                }
                Osc1337Event::CmdEnd(exit_code) => {
                    Self::finalize_status(&ctx, pane_id, &last_cmd, exit_code).await;
                }
            }
        }
    }

    /// Handle a CmdEnd event: set final status (idle/cancelled/error) and optionally notify.
    async fn finalize_status(
        ctx: &Arc<Mutex<AddonContext>>,
        pane_id: i32,
        last_cmd: &str,
        exit_code: i32,
    ) {
        let mut guard = ctx.lock().await;
        guard.set_pane_id(pane_id);
        let is_cancel = Self::is_cancellation(exit_code);
        let status = if exit_code == 0 || is_cancel { "idle" } else { "error" };
        let _ = guard.set_status(status).await;
        drop(guard);
        let extra = serde_json::json!({
            "last_command": last_cmd,
            "running": false,
            "exit_code": exit_code
        });
        Self::set_status_extra_preserving_launch(ctx, pane_id, &extra).await;
        // Only notify on actual failures, not user-cancelled commands (Ctrl+C)
        if exit_code != 0 && !is_cancel {
            let guard = ctx.lock().await;
            let _ = guard.notify(
                "Command Failed",
                &format!("`{}` exited with code {}", last_cmd, exit_code),
                "error",
                false,
                None,
            ).await;
        }
    }

    /// Returns `true` when the exit code corresponds to a user-initiated cancellation.
    /// 130 = 128 + SIGINT, which is what Ctrl+C sends to the foreground process.
    fn is_cancellation(exit_code: i32) -> bool {
        exit_code == 130
    }
}
