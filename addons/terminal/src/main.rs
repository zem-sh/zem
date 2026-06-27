use std::collections::HashMap;
use std::io::{Read, Write};
use std::pin::Pin;
use std::sync::Arc;

use ringbuf::HeapRb;
use ringbuf::traits::{RingBuffer, Consumer, Observer};
use tokio::sync::{broadcast, mpsc, Mutex};
use tonic::{Request, Response, Status};

use maal_addon_sdk::{AddonContext, AddonLifecycleServer};
use maal_addon_sdk::lifecycle::{
    AttachEvent, AttachResponse, BlurEvent, CommandRequest, CommandResponse, CreateEvent,
    CreateResponse, DestroyEvent, FocusEvent, OutputEvent, ResizeEvent, SubscribeRequest,
};

const SCROLLBACK_CAPACITY: usize = 10 * 1024 * 1024;
const FLUSH_INTERVAL_SECS: u64 = 5;

fn detect_osc7_cwd(data: &[u8]) -> Option<String> {
    let seq = b"\x1b]7;file://";
    let mut i = 0;
    while i + seq.len() <= data.len() {
        if &data[i..i + seq.len()] == seq {
            let start = i + seq.len();
            let path_start = data[start..].iter().position(|&b| b == b'/').map(|p| start + p).unwrap_or(start);
            let mut end = path_start;
            while end < data.len() {
                match data[end] {
                    0x07 => {
                        return std::str::from_utf8(&data[path_start..end]).ok().map(|s| s.to_string());
                    }
                    0x1b => {
                        if end + 1 < data.len() && data[end + 1] == b'\\' {
                            return std::str::from_utf8(&data[path_start..end]).ok().map(|s| s.to_string());
                        }
                        end += 1;
                    }
                    _ => end += 1,
                }
            }
        }
        i += 1;
    }
    None
}

enum Osc1337Event {
    CmdText(String),
    CmdStart,
    CmdEnd(i32),
}

fn detect_osc1337(data: &[u8]) -> Vec<Osc1337Event> {
    let mut events = Vec::new();
    let prefix = b"\x1b]1337;";
    let mut i = 0;
    while i + prefix.len() <= data.len() {
        if &data[i..i + prefix.len()] == prefix {
            let start = i + prefix.len();
            let mut end = start;
            while end < data.len() {
                match data[end] {
                    0x07 => break,
                    0x1b => {
                        if end + 1 < data.len() && data[end + 1] == b'\\' {
                            break;
                        }
                        end += 1;
                    }
                    _ => end += 1,
                }
            }
            if let Ok(payload) = std::str::from_utf8(&data[start..end]) {
                if let Some(cmd) = payload.strip_prefix("CmdText;") {
                    events.push(Osc1337Event::CmdText(cmd.to_string()));
                } else if payload == "CmdStart" {
                    events.push(Osc1337Event::CmdStart);
                } else if let Some(rest) = payload.strip_prefix("CmdEnd;exit=") {
                    if let Ok(code) = rest.parse::<i32>() {
                        events.push(Osc1337Event::CmdEnd(code));
                    }
                }
            }
            i = end + 1;
        } else {
            i += 1;
        }
    }
    events
}

struct ScrollbackBuffer {
    ring: HeapRb<u8>,
    pending: Vec<u8>,
}

impl ScrollbackBuffer {
    fn new(capacity: usize) -> Self {
        Self { ring: HeapRb::new(capacity), pending: Vec::new() }
    }

    fn write(&mut self, data: &[u8]) {
        self.ring.push_slice_overwrite(data);
        self.pending.extend_from_slice(data);
    }

    fn get_all(&self) -> Vec<u8> {
        let (left, right) = self.ring.as_slices();
        let mut buf = Vec::with_capacity(left.len() + right.len());
        buf.extend_from_slice(left);
        buf.extend_from_slice(right);
        buf
    }

    fn take_pending(&mut self) -> Option<Vec<u8>> {
        if self.pending.is_empty() { return None; }
        Some(std::mem::take(&mut self.pending))
    }
}

struct PtySession {
    writer: Box<dyn Write + Send>,
    child: Box<dyn portable_pty::Child + Send>,
    output_tx: broadcast::Sender<OutputEvent>,
    reader_running: Arc<std::sync::atomic::AtomicBool>,
    scrollback: Arc<Mutex<ScrollbackBuffer>>,
    cwd: Arc<Mutex<Option<String>>>,
}

struct TerminalAddon {
    sessions: Arc<Mutex<HashMap<i32, PtySession>>>,
    ctx: Arc<Mutex<AddonContext>>,
}

impl Clone for TerminalAddon {
    fn clone(&self) -> Self {
        Self {
            sessions: Arc::clone(&self.sessions),
            ctx: Arc::clone(&self.ctx),
        }
    }
}

#[tonic::async_trait]
impl maal_addon_sdk::lifecycle::addon_lifecycle_server::AddonLifecycle for TerminalAddon {
    type ExecuteCommandStream = Pin<Box<dyn tokio_stream::Stream<Item = Result<CommandResponse, Status>> + Send>>;

    async fn on_create(
        &self,
        request: Request<CreateEvent>,
    ) -> Result<Response<CreateResponse>, Status> {
        let req = request.into_inner();

        // Update SDK context with per-pane pane_id
        {
            let mut ctx = self.ctx.lock().await;
            ctx.set_pane_id(req.pane_id);
        }

        tracing::info!("Terminal addon: on_create pane {}", req.pane_id);

        // If a session already exists for this pane (server restarted), save its scrollback before replacing
        {
            let mut sessions = self.sessions.lock().await;
            if let Some(old_session) = sessions.remove(&req.pane_id) {
                tracing::info!("Terminal addon: on_create pane {} - saving scrollback from existing session", req.pane_id);
                old_session.reader_running.store(false, std::sync::atomic::Ordering::Relaxed);
                let data = old_session.scrollback.lock().await.get_all();
                let cwd = old_session.cwd.lock().await.clone();
                drop(old_session.writer);
                drop(old_session.child);

                if !data.is_empty() {
                    let mut ctx = self.ctx.lock().await;
                    let _ = ctx.append_data("scrollback", &data).await;
                }
                if let Some(cwd) = cwd {
                    if !cwd.is_empty() {
                        let mut ctx = self.ctx.lock().await;
                        let _ = ctx.set_cwd(&cwd).await;
                    }
                }
            }
        }

        let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".to_string());

        let pty_system = portable_pty::native_pty_system();
        let pair = pty_system.openpty(portable_pty::PtySize {
            rows: 24, cols: 80, pixel_width: 0, pixel_height: 0,
        }).map_err(|e| Status::internal(format!("failed to open pty: {}", e)))?;

        let mut cmd = portable_pty::CommandBuilder::new(&shell);
        if !req.cwd.is_empty() {
            cmd.cwd(&req.cwd);
        }

        let child = pair.slave.spawn_command(cmd)
            .map_err(|e| Status::internal(format!("failed to spawn child: {}", e)))?;

        let mut writer = pair.master.take_writer()
            .map_err(|e| Status::internal(format!("failed to get writer: {}", e)))?;
        let mut reader = pair.master.try_clone_reader()
            .map_err(|e| Status::internal(format!("failed to clone reader: {}", e)))?;

        let (output_tx, _) = broadcast::channel::<OutputEvent>(1024);
        let reader_running = Arc::new(std::sync::atomic::AtomicBool::new(true));
        let reader_running_clone = reader_running.clone();
        let output_tx_clone = output_tx.clone();
        let pane_id = req.pane_id;
        let scrollback = Arc::new(Mutex::new(ScrollbackBuffer::new(SCROLLBACK_CAPACITY)));
        let scrollback_clone = scrollback.clone();
        let cwd = Arc::new(Mutex::new(Some(req.cwd.clone())));
        let cwd_clone = cwd.clone();

        // Channels for DB updates from the blocking reader thread
        let (cwd_tx, mut cwd_rx) = mpsc::channel::<String>(4);
        let (status_tx, mut status_rx) = mpsc::channel::<Osc1337Event>(16);
        let ctx_clone = self.ctx.clone();

        // Background task: save CWD to DB on OSC 7
        let ctx_cwd = ctx_clone.clone();
        let pane_id_cwd = pane_id;
        tokio::spawn(async move {
            while let Some(new_cwd) = cwd_rx.recv().await {
                let mut ctx = ctx_cwd.lock().await;
                if let Err(e) = ctx.set_cwd(&new_cwd).await {
                    tracing::warn!("Failed to save CWD for pane {}: {}", pane_id_cwd, e);
                }
            }
        });

        // Background task: handle OSC 1337 command status
        let ctx_status = ctx_clone.clone();
        let pane_id_status = pane_id;
        let mut last_cmd = String::new();
        tokio::spawn(async move {
            while let Some(event) = status_rx.recv().await {
                let mut ctx = ctx_status.lock().await;
                match event {
                    Osc1337Event::CmdText(text) => { last_cmd = text; }
                    Osc1337Event::CmdStart => {
                        let _ = ctx.set_status("running").await;
                        let extra = serde_json::json!({"last_command": last_cmd, "running": true});
                        let _ = ctx.set_extra(&extra).await;
                    }
                    Osc1337Event::CmdEnd(exit_code) => {
                        let status = if exit_code == 0 { "idle" } else { "error" };
                        let _ = ctx.set_status(status).await;
                        let extra = serde_json::json!({"last_command": last_cmd, "running": false, "exit_code": exit_code});
                        let _ = ctx.set_extra(&extra).await;
                    }
                }
            }
        });

        // Spawn blocking reader thread
        std::thread::Builder::new()
            .name(format!("pty-reader-{}", pane_id))
            .spawn(move || {
                let mut buf = [0u8; 8192];
                loop {
                    if !reader_running_clone.load(std::sync::atomic::Ordering::Relaxed) {
                        break;
                    }
                    match reader.read(&mut buf) {
                        Ok(0) => break,
                        Ok(n) => {
                            let data = buf[..n].to_vec();
                            if let Some(new_cwd) = detect_osc7_cwd(&data) {
                                let mut cwd = cwd_clone.blocking_lock();
                                *cwd = Some(new_cwd.clone());
                                drop(cwd);
                                let _ = cwd_tx.blocking_send(new_cwd);
                            }
                            for event in detect_osc1337(&data) {
                                let _ = status_tx.blocking_send(event);
                            }
                            {
                                let mut sb = scrollback_clone.blocking_lock();
                                sb.write(&data);
                            }
                            let _ = output_tx_clone.send(OutputEvent { data, exited: false });
                        }
                        Err(e) => {
                            tracing::warn!("PTY read error for pane {}: {}", pane_id, e);
                            break;
                        }
                    }
                }
                let _ = output_tx_clone.send(OutputEvent { data: Vec::new(), exited: true });
            })
            .map_err(|e| Status::internal(format!("failed to spawn reader: {}", e)))?;

        {
            let mut sessions = self.sessions.lock().await;
            sessions.insert(pane_id, PtySession {
                writer, child, output_tx, reader_running, scrollback, cwd,
            });
        }

        tracing::info!("Terminal addon: created PTY session for pane {}", pane_id);
        Ok(Response::new(CreateResponse { extra: String::new() }))
    }

    async fn on_attach(
        &self,
        request: Request<AttachEvent>,
    ) -> Result<Response<AttachResponse>, Status> {
        let req = request.into_inner();

        // Update SDK context with per-pane pane_id
        {
            let mut ctx = self.ctx.lock().await;
            ctx.set_pane_id(req.pane_id);
        }

        let mut sessions = self.sessions.lock().await;
        if let Some(session) = sessions.get_mut(&req.pane_id) {
            tracing::info!("Terminal addon: on_attach pane {} - reusing existing session", req.pane_id);
            // Re-enable reader if it was paused
            session.reader_running.store(true, std::sync::atomic::Ordering::Relaxed);
        } else {
            tracing::warn!("Terminal addon: on_attach pane {} - no session found, ignoring", req.pane_id);
        }

        Ok(Response::new(AttachResponse { extra: String::new() }))
    }

    async fn on_destroy(
        &self,
        request: Request<DestroyEvent>,
    ) -> Result<Response<()>, Status> {
        let req = request.into_inner();
        tracing::info!("Terminal addon: on_destroy pane {} ({})", req.pane_id, req.reason);

        // Save scrollback + CWD before destroying
        {
            let mut sessions = self.sessions.lock().await;
            if let Some(session) = sessions.remove(&req.pane_id) {
                let data = session.scrollback.lock().await.get_all();
                let cwd = session.cwd.lock().await.clone();
                session.reader_running.store(false, std::sync::atomic::Ordering::Relaxed);
                drop(session.writer);
                drop(session.child);

                if !data.is_empty() {
                    let mut ctx = self.ctx.lock().await;
                    let _ = ctx.append_data("scrollback", &data).await;
                }
                if let Some(cwd) = cwd {
                    if !cwd.is_empty() {
                        let mut ctx = self.ctx.lock().await;
                        let _ = ctx.set_cwd(&cwd).await;
                    }
                }
            }
        }

        Ok(Response::new(()))
    }

    async fn on_resize(&self, _request: Request<ResizeEvent>) -> Result<Response<()>, Status> {
        Ok(Response::new(()))
    }

    async fn on_focus(&self, _request: Request<FocusEvent>) -> Result<Response<()>, Status> {
        Ok(Response::new(()))
    }

    async fn on_blur(&self, _request: Request<BlurEvent>) -> Result<Response<()>, Status> {
        Ok(Response::new(()))
    }

    async fn execute_command(
        &self,
        request: Request<CommandRequest>,
    ) -> Result<Response<Self::ExecuteCommandStream>, Status> {
        let req = request.into_inner();
        let result = match req.command.as_str() {
            "input" => {
                let mut sessions = self.sessions.lock().await;
                if let Some(session) = sessions.get_mut(&req.pane_id) {
                    if let Err(e) = session.writer.write_all(&req.payload) {
                        tracing::warn!("Failed to write to PTY: {}", e);
                    }
                    let _ = session.writer.flush();
                    serde_json::json!({ "ok": true })
                } else {
                    serde_json::json!({ "error": "session not found" })
                }
            }
            "get-scrollback-history" => {
                let sessions = self.sessions.lock().await;
                if let Some(session) = sessions.get(&req.pane_id) {
                    let data = session.scrollback.lock().await.get_all();
                    let encoded = base64::Engine::encode(&base64::engine::general_purpose::STANDARD, &data);
                    serde_json::json!({ "content": encoded })
                } else {
                    serde_json::json!({ "content": "" })
                }
            }
            _ => {
                return Err(Status::invalid_argument(format!("unknown command: {}", req.command)));
            }
        };

        let response = CommandResponse {
            is_final: true,
            payload: serde_json::to_vec(&result).unwrap_or_default(),
            error: String::new(),
        };
        let (tx, rx) = mpsc::channel(1);
        let _ = tx.send(Ok(response)).await;
        Ok(Response::new(Box::pin(tokio_stream::wrappers::ReceiverStream::new(rx))))
    }

    type SubscribeOutputStream = Pin<Box<dyn tokio_stream::Stream<Item = Result<OutputEvent, Status>> + Send>>;

    async fn subscribe_output(
        &self,
        request: Request<SubscribeRequest>,
    ) -> Result<Response<Self::SubscribeOutputStream>, Status> {
        let req = request.into_inner();
        tracing::info!("Terminal addon: subscribe_output for pane {}", req.pane_id);

        let sessions = self.sessions.lock().await;
        if let Some(session) = sessions.get(&req.pane_id) {
            let mut rx = session.output_tx.subscribe();

            // Load scrollback: memory first, then DB
            let scrollback_data = {
                let mem_data = session.scrollback.lock().await.get_all();
                if !mem_data.is_empty() {
                    mem_data
                } else {
                    drop(sessions);
                    let mut ctx = self.ctx.lock().await;
                    ctx.get_data("scrollback").await.unwrap_or_default()
                }
            };

            let (output_tx, output_rx) = mpsc::channel(256);
            if !scrollback_data.is_empty() {
                let _ = output_tx.send(Ok(OutputEvent { data: scrollback_data, exited: false })).await;
            }
            tokio::spawn(async move {
                while let Ok(event) = rx.recv().await {
                    if output_tx.send(Ok(event)).await.is_err() { break; }
                }
            });
            Ok(Response::new(Box::pin(tokio_stream::wrappers::ReceiverStream::new(output_rx))))
        } else {
            // Session doesn't exist yet (on_create hasn't run), load scrollback from DB
            tracing::info!("Terminal addon: subscribe_output pane {} - no session yet, loading scrollback from DB", req.pane_id);
            drop(sessions);
            let mut ctx = self.ctx.lock().await;
            let scrollback_data = ctx.get_data("scrollback").await.unwrap_or_default();

            let (output_tx, output_rx) = mpsc::channel(256);
            if !scrollback_data.is_empty() {
                let _ = output_tx.send(Ok(OutputEvent { data: scrollback_data, exited: false })).await;
            }
            Ok(Response::new(Box::pin(tokio_stream::wrappers::ReceiverStream::new(output_rx))))
        }
    }
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| tracing_subscriber::EnvFilter::new("info")),
        )
        .init();

    let socket_path = std::env::var("ADDON_SOCKET").expect("ADDON_SOCKET not set");
    let db_endpoint = std::env::var("ADDON_DB_ENDPOINT").unwrap_or_default();

    let ctx = AddonContext::new(&db_endpoint, 0); // pane_id=0 placeholder, updated on on_create

    let addon = TerminalAddon {
        sessions: Arc::new(Mutex::new(HashMap::new())),
        ctx: Arc::new(Mutex::new(ctx)),
    };

    // Periodic scrollback flusher
    let sessions = addon.sessions.clone();
    let ctx_flush = addon.ctx.clone();
    tokio::spawn(async move {
        let mut interval = tokio::time::interval(std::time::Duration::from_secs(FLUSH_INTERVAL_SECS));
        interval.tick().await;
        loop {
            interval.tick().await;
            let session_ids: Vec<i32> = {
                let s = sessions.lock().await;
                s.keys().copied().collect()
            };
            for pane_id in session_ids {
                let (data, cwd) = {
                    let mut s = sessions.lock().await;
                    if let Some(session) = s.get_mut(&pane_id) {
                        let data = session.scrollback.lock().await.take_pending().unwrap_or_default();
                        let cwd = session.cwd.lock().await.clone();
                        (data, cwd)
                    } else {
                        continue;
                    }
                };
                let mut ctx = ctx_flush.lock().await;
                if !data.is_empty() {
                    let _ = ctx.append_data("scrollback", &data).await;
                }
                if let Some(cwd) = cwd {
                    if !cwd.is_empty() {
                        let _ = ctx.set_cwd(&cwd).await;
                    }
                }
            }
        }
    });

    let svc = AddonLifecycleServer::new(addon.clone());
    let listener = tokio::net::UnixListener::bind(&socket_path)?;
    let stream = tokio_stream::wrappers::UnixListenerStream::new(listener);

    tracing::info!("Terminal addon listening on {}", socket_path);

    // Graceful shutdown
    let shutdown_sessions = addon.sessions.clone();
    let shutdown_ctx = addon.ctx.clone();
    let mut sigterm = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
        .expect("failed to register SIGTERM handler");

    tokio::spawn(async move {
        sigterm.recv().await;
        tracing::info!("Terminal addon: received SIGTERM, flushing all scrollback...");
        let session_ids: Vec<i32> = {
            let s = shutdown_sessions.lock().await;
            s.keys().copied().collect()
        };
        for pane_id in session_ids {
            let (full_scrollback, cwd) = {
                let mut s = shutdown_sessions.lock().await;
                if let Some(session) = s.get_mut(&pane_id) {
                    (session.scrollback.lock().await.get_all(), session.cwd.lock().await.clone())
                } else {
                    continue;
                }
            };
            let mut ctx = shutdown_ctx.lock().await;
            if !full_scrollback.is_empty() {
                let _ = ctx.append_data("scrollback", &full_scrollback).await;
            }
            if let Some(cwd) = cwd {
                if !cwd.is_empty() {
                    let _ = ctx.set_cwd(&cwd).await;
                }
            }
        }
        tracing::info!("Terminal addon: flush complete, exiting");
        std::process::exit(0);
    });

    tonic::transport::Server::builder()
        .add_service(svc)
        .serve_with_incoming(stream)
        .await?;

    Ok(())
}
