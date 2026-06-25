use std::collections::HashMap;
use std::io::{Read, Write};
use std::pin::Pin;
use std::sync::Arc;

use ringbuf::HeapRb;
use ringbuf::traits::{RingBuffer, Consumer, Observer};
use tokio::sync::{broadcast, mpsc, Mutex};
use tonic::{Request, Response, Status, Streaming};

use maal_common::proto_addon_lifecycle::{
    addon_lifecycle_server::{AddonLifecycle, AddonLifecycleServer},
    BlurEvent, CommandRequest, CommandResponse, CreateEvent, CreateResponse, DestroyEvent,
    FocusEvent, OutputEvent, ResizeEvent, SubscribeRequest,
};

const SCROLLBACK_CAPACITY: usize = 10 * 1024 * 1024; // 10MB per pane
const FLUSH_INTERVAL_SECS: u64 = 5;

fn detect_osc7_cwd(data: &[u8]) -> Option<String> {
    let seq = b"\x1b]7;file://";
    let mut i = 0;
    while i + seq.len() <= data.len() {
        if &data[i..i + seq.len()] == seq {
            let start = i + seq.len();
            // Skip hostname: file://hostname/path → find first '/' after start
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
            // Find the end (BEL or ST)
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
        Self {
            ring: HeapRb::new(capacity),
            pending: Vec::new(),
        }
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
        if self.pending.is_empty() {
            return None;
        }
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
    db_client: Arc<Mutex<Option<maal_common::proto_addon_db::addon_db_client::AddonDbClient<tonic::transport::Channel>>>>,
    db_tokens: Arc<Mutex<HashMap<i32, String>>>,
}

impl Clone for TerminalAddon {
    fn clone(&self) -> Self {
        Self {
            sessions: Arc::clone(&self.sessions),
            db_client: Arc::clone(&self.db_client),
            db_tokens: Arc::clone(&self.db_tokens),
        }
    }
}

impl TerminalAddon {
    fn new() -> Self {
        Self {
            sessions: Arc::new(Mutex::new(HashMap::new())),
            db_client: Arc::new(Mutex::new(None)),
            db_tokens: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    async fn connect_db(&self, endpoint: &str, token: &str) {
        use maal_common::proto_addon_db::addon_db_client::AddonDbClient;

        // Strip unix:// prefix if present
        let path = endpoint.strip_prefix("unix://").unwrap_or(endpoint).to_string();

        // Already connected?
        if self.db_client.lock().await.is_some() {
            return;
        }

        // Retry connection with backoff
        for attempt in 0..5 {
            match connect_unix(&path).await {
                Ok(channel) => {
                    let mut client = AddonDbClient::new(channel);
                    // Verify token works
                    let req = maal_common::proto_addon_db::TokenRequest { token: token.to_string() };
                    match client.get_pane_extra(req).await {
                        Ok(_) => {
                            tracing::info!("Terminal addon: connected to addon DB");
                            *self.db_client.lock().await = Some(client);
                            return;
                        }
                        Err(e) => {
                            tracing::warn!("Terminal addon: DB token validation failed: {}", e);
                            return;
                        }
                    }
                }
                Err(e) => {
                    if attempt < 4 {
                        tracing::debug!("Terminal addon: DB connection attempt {} failed: {}, retrying...", attempt + 1, e);
                        tokio::time::sleep(std::time::Duration::from_millis(100 * (attempt as u64 + 1))).await;
                    } else {
                        tracing::warn!("Terminal addon: failed to connect to addon DB after 5 attempts: {}", e);
                    }
                }
            }
        }
    }

    async fn save_scrollback(&self, pane_id: i32) {
        let data = {
            let mut sessions = self.sessions.lock().await;
            if let Some(session) = sessions.get_mut(&pane_id) {
                session.scrollback.lock().await.take_pending().unwrap_or_default()
            } else {
                return;
            }
        };

        if data.is_empty() {
            return;
        }

        let (client_opt, token) = {
            let client = self.db_client.lock().await;
            let token = self.db_tokens.lock().await.get(&pane_id).cloned();
            (client.clone(), token)
        };

        let token = match token {
            Some(t) => t,
            None => return,
        };

        if let Some(mut client) = client_opt {
            let req = maal_common::proto_addon_db::AppendDataRequest {
                token,
                kind: "scrollback".to_string(),
                data,
            };
            if let Err(e) = client.append_pane_data(req).await {
                tracing::warn!("Terminal addon: failed to save scrollback for pane {}: {}", pane_id, e);
            } else {
                tracing::debug!("Terminal addon: saved scrollback for pane {}", pane_id);
            }
        }
    }

    async fn save_cwd(&self, pane_id: i32) {
        let cwd = {
            let mut sessions = self.sessions.lock().await;
            if let Some(session) = sessions.get_mut(&pane_id) {
                session.cwd.lock().await.clone()
            } else {
                return;
            }
        };

        let cwd = match cwd {
            Some(c) if !c.is_empty() => c,
            _ => return,
        };

        let (client_opt, token) = {
            let client = self.db_client.lock().await;
            let token = self.db_tokens.lock().await.get(&pane_id).cloned();
            (client.clone(), token)
        };

        let token = match token {
            Some(t) => t,
            None => return,
        };

        if let Some(mut client) = client_opt {
            let req = maal_common::proto_addon_db::SetPaneCwdRequest {
                token,
                cwd,
            };
            if let Err(e) = client.set_pane_cwd(req).await {
                tracing::warn!("Terminal addon: failed to save CWD for pane {}: {}", pane_id, e);
            }
        }
    }

    async fn load_scrollback(&self, pane_id: i32) -> Vec<u8> {
        let (client_opt, token) = {
            let client = self.db_client.lock().await;
            let token = self.db_tokens.lock().await.get(&pane_id).cloned();
            (client.clone(), token)
        };

        let mut client = match client_opt {
            Some(c) => c,
            None => return Vec::new(),
        };

        let token = match token {
            Some(t) => t,
            None => return Vec::new(),
        };

        let req = maal_common::proto_addon_db::GetDataRequest {
            token,
            kind: "scrollback".to_string(),
            from_seq: 0,
            limit: 0, // no limit — server handles this
        };

        match client.get_pane_data(req).await {
            Ok(response) => {
                let mut stream = response.into_inner();
                let mut data = Vec::new();
                while let Some(row) = stream.message().await.unwrap_or(None) {
                    data.extend_from_slice(&row.data);
                }
                tracing::info!("Terminal addon: loaded {} bytes scrollback for pane {}", data.len(), pane_id);
                data
            }
            Err(e) => {
                tracing::warn!("Terminal addon: failed to load scrollback for pane {}: {}", pane_id, e);
                Vec::new()
            }
        }
    }
}

#[tonic::async_trait]
impl AddonLifecycle for TerminalAddon {
    async fn on_create(
        &self,
        request: Request<CreateEvent>,
    ) -> Result<Response<CreateResponse>, Status> {
        let req = request.into_inner();

        // Store per-pane token for DB access
        if !req.db_token.is_empty() {
            self.db_tokens.lock().await.insert(req.pane_id, req.db_token.clone());
        }

        // Always try to connect to DB (handles server restart with new token)
        if !req.db_endpoint.is_empty() && !req.db_token.is_empty() {
            self.connect_db(&req.db_endpoint, &req.db_token).await;
        }

        let mut sessions = self.sessions.lock().await;
        if let Some(session) = sessions.get_mut(&req.pane_id) {
            tracing::info!("Terminal addon: on_create pane {} - session already exists, reusing", req.pane_id);
            // Reset reader flag in case it was stopped
            session.reader_running.store(true, std::sync::atomic::Ordering::Relaxed);
            return Ok(Response::new(CreateResponse {
                extra: String::new(),
            }));
        }

        tracing::info!("Terminal addon: on_create pane {}", req.pane_id);

        let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".to_string());

        let pty_system = portable_pty::native_pty_system();
        let pair = pty_system.openpty(portable_pty::PtySize {
            rows: 24,
            cols: 80,
            pixel_width: 0,
            pixel_height: 0,
        }).map_err(|e| {
            tracing::error!("Terminal addon: failed to open pty: {}", e);
            Status::internal(format!("failed to open pty: {}", e))
        })?;

        let mut cmd = portable_pty::CommandBuilder::new(&shell);
        if !req.cwd.is_empty() {
            cmd.cwd(&req.cwd);
        }

        let child = pair.slave.spawn_command(cmd)
            .map_err(|e| {
                tracing::error!("Terminal addon: failed to spawn child: {}", e);
                Status::internal(format!("failed to spawn child: {}", e))
            })?;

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

        // Channel to immediately save CWD to DB when OSC 7 is detected
        let (cwd_update_tx, mut cwd_update_rx) = mpsc::channel::<(i32, String)>(4);
        let db_client_clone = self.db_client.clone();
        let db_tokens_clone = self.db_tokens.clone();
        tokio::spawn(async move {
            while let Some((pid, new_cwd)) = cwd_update_rx.recv().await {
                let (client_opt, token) = {
                    let c = db_client_clone.lock().await;
                    let t = db_tokens_clone.lock().await.get(&pid).cloned();
                    (c.clone(), t)
                };
                if let (Some(mut client), Some(token)) = (client_opt, token) {
                    let req = maal_common::proto_addon_db::SetPaneCwdRequest {
                        token,
                        cwd: new_cwd,
                    };
                    if let Err(e) = client.set_pane_cwd(req).await {
                        tracing::warn!("Failed to save CWD for pane {}: {}", pid, e);
                    }
                }
            }
        });

        // Channel for OSC 1337 command status/extra updates
        let (status_update_tx, mut status_update_rx) = mpsc::channel::<(i32, Osc1337Event)>(16);
        let db_client_clone2 = self.db_client.clone();
        let db_tokens_clone2 = self.db_tokens.clone();
        tokio::spawn(async move {
            let mut last_cmd = String::new();
            while let Some((pid, event)) = status_update_rx.recv().await {
                let (client_opt, token) = {
                    let c = db_client_clone2.lock().await;
                    let t = db_tokens_clone2.lock().await.get(&pid).cloned();
                    (c.clone(), t)
                };
                let (Some(mut client), Some(token)) = (client_opt, token) else { continue };
                match event {
                    Osc1337Event::CmdText(text) => {
                        last_cmd = text;
                    }
                    Osc1337Event::CmdStart => {
                        let _ = client.set_pane_status(
                            maal_common::proto_addon_db::SetStatusRequest {
                                token: token.clone(),
                                status: "running".to_string(),
                            }
                        ).await;
                        let extra = serde_json::json!({
                            "last_command": last_cmd,
                            "running": true,
                        });
                        let _ = client.set_pane_extra(
                            maal_common::proto_addon_db::SetPaneExtraRequest {
                                token,
                                extra: extra.to_string(),
                            }
                        ).await;
                    }
                    Osc1337Event::CmdEnd(exit_code) => {
                        let status = if exit_code == 0 { "idle" } else { "error" };
                        let _ = client.set_pane_status(
                            maal_common::proto_addon_db::SetStatusRequest {
                                token: token.clone(),
                                status: status.to_string(),
                            }
                        ).await;
                        let extra = serde_json::json!({
                            "last_command": last_cmd,
                            "running": false,
                            "exit_code": exit_code,
                        });
                        let _ = client.set_pane_extra(
                            maal_common::proto_addon_db::SetPaneExtraRequest {
                                token,
                                extra: extra.to_string(),
                            }
                        ).await;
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
                            // Detect CWD from OSC 7
                            if let Some(new_cwd) = detect_osc7_cwd(&data) {
                                let mut cwd = cwd_clone.blocking_lock();
                                *cwd = Some(new_cwd.clone());
                                drop(cwd);
                                let _ = cwd_update_tx.blocking_send((pane_id, new_cwd));
                            }
                            // Detect command status from OSC 1337
                            let events = detect_osc1337(&data);
                            for event in events {
                                let _ = status_update_tx.blocking_send((pane_id, event));
                            }
                            {
                                let mut sb = scrollback_clone.blocking_lock();
                                sb.write(&data);
                            }
                            let _ = output_tx_clone.send(OutputEvent {
                                data,
                                exited: false,
                            });
                        }
                        Err(e) => {
                            tracing::warn!("PTY read error for pane {}: {}", pane_id, e);
                            break;
                        }
                    }
                }
                let _ = output_tx_clone.send(OutputEvent {
                    data: Vec::new(),
                    exited: true,
                });
            })
            .map_err(|e| Status::internal(format!("failed to spawn reader: {}", e)))?;

        let session = PtySession {
            writer,
            child,
            output_tx,
            reader_running,
            scrollback,
            cwd,
        };

        sessions.insert(req.pane_id, session);

        tracing::info!("Terminal addon: created PTY session for pane {}", req.pane_id);

        Ok(Response::new(CreateResponse {
            extra: String::new(),
        }))
    }

    async fn on_destroy(
        &self,
        request: Request<DestroyEvent>,
    ) -> Result<Response<()>, Status> {
        let req = request.into_inner();
        tracing::info!("Terminal addon: on_destroy pane {} ({})", req.pane_id, req.reason);

        // Save scrollback and CWD before destroying
        self.save_scrollback(req.pane_id).await;
        self.save_cwd(req.pane_id).await;

        let mut sessions = self.sessions.lock().await;
        if let Some(session) = sessions.remove(&req.pane_id) {
            session.reader_running.store(false, std::sync::atomic::Ordering::Relaxed);
            drop(session.writer);
            drop(session.child);
        }

        // Clean up per-pane token
        self.db_tokens.lock().await.remove(&req.pane_id);

        Ok(Response::new(()))
    }

    async fn on_resize(
        &self,
        request: Request<ResizeEvent>,
    ) -> Result<Response<()>, Status> {
        let req = request.into_inner();
        tracing::debug!("Terminal addon: on_resize pane {} {}x{}", req.pane_id, req.cols, req.rows);
        Ok(Response::new(()))
    }

    async fn on_focus(
        &self,
        _request: Request<FocusEvent>,
    ) -> Result<Response<()>, Status> {
        Ok(Response::new(()))
    }

    async fn on_blur(
        &self,
        _request: Request<BlurEvent>,
    ) -> Result<Response<()>, Status> {
        Ok(Response::new(()))
    }

    type ExecuteCommandStream = Pin<Box<dyn tokio_stream::Stream<Item = Result<CommandResponse, Status>> + Send>>;

    async fn execute_command(
        &self,
        request: Request<CommandRequest>,
    ) -> Result<Response<Self::ExecuteCommandStream>, Status> {
        let req = request.into_inner();
        let command = req.command.as_str();

        let result = match command {
            "input" => {
                let mut sessions = self.sessions.lock().await;
                if let Some(session) = sessions.get_mut(&req.pane_id) {
                    if let Err(e) = session.writer.write_all(&req.payload) {
                        tracing::warn!("Failed to write to PTY for pane {}: {}", req.pane_id, e);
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
                    let encoded = base64::Engine::encode(
                        &base64::engine::general_purpose::STANDARD,
                        &data,
                    );
                    serde_json::json!({ "content": encoded })
                } else {
                    serde_json::json!({ "content": "" })
                }
            }
            "get-initial-data" => {
                serde_json::json!({ "content": "" })
            }
            _ => {
                return Err(Status::invalid_argument(format!(
                    "unknown command: {}",
                    command
                )));
            }
        };

        let response = CommandResponse {
            is_final: true,
            payload: serde_json::to_vec(&result).unwrap_or_default(),
            error: String::new(),
        };

        let (tx, rx) = mpsc::channel(1);
        let _ = tx.send(Ok(response)).await;

        let stream = tokio_stream::wrappers::ReceiverStream::new(rx);
        Ok(Response::new(Box::pin(stream)))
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

            // Get scrollback: first from in-memory ring buffer, then from DB
            let scrollback_data = {
                let mem_data = session.scrollback.lock().await.get_all();
                if !mem_data.is_empty() {
                    mem_data
                } else {
                    // Try loading from DB
                    drop(sessions);
                    self.load_scrollback(req.pane_id).await
                }
            };

            let (output_tx, output_rx) = mpsc::channel(256);

            // Send scrollback first
            if !scrollback_data.is_empty() {
                let _ = output_tx.send(Ok(OutputEvent {
                    data: scrollback_data,
                    exited: false,
                })).await;
            }

            // Then forward live output
            tokio::spawn(async move {
                while let Ok(event) = rx.recv().await {
                    if output_tx.send(Ok(event)).await.is_err() {
                        break;
                    }
                }
            });

            let stream = tokio_stream::wrappers::ReceiverStream::new(output_rx);
            Ok(Response::new(Box::pin(stream)))
        } else {
            tracing::error!("Terminal addon: session not found for pane {}", req.pane_id);
            Err(Status::not_found(format!(
                "pane {} not found",
                req.pane_id
            )))
        }
    }
}

async fn connect_unix(path: &str) -> Result<tonic::transport::Channel, tonic::transport::Error> {
    use tokio::net::UnixStream;
    use tonic::transport::Endpoint;

    // Strip unix:// prefix if present
    let path = path.strip_prefix("unix://").unwrap_or(path).to_string();
    let channel = Endpoint::try_from("http://localhost")
        .expect("valid endpoint")
        .connect_with_connector(tower::service_fn(move |_: tonic::transport::Uri| {
            let path = path.clone();
            async move {
                let stream = UnixStream::connect(path).await?;
                Ok::<_, std::io::Error>(hyper_util::rt::TokioIo::new(stream))
            }
        }))
        .await?;
    Ok(channel)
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

    let addon = TerminalAddon::new();

    // Spawn periodic scrollback flusher
    let sessions = addon.sessions.clone();
    let db_client = addon.db_client.clone();
    let db_tokens = addon.db_tokens.clone();
    tokio::spawn(async move {
        let mut interval = tokio::time::interval(std::time::Duration::from_secs(FLUSH_INTERVAL_SECS));
        interval.tick().await; // skip first tick
        loop {
            interval.tick().await;
            // Flush pending scrollback and CWD for all sessions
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
                let (client_opt, token) = {
                    let c = db_client.lock().await;
                    let t = db_tokens.lock().await.get(&pane_id).cloned();
                    (c.clone(), t)
                };
                let token = match token {
                    Some(t) => t,
                    None => continue,
                };
                if let Some(mut client) = client_opt {
                    // Save scrollback
                    if !data.is_empty() {
                        let req = maal_common::proto_addon_db::AppendDataRequest {
                            token: token.clone(),
                            kind: "scrollback".to_string(),
                            data,
                        };
                        if let Err(e) = client.append_pane_data(req).await {
                            tracing::warn!("Failed to flush scrollback for pane {}: {}", pane_id, e);
                        } else {
                            tracing::debug!("Flushed scrollback for pane {}", pane_id);
                        }
                    }
                    // Save CWD (only if non-empty)
                    if let Some(cwd) = cwd {
                        if !cwd.is_empty() {
                            let req = maal_common::proto_addon_db::SetPaneCwdRequest {
                                token: token.clone(),
                                cwd,
                            };
                            if let Err(e) = client.set_pane_cwd(req).await {
                                tracing::warn!("Failed to flush CWD for pane {}: {}", pane_id, e);
                            } else {
                                tracing::debug!("Flushed CWD for pane {}", pane_id);
                            }
                        }
                    }
                }
            }
        }
    });

    let svc = AddonLifecycleServer::new(addon.clone());

    let listener = tokio::net::UnixListener::bind(&socket_path)?;
    let stream = tokio_stream::wrappers::UnixListenerStream::new(listener);

    tracing::info!("Terminal addon listening on {}", socket_path);

    // Graceful shutdown: flush all scrollback + CWD on SIGTERM
    let shutdown_sessions = addon.sessions.clone();
    let shutdown_client = addon.db_client.clone();
    let shutdown_tokens = addon.db_tokens.clone();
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
                    let data = session.scrollback.lock().await.get_all();
                    let cwd = session.cwd.lock().await.clone();
                    (data, cwd)
                } else {
                    continue;
                }
            };
            let (client_opt, token) = {
                let c = shutdown_client.lock().await;
                let t = shutdown_tokens.lock().await.get(&pane_id).cloned();
                (c.clone(), t)
            };
            let token = match token {
                Some(t) => t,
                None => continue,
            };
            if let Some(mut client) = client_opt {
                if !full_scrollback.is_empty() {
                    // Delete old scrollback and write the full ring buffer
                    let req = maal_common::proto_addon_db::AppendDataRequest {
                        token: token.clone(),
                        kind: "scrollback".to_string(),
                        data: full_scrollback,
                    };
                    if let Err(e) = client.append_pane_data(req).await {
                        tracing::warn!("Shutdown: failed to save scrollback for pane {}: {}", pane_id, e);
                    } else {
                        tracing::info!("Shutdown: saved scrollback for pane {}", pane_id);
                    }
                }
                if let Some(cwd) = cwd {
                    if !cwd.is_empty() {
                        let req = maal_common::proto_addon_db::SetPaneCwdRequest {
                            token: token.clone(),
                            cwd,
                        };
                        let _ = client.set_pane_cwd(req).await;
                    }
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
