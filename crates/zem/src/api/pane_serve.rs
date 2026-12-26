//! Server-owned HTTP origins for panes that implement `Pane::serve`.
//!
//! The web client historically opened a loopback listener and carried serve
//! frames over a pane WebSocket. That makes the client the HTTP proxy and only
//! works when the client can reach the addon's network. This module moves the
//! listener into the headless server instead: the browser talks to a
//! server-owned origin, and the server carries the same frames directly to the
//! addon that owns the pane.
//!
//! Each pane has one addon subscription. Each site origin has its own TCP
//! listener, so the browser still gets a real origin (and therefore separate
//! storage) for every site. A random ticket in the first URL authorizes that
//! origin; the listener turns it into a cookie and redirects to a clean URL so
//! the ticket is not carried through subsequent requests or referers.

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, Weak};
use std::time::Duration;

use axum::body::{Body, Bytes};
use axum::extract::{Request, State};
use axum::http::{header, HeaderMap, HeaderName, HeaderValue, StatusCode};
use axum::response::Response;
use axum::Router;
use serde::Serialize;
use tokio::sync::mpsc;
use tokio::task::{AbortHandle, JoinHandle};
use uuid::Uuid;
use zem_addon_protocol::serve::{
    self, Decoder, Frame, ServeError, ServeOrigin, ServeOriginRequest, ServeRequestHead,
    ServeResponseHead, CANCEL, ERROR, ORIGIN, ORIGIN_REQUEST, ORIGIN_STREAM, REQUEST_BODY,
    REQUEST_END, REQUEST_HEAD, RESPONSE_BODY, RESPONSE_END, RESPONSE_HEAD,
};

use super::context::AppContext;
use crate::addon_manager::stream_manager::StreamKind;
use crate::PaneOutputEvent;

const MAX_REQUEST_BODY: usize = 64 * 1024 * 1024;
const CHUNK_LEN: usize = 64 * 1024;
const MAX_BATCH_BYTES: usize = 512 * 1024;
const RESPONSE_TIMEOUT: Duration = Duration::from_secs(60);
const MAX_LISTENERS: usize = 32;
const MAX_KEY_LEN: usize = 256;
// The addon reserves 1<<30 through 1<<31 for its origin requests. Existing
// clients allocate low ids. The server uses the high half so two independent
// clients cannot overwrite each other's in-flight request slots.
const SERVER_STREAM_BASE: u32 = 1 << 31;

fn lock<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    mutex
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// How to reach the browser listener from a client.
///
/// `ZEM_BROWSER_BIND` is the listen address (default `0.0.0.0:0`). Set
/// `ZEM_BROWSER_PUBLIC_URL` when a reverse proxy terminates TLS or publishes
/// the listener under another name; it must contain `{port}`, for example
/// `https://browser.example.com:{port}`. Without it the URL is derived from
/// the authenticated request's scheme and Host header.
#[derive(Clone, Debug)]
pub struct ServeConfig {
    pub bind: String,
    pub public_url: Option<String>,
}

impl ServeConfig {
    pub fn from_env() -> Self {
        Self {
            bind: std::env::var("ZEM_BROWSER_BIND")
                .ok()
                .filter(|value| !value.trim().is_empty())
                .unwrap_or_else(|| "0.0.0.0:0".to_string()),
            public_url: std::env::var("ZEM_BROWSER_PUBLIC_URL")
                .ok()
                .filter(|value| !value.trim().is_empty())
                .map(|value| value.trim_end_matches('/').to_string()),
        }
    }

    fn origin(&self, public: &PublicContext, port: u16) -> Result<String, String> {
        if let Some(template) = &self.public_url {
            if !template.contains("{port}") {
                return Err("ZEM_BROWSER_PUBLIC_URL must contain {port}".to_string());
            }
            return Ok(template.replace("{port}", &port.to_string()));
        }
        let host = if public.host.contains(':') && !public.host.starts_with('[') {
            format!("[{}]", public.host)
        } else {
            public.host.clone()
        };
        Ok(format!("{}://{}:{}", public.scheme, host, port))
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PublicContext {
    pub scheme: String,
    pub host: String,
}

/// The URL and port returned to a client opening a pane origin.
#[derive(Debug, Clone, Serialize, utoipa::ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct OriginInfo {
    pub base_url: String,
    pub port: u16,
}

/// A pane slot is either an open still in flight or a landed session. The
/// generation prevents a close or a newer open from being overwritten by an
/// older asynchronous open.
enum Slot {
    Opening(u64),
    Open {
        generation: u64,
        session: Arc<PaneSession>,
    },
}

/// Owns all server-side pane origin sessions.
pub struct PaneServe {
    ctx: Arc<AppContext>,
    config: ServeConfig,
    slots: Mutex<HashMap<i32, Slot>>,
    next_generation: AtomicU64,
    /// Serialize opens, but never hold this across a close: close retires the
    /// slot instead, and an opening connect lands only if it is still current.
    opening: tokio::sync::Mutex<()>,
}

impl PaneServe {
    pub fn new(ctx: Arc<AppContext>) -> Self {
        Self {
            ctx,
            config: ServeConfig::from_env(),
            slots: Mutex::new(HashMap::new()),
            next_generation: AtomicU64::new(1),
            opening: tokio::sync::Mutex::new(()),
        }
    }

    /// Derive the public scheme/host for URLs handed to this client. Only the
    /// normal Host header is used: forwarded host headers are client-controlled
    /// on a direct connection and must not be trusted to redirect a ticket URL.
    /// A matching Tailscale Serve URL supplies the HTTPS scheme. Operators with
    /// another TLS reverse proxy can set `ZEM_BROWSER_PUBLIC_URL` instead.
    pub async fn public_context(&self, headers: &HeaderMap) -> PublicContext {
        let host = headers
            .get(header::HOST)
            .and_then(|value| value.to_str().ok())
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(host_without_port)
            .unwrap_or_else(|| "127.0.0.1".to_string());
        let tailscale = self.ctx.tailscale.read().await.serve_url.clone();
        let scheme = tailscale
            .as_deref()
            .and_then(|url| reqwest::Url::parse(url).ok())
            .filter(|url| url.host_str() == Some(host.as_str()))
            .map(|url| url.scheme().to_string())
            .unwrap_or_else(|| "http".to_string());
        PublicContext { scheme, host }
    }

    fn begin(&self, pane_id: i32) -> (u64, Option<Arc<PaneSession>>) {
        let generation = self.next_generation.fetch_add(1, Ordering::Relaxed);
        let mut slots = lock(&self.slots);
        let replaced = match slots.insert(pane_id, Slot::Opening(generation)) {
            Some(Slot::Open { session, .. }) => Some(session),
            Some(Slot::Opening(_)) | None => None,
        };
        (generation, replaced)
    }

    fn get(&self, pane_id: i32) -> Option<(u64, Arc<PaneSession>)> {
        match lock(&self.slots).get(&pane_id) {
            Some(Slot::Open {
                generation,
                session,
            }) => Some((*generation, session.clone())),
            Some(Slot::Opening(_)) | None => None,
        }
    }

    fn land(&self, pane_id: i32, generation: u64, session: &Arc<PaneSession>) -> bool {
        let mut slots = lock(&self.slots);
        let current = matches!(
            slots.get(&pane_id),
            Some(Slot::Opening(pending)) if *pending == generation
        );
        if current {
            slots.insert(
                pane_id,
                Slot::Open {
                    generation,
                    session: session.clone(),
                },
            );
        }
        current
    }

    fn abandon(&self, pane_id: i32, generation: u64) {
        let mut slots = lock(&self.slots);
        let current = matches!(
            slots.get(&pane_id),
            Some(Slot::Opening(pending)) if *pending == generation
        );
        if current {
            slots.remove(&pane_id);
        }
    }

    fn end(&self, pane_id: i32, generation: u64) -> Option<Arc<PaneSession>> {
        let mut slots = lock(&self.slots);
        let current = matches!(
            slots.get(&pane_id),
            Some(Slot::Open { generation: landed, .. }) if *landed == generation
        );
        if !current {
            return None;
        }
        match slots.remove(&pane_id) {
            Some(Slot::Open { session, .. }) => Some(session),
            Some(Slot::Opening(_)) | None => None,
        }
    }

    fn retire(&self, pane_id: i32) -> Option<Arc<PaneSession>> {
        match lock(&self.slots).remove(&pane_id) {
            Some(Slot::Open { session, .. }) => Some(session),
            Some(Slot::Opening(_)) | None => None,
        }
    }

    /// Open the default origin for a pane and return its ticket URL.
    pub async fn open(
        self: &Arc<Self>,
        pane_id: i32,
        public: PublicContext,
    ) -> Result<OriginInfo, String> {
        let pane = self
            .ctx
            .db
            .get_pane(pane_id)
            .await
            .map_err(|error| error.to_string())?
            .ok_or_else(|| format!("pane {pane_id} not found"))?;
        if !self.ctx.addon_manager.pane_serves_origin(&pane.kind) {
            return Err(format!("pane {} does not serve an HTTP origin", pane.kind));
        }

        let _opening = self.opening.lock().await;
        if let Some((generation, session)) = self.get(pane_id) {
            if !session.closed.load(Ordering::SeqCst) && session.public == public {
                return match session.listener(None).await {
                    Ok(listener) => Ok(listener.info()),
                    Err(message) => {
                        if let Some(session) = self.end(pane_id, generation) {
                            session.shutdown().await;
                        }
                        Err(message)
                    }
                };
            }
        }

        let (generation, replaced) = self.begin(pane_id);
        if let Some(session) = replaced {
            session.shutdown().await;
        }
        let result = self.connect(pane_id, &pane.kind, public, generation).await;
        if result.is_err() {
            self.abandon(pane_id, generation);
        }
        result
    }

    async fn cleanup_failed_open(&self, pane_kind: &str, pane_id: i32, message: String) -> String {
        // A concurrent WebSocket client owns the pane now. Do not tear down
        // its addon session while reporting that the origin could not open.
        if self
            .ctx
            .addon_manager
            .stream_manager()
            .has_pane_stream(pane_id)
            .await
        {
            return message;
        }
        let _ = self
            .ctx
            .addon_manager
            .on_destroy(pane_kind, pane_id, "origin-open-failed")
            .await;
        message
    }

    async fn connect(
        self: &Arc<Self>,
        pane_id: i32,
        pane_kind: &str,
        public: PublicContext,
        generation: u64,
    ) -> Result<OriginInfo, String> {
        // A pane stream has no subscriber identity in its serve frames. Let
        // the server be the only serve-protocol client rather than risk two
        // clients consuming each other's responses or answering origin requests.
        if self
            .ctx
            .addon_manager
            .stream_manager()
            .has_stream(pane_id)
            .await
        {
            return Err(format!(
                "pane {pane_id} already has a pane-stream client; close it before opening its server origin"
            ));
        }
        let created = match super::ws::ensure_pane_session(&self.ctx, pane_id).await {
            Ok(created) => created,
            Err(message) => {
                return Err(self.cleanup_failed_open(pane_kind, pane_id, message).await);
            }
        };
        let mut subscribed = self
            .ctx
            .addon_manager
            .init_stream_with_kind(pane_kind, pane_id, StreamKind::Serve)
            .await;
        if let Err(error) = &subscribed {
            if error.code == zem_addon_protocol::ERR_PERMISSION_DENIED {
                return Err(error.to_string());
            }
        }
        if subscribed.is_err() && !created {
            if self
                .ctx
                .addon_manager
                .stream_manager()
                .has_pane_stream(pane_id)
                .await
            {
                if let Err(error) = &subscribed {
                    return Err(error.to_string());
                }
            }
            // Match the WebSocket recovery path: a stale active-session record
            // can survive an addon restart. Forget it, create one session, and
            // subscribe once more rather than leaving the origin unavailable.
            self.ctx
                .addon_manager
                .end_pane_session(pane_kind, pane_id)
                .await;
            if let Err(message) = super::ws::ensure_pane_session(&self.ctx, pane_id).await {
                return Err(self.cleanup_failed_open(pane_kind, pane_id, message).await);
            }
            subscribed = self
                .ctx
                .addon_manager
                .init_stream_with_kind(pane_kind, pane_id, StreamKind::Serve)
                .await;
        }
        let (output, stream_id) = match subscribed {
            Ok(stream) => stream,
            Err(error) => {
                if error.code == zem_addon_protocol::ERR_PERMISSION_DENIED {
                    return Err(error.to_string());
                }
                // Do not leave a newly created or stale addon session behind
                // when the server cannot subscribe to its serve frames.
                let message = error.to_string();
                return Err(self.cleanup_failed_open(pane_kind, pane_id, message).await);
            }
        };

        let (outgoing, outgoing_rx) = mpsc::channel::<Vec<u8>>(256);
        let session = Arc::new(PaneSession {
            ctx: self.ctx.clone(),
            pane_id,
            pane_kind: pane_kind.to_string(),
            public,
            config: self.config.clone(),
            outgoing,
            pending: Arc::new(Mutex::new(HashMap::new())),
            listeners: Mutex::new(HashMap::new()),
            next_stream: AtomicU32::new(SERVER_STREAM_BASE),
            closed: AtomicBool::new(false),
            stream_id,
            tasks: Mutex::new(Vec::new()),
            cleanup: Mutex::new(None),
            close_lock: Mutex::new(()),
            publication: Mutex::new(()),
            opening: tokio::sync::Mutex::new(()),
        });
        session.start(output, outgoing_rx);
        let listener = match session.listener(None).await {
            Ok(listener) => listener,
            Err(message) => {
                session.shutdown().await;
                return Err(self.cleanup_failed_open(pane_kind, pane_id, message).await);
            }
        };

        // A close or a newer open may have retired this generation while the
        // addon session and listener were being created. Such an open must not
        // resurrect a listener after its pane was closed.
        if !self.land(pane_id, generation, &session) || session.closed.load(Ordering::SeqCst) {
            if let Some(session) = self.end(pane_id, generation) {
                session.shutdown().await;
            } else {
                session.shutdown().await;
            }
            return Err(self
                .cleanup_failed_open(
                    pane_kind,
                    pane_id,
                    "the pane origin was closed while it was opening".to_string(),
                )
                .await);
        }
        Ok(listener.info())
    }

    /// Close every origin and addon subscription for a pane. Retiring an
    /// opening slot also cancels its future landing.
    pub async fn close(&self, pane_id: i32) {
        if let Some(session) = self.retire(pane_id) {
            session.shutdown().await;
        }
    }

    pub async fn close_all(&self) {
        let sessions: Vec<_> = lock(&self.slots)
            .drain()
            .filter_map(|(_, slot)| match slot {
                Slot::Open { session, .. } => Some(session),
                Slot::Opening(_) => None,
            })
            .collect();
        for session in sessions {
            session.shutdown().await;
        }
    }
}

/// One pane's direct addon connection and all of its site listeners.
struct PaneSession {
    ctx: Arc<AppContext>,
    pane_id: i32,
    pane_kind: String,
    public: PublicContext,
    config: ServeConfig,
    outgoing: mpsc::Sender<Vec<u8>>,
    pending: Arc<Mutex<HashMap<u32, mpsc::UnboundedSender<Frame>>>>,
    listeners: Mutex<HashMap<Option<String>, Arc<BrowserListener>>>,
    next_stream: AtomicU32,
    closed: AtomicBool,
    stream_id: u64,
    tasks: Mutex<Vec<AbortHandle>>,
    cleanup: Mutex<Option<JoinHandle<()>>>,
    close_lock: Mutex<()>,
    /// Serializes listener publication with session teardown.
    publication: Mutex<()>,
    opening: tokio::sync::Mutex<()>,
}

impl PaneSession {
    fn start(
        self: &Arc<Self>,
        mut output: mpsc::Receiver<PaneOutputEvent>,
        outgoing_rx: mpsc::Receiver<Vec<u8>>,
    ) {
        let writer_session = Arc::clone(self);
        let writer = tokio::spawn(async move {
            let context = zem_addon_protocol::ExecutionContext {
                caller: None,
                session_id: super::helpers::get_session_id_for_pane(
                    &writer_session.ctx.db,
                    writer_session.pane_id,
                )
                .await,
            };
            let mut outgoing_rx = outgoing_rx;
            while let Some(first) = outgoing_rx.recv().await {
                let data = batch_frames(first, &mut outgoing_rx);
                if let Err(error) = writer_session
                    .ctx
                    .addon_manager
                    .write_input(
                        &writer_session.pane_kind,
                        writer_session.pane_id,
                        &data,
                        &context,
                    )
                    .await
                {
                    tracing::warn!(
                        pane = writer_session.pane_id,
                        "server pane origin input failed: {}",
                        error
                    );
                    break;
                }
            }
            writer_session.close();
        });

        let reader_session = Arc::clone(self);
        let reader = tokio::spawn(async move {
            let mut decoder = Decoder::default();
            while let Some(event) = output.recv().await {
                match event {
                    PaneOutputEvent::Data(bytes) => {
                        for frame in decoder.push(&bytes) {
                            reader_session.handle_frame(frame).await;
                        }
                    }
                    PaneOutputEvent::Exit(_) => break,
                }
            }
            reader_session.close();
        });
        lock(&self.tasks).extend([writer.abort_handle(), reader.abort_handle()]);
    }

    fn next_stream(&self) -> u32 {
        let stream = self.next_stream.fetch_add(1, Ordering::Relaxed);
        if stream == 0 || stream < SERVER_STREAM_BASE {
            self.next_stream
                .store(SERVER_STREAM_BASE + 1, Ordering::Relaxed);
            SERVER_STREAM_BASE
        } else {
            stream
        }
    }

    async fn send(&self, kind: u8, stream: u32, payload: &[u8]) -> Result<(), String> {
        if self.closed.load(Ordering::SeqCst) {
            return Err("the pane origin session is closed".to_string());
        }
        self.outgoing
            .send(serve::encode(kind, stream, payload))
            .await
            .map_err(|_| "the pane origin session is closed".to_string())
    }

    async fn listener(
        self: &Arc<Self>,
        key: Option<String>,
    ) -> Result<Arc<BrowserListener>, String> {
        if self.closed.load(Ordering::SeqCst) {
            return Err("the pane origin session is closed".to_string());
        }
        let _opening = self.opening.lock().await;
        let existing = { lock(&self.listeners).get(&key).cloned() };
        if let Some(listener) = existing {
            if !listener.closed.load(Ordering::SeqCst) {
                return Ok(listener);
            }
            lock(&self.listeners).remove(&key);
        }
        if let Some(key) = key.as_deref() {
            valid_key(key)?;
        }
        if lock(&self.listeners).len() >= MAX_LISTENERS {
            return Err("this pane is already serving too many origins".to_string());
        }

        let ticket = Uuid::new_v4().simple().to_string();
        let tcp = tokio::net::TcpListener::bind(&self.config.bind)
            .await
            .map_err(|error| format!("cannot bind the pane origin: {error}"))?;
        let port = tcp
            .local_addr()
            .map_err(|error| format!("cannot read the pane origin port: {error}"))?
            .port();
        let public_origin = self.config.origin(&self.public, port)?;
        let ticket_origin = format!("{}/{}", public_origin, ticket);
        let listener = Arc::new(BrowserListener {
            session: Arc::downgrade(self),
            key: key.clone(),
            ticket,
            port,
            public_origin,
            ticket_origin,
            closed: AtomicBool::new(false),
            server: Mutex::new(None),
        });
        let app = Router::new()
            .fallback(serve_http)
            .with_state(listener.clone());
        let server = tokio::spawn(async move {
            let _ = axum::serve(tcp, app).await;
        });
        *lock(&listener.server) = Some(server.abort_handle());
        {
            let _publication = lock(&self.publication);
            if self.closed.load(Ordering::SeqCst) {
                listener.close();
                return Err("the pane origin session is closed".to_string());
            }
            lock(&self.listeners).insert(key.clone(), listener.clone());
        }
        if key.is_none() {
            // The default origin is also the addon's fallback for requests
            // that do not name an origin of their own. Advertise the ticket
            // URL so an addon-generated first navigation is authorized too;
            // the listener exchanges it for a cookie and a clean redirect.
            // Site-specific listeners are answered only on origin requests.
            let origin = ServeOrigin {
                origin: listener.ticket_origin.clone(),
                foreground: None,
                key: None,
            };
            if let Err(message) = self
                .send(
                    ORIGIN,
                    ORIGIN_STREAM,
                    &serde_json::to_vec(&origin).unwrap_or_default(),
                )
                .await
            {
                // The announcement is what makes the addon use this origin.
                // If its queue is gone, do not leave a reachable listener
                // behind with no addon session to answer it.
                self.shutdown().await;
                return Err(message);
            }
        }
        Ok(listener)
    }

    async fn handle_frame(self: &Arc<Self>, frame: Frame) {
        if frame.kind == ORIGIN_REQUEST {
            if self.closed.load(Ordering::SeqCst) {
                return;
            }
            let session = Arc::clone(self);
            let task = tokio::spawn(async move {
                session.answer_origin_request(frame).await;
            });
            let mut tasks = lock(&self.tasks);
            if self.closed.load(Ordering::SeqCst) {
                task.abort();
            } else {
                tasks.push(task.abort_handle());
            }
            return;
        }
        let stream = frame.stream;
        let sender = lock(&self.pending).get(&stream).cloned();
        if let Some(sender) = sender {
            if sender.send(frame).is_err() {
                lock(&self.pending).remove(&stream);
            }
        }
    }

    async fn answer_origin_request(self: &Arc<Self>, frame: Frame) {
        let request = match serde_json::from_slice::<ServeOriginRequest>(&frame.payload) {
            Ok(request) => request,
            Err(error) => {
                let _ = self
                    .send(
                        ERROR,
                        frame.stream,
                        &serde_json::to_vec(&ServeError {
                            message: format!("malformed origin request: {error}"),
                        })
                        .unwrap_or_default(),
                    )
                    .await;
                return;
            }
        };
        match self.listener(Some(request.key.clone())).await {
            Ok(listener) => {
                let origin = ServeOrigin {
                    // The ticket is needed for the first request to this new
                    // origin. The listener removes it before forwarding the
                    // request, so the addon sees the clean public origin.
                    origin: listener.ticket_origin.clone(),
                    foreground: None,
                    key: Some(request.key),
                };
                if let Err(message) = self
                    .send(
                        ORIGIN,
                        frame.stream,
                        &serde_json::to_vec(&origin).unwrap_or_default(),
                    )
                    .await
                {
                    tracing::warn!(
                        pane = self.pane_id,
                        "server pane origin announcement failed: {}",
                        message
                    );
                    self.close();
                }
            }
            Err(message) => {
                let _ = self
                    .send(
                        ERROR,
                        frame.stream,
                        &serde_json::to_vec(&ServeError { message }).unwrap_or_default(),
                    )
                    .await;
            }
        }
    }

    fn close(self: &Arc<Self>) {
        let _close = lock(&self.close_lock);
        if self.closed.swap(true, Ordering::SeqCst) {
            return;
        }
        for task in lock(&self.tasks).drain(..) {
            task.abort();
        }
        lock(&self.pending).clear();
        let listeners: Vec<_> = {
            let _publication = lock(&self.publication);
            lock(&self.listeners)
                .drain()
                .map(|(_, listener)| listener)
                .collect()
        };
        for listener in listeners {
            listener.close();
        }
        // `init_stream` also performs this cleanup when its relay ends. Doing
        // it here makes listener teardown deterministic; unregister is
        // idempotent.
        let ctx = self.ctx.clone();
        let pane_id = self.pane_id;
        let stream_id = self.stream_id;
        let cleanup = tokio::spawn(async move {
            ctx.addon_manager
                .stream_manager()
                .unregister(pane_id, stream_id)
                .await;
        });
        *lock(&self.cleanup) = Some(cleanup);
    }

    /// Close and wait for the stream owner to be removed. Reader/writer tasks
    /// use `close` directly; async open/close paths use this to make an
    /// immediate reopen deterministic.
    async fn shutdown(self: &Arc<Self>) {
        self.close();
        let cleanup = lock(&self.cleanup).take();
        if let Some(cleanup) = cleanup {
            let _ = cleanup.await;
        }
    }
}

/// One site's HTTP origin on the server.
struct BrowserListener {
    session: Weak<PaneSession>,
    key: Option<String>,
    ticket: String,
    port: u16,
    public_origin: String,
    ticket_origin: String,
    closed: AtomicBool,
    server: Mutex<Option<AbortHandle>>,
}

impl BrowserListener {
    fn info(&self) -> OriginInfo {
        OriginInfo {
            base_url: self.ticket_origin.clone(),
            port: self.port,
        }
    }

    fn close(&self) {
        if self.closed.swap(true, Ordering::SeqCst) {
            return;
        }
        if let Some(server) = lock(&self.server).take() {
            server.abort();
        }
    }

    fn cookie_name(&self) -> String {
        format!("zem_serve_{}", self.ticket)
    }

    fn has_ticket_cookie(&self, headers: &HeaderMap) -> bool {
        let expected = format!("{}={}", self.cookie_name(), self.ticket);
        headers
            .get_all(header::COOKIE)
            .iter()
            .filter_map(|value| value.to_str().ok())
            .flat_map(|value| value.split(';'))
            .any(|part| part.trim() == expected)
    }

    fn ticket_cookie(&self) -> String {
        let secure = if self.public_origin.starts_with("https://") {
            "; Secure"
        } else {
            ""
        };
        format!(
            "{}={}; Path=/; HttpOnly; SameSite=Lax{}",
            self.cookie_name(),
            self.ticket,
            secure
        )
    }

    async fn exchange(
        &self,
        head: ServeRequestHead,
        body: Bytes,
    ) -> Result<(ServeResponseHead, mpsc::UnboundedReceiver<Frame>, InFlight), String> {
        let session = self
            .session
            .upgrade()
            .ok_or_else(|| "the pane origin session is closed".to_string())?;
        if session.closed.load(Ordering::SeqCst) || self.closed.load(Ordering::SeqCst) {
            return Err("the pane origin is closed".to_string());
        }
        let stream = session.next_stream();
        let (tx, mut rx) = mpsc::unbounded_channel();
        lock(&session.pending).insert(stream, tx);
        let mut in_flight = InFlight {
            session: Arc::clone(&session),
            stream,
            completed: false,
        };

        let sent = async {
            let mut batch = serve::encode(
                REQUEST_HEAD,
                stream,
                &serde_json::to_vec(&head).unwrap_or_default(),
            );
            for chunk in body.chunks(CHUNK_LEN) {
                let frame = serve::encode(REQUEST_BODY, stream, chunk);
                if !batch.is_empty() && batch.len() + frame.len() > MAX_BATCH_BYTES {
                    session
                        .outgoing
                        .send(batch)
                        .await
                        .map_err(|_| "the pane origin session is closed".to_string())?;
                    batch = Vec::new();
                }
                batch.extend_from_slice(&frame);
            }
            let end = serve::encode(REQUEST_END, stream, &[]);
            if !batch.is_empty() && batch.len() + end.len() > MAX_BATCH_BYTES {
                session
                    .outgoing
                    .send(batch)
                    .await
                    .map_err(|_| "the pane origin session is closed".to_string())?;
                batch = Vec::new();
            }
            batch.extend_from_slice(&end);
            session
                .outgoing
                .send(batch)
                .await
                .map_err(|_| "the pane origin session is closed".to_string())?;
            Ok::<(), String>(())
        }
        .await;
        if let Err(message) = sent {
            in_flight.complete();
            return Err(message);
        }

        match tokio::time::timeout(RESPONSE_TIMEOUT, rx.recv()).await {
            Ok(Some(frame)) if frame.kind == RESPONSE_HEAD => {
                let head = serde_json::from_slice::<ServeResponseHead>(&frame.payload)
                    .map_err(|error| format!("the addon sent a malformed response: {error}"))?;
                Ok((head, rx, in_flight))
            }
            Ok(Some(frame)) if frame.kind == ERROR => {
                in_flight.complete();
                let message = serde_json::from_slice::<ServeError>(&frame.payload)
                    .map(|error| error.message)
                    .unwrap_or_else(|_| "the addon refused the request".to_string());
                Err(message)
            }
            Ok(Some(_)) => {
                in_flight.complete();
                Err("the addon answered with an unexpected frame".to_string())
            }
            Ok(None) => {
                in_flight.complete();
                Err("the pane origin closed".to_string())
            }
            Err(_) => {
                in_flight.complete();
                Err("the addon did not answer the request".to_string())
            }
        }
    }
}

struct InFlight {
    session: Arc<PaneSession>,
    stream: u32,
    completed: bool,
}

impl InFlight {
    fn complete(&mut self) {
        self.completed = true;
        lock(&self.session.pending).remove(&self.stream);
    }
}

impl Drop for InFlight {
    fn drop(&mut self) {
        if self.completed {
            return;
        }
        lock(&self.session.pending).remove(&self.stream);
        let _ = self
            .session
            .outgoing
            .try_send(serve::encode(CANCEL, self.stream, &[]));
    }
}

/// HTTP entry point for one listener. The first ticket URL is exchanged for a
/// cookie and a clean redirect; subsequent requests carry the addon request
/// unchanged apart from removing that ticket from a referer.
async fn serve_http(State(listener): State<Arc<BrowserListener>>, request: Request) -> Response {
    if listener.closed.load(Ordering::SeqCst) {
        return text(StatusCode::SERVICE_UNAVAILABLE, "the pane origin is closed");
    }
    let path = request.uri().path().to_string();
    let ticket_prefix = format!("/{}", listener.ticket);
    if path == ticket_prefix || path.starts_with(&format!("{ticket_prefix}/")) {
        let clean_path = path[ticket_prefix.len()..].to_string();
        let clean_path = if clean_path.is_empty() {
            "/".to_string()
        } else {
            clean_path
        };
        let target = match request.uri().query() {
            Some(query) => format!("{clean_path}?{query}"),
            None => clean_path,
        };
        let mut response = Response::builder()
            .status(StatusCode::SEE_OTHER)
            .header(header::LOCATION, target)
            .header(header::SET_COOKIE, listener.ticket_cookie())
            .header(header::CACHE_CONTROL, "no-store")
            // Do not send the ticket URL as a referer to the page or its assets.
            .header(header::REFERRER_POLICY, "no-referrer")
            .body(Body::empty())
            .unwrap_or_else(|_| text(StatusCode::INTERNAL_SERVER_ERROR, "cannot open origin"));
        response.headers_mut().remove(header::CONTENT_LENGTH);
        return response;
    }

    if !listener.has_ticket_cookie(request.headers()) {
        return text(
            StatusCode::UNAUTHORIZED,
            "open the pane URL again to authorize this browser origin",
        );
    }

    let (parts, body) = request.into_parts();
    let body = match axum::body::to_bytes(body, MAX_REQUEST_BODY).await {
        Ok(body) => body,
        Err(_) => return text(StatusCode::PAYLOAD_TOO_LARGE, "the request is too large"),
    };
    let path_and_query = parts
        .uri
        .path_and_query()
        .map(|target| target.as_str().to_string())
        .unwrap_or_else(|| "/".to_string());
    let head = ServeRequestHead {
        method: parts.method.as_str().to_string(),
        path: path_and_query,
        headers: request_headers(&parts.headers, &listener),
        origin: Some(listener.public_origin.clone()),
        key: listener.key.clone(),
    };
    match listener.exchange(head, body).await {
        Ok((head, frames, in_flight)) => {
            build_response(head, Body::from_stream(body_stream(frames, in_flight)))
        }
        Err(message) => text(StatusCode::BAD_GATEWAY, &message),
    }
}

fn request_headers(headers: &HeaderMap, listener: &BrowserListener) -> Vec<(String, String)> {
    let ticket_base = format!("{}/{}", listener.public_origin, listener.ticket);
    headers
        .iter()
        .filter(|(name, _)| {
            !matches!(
                name.as_str(),
                "content-length" | "transfer-encoding" | "connection"
            )
        })
        .filter_map(|(name, value)| {
            let value = value.to_str().unwrap_or_default();
            if name.as_str().eq_ignore_ascii_case("cookie") {
                // Cookies are shared by host across ports. Do not pass any
                // listener's ticket to the addon or, through it, to a site.
                let cookies: Vec<_> = value
                    .split(';')
                    .map(str::trim)
                    .filter(|part| !part.is_empty())
                    .filter(|part| {
                        let name = part
                            .split_once('=')
                            .map(|(name, _)| name.trim())
                            .unwrap_or(part);
                        !name.starts_with("zem_serve_")
                    })
                    .collect();
                if cookies.is_empty() {
                    return None;
                }
                return Some((name.as_str().to_string(), cookies.join("; ")));
            }
            let value = if name.as_str().eq_ignore_ascii_case("referer") {
                value.replace(&ticket_base, &listener.public_origin)
            } else {
                value.to_string()
            };
            Some((name.as_str().to_string(), value))
        })
        .collect()
}

fn body_stream(
    frames: mpsc::UnboundedReceiver<Frame>,
    in_flight: InFlight,
) -> impl futures_util::Stream<Item = Result<Bytes, std::io::Error>> {
    futures_util::stream::unfold(Some((frames, in_flight)), |state| async move {
        let (mut frames, mut in_flight) = state?;
        loop {
            match frames.recv().await {
                Some(frame) if frame.kind == RESPONSE_BODY => {
                    return Some((Ok(Bytes::from(frame.payload)), Some((frames, in_flight))));
                }
                Some(frame) if frame.kind == RESPONSE_END || frame.kind == ERROR => break,
                Some(_) => continue,
                None => break,
            }
        }
        in_flight.complete();
        None
    })
}

fn build_response(head: ServeResponseHead, body: Body) -> Response {
    let mut builder = Response::builder()
        .status(StatusCode::from_u16(head.status).unwrap_or(StatusCode::BAD_GATEWAY));
    for (name, value) in head.headers {
        if matches!(
            name.to_ascii_lowercase().as_str(),
            "connection"
                | "keep-alive"
                | "proxy-authenticate"
                | "proxy-authorization"
                | "te"
                | "trailer"
                | "transfer-encoding"
                | "upgrade"
                | "content-length"
                | "x-frame-options"
                | "content-security-policy"
                | "content-security-policy-report-only"
        ) {
            continue;
        }
        if let (Ok(name), Ok(value)) = (
            HeaderName::from_bytes(name.as_bytes()),
            HeaderValue::from_str(&value),
        ) {
            builder = builder.header(name, value);
        }
    }
    builder
        .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff")
        .body(body)
        .unwrap_or_else(|_| text(StatusCode::BAD_GATEWAY, "cannot build the response"))
}

fn text(status: StatusCode, message: &str) -> Response {
    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, "text/plain; charset=utf-8")
        .header(header::CACHE_CONTROL, "no-store")
        .body(Body::from(message.to_string()))
        .unwrap_or_else(|_| Response::new(Body::empty()))
}

/// Append already queued frames without waiting, keeping one addon RPC small.
fn batch_frames(first: Vec<u8>, queued: &mut mpsc::Receiver<Vec<u8>>) -> Vec<u8> {
    let mut data = first;
    while data.len() < MAX_BATCH_BYTES {
        match queued.try_recv() {
            Ok(next) => data.extend_from_slice(&next),
            Err(_) => break,
        }
    }
    data
}

fn valid_key(key: &str) -> Result<(), String> {
    if key.is_empty() || key.len() > MAX_KEY_LEN || key.chars().any(char::is_control) {
        return Err("that is not a key an origin can be opened for".to_string());
    }
    Ok(())
}

fn host_without_port(raw: &str) -> String {
    let raw = raw.trim();
    if let Some(rest) = raw.strip_prefix('[') {
        return rest.split(']').next().unwrap_or(rest).to_string();
    }
    match raw.rsplit_once(':') {
        Some((host, port)) if port.chars().all(|c| c.is_ascii_digit()) => host.to_string(),
        _ => raw.to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test_listener() -> Arc<BrowserListener> {
        Arc::new(BrowserListener {
            session: Weak::new(),
            key: Some("site".to_string()),
            ticket: "ticket".to_string(),
            port: 4100,
            public_origin: "http://127.0.0.1:4100".to_string(),
            ticket_origin: "http://127.0.0.1:4100/ticket".to_string(),
            closed: AtomicBool::new(false),
            server: Mutex::new(None),
        })
    }

    #[tokio::test]
    async fn ticket_is_exchanged_for_a_cookie_and_a_clean_redirect() {
        let response = serve_http(
            State(test_listener()),
            Request::builder()
                .uri("/ticket/proxy?url=https%3A%2F%2Fexample.com%2F")
                .body(Body::empty())
                .unwrap(),
        )
        .await;

        assert_eq!(response.status(), StatusCode::SEE_OTHER);
        assert_eq!(
            response.headers().get(header::LOCATION).unwrap(),
            "/proxy?url=https%3A%2F%2Fexample.com%2F"
        );
        let cookie = response
            .headers()
            .get(header::SET_COOKIE)
            .unwrap()
            .to_str()
            .unwrap();
        assert!(cookie.contains("zem_serve_ticket=ticket"));
        assert!(cookie.contains("HttpOnly"));
        assert!(!response
            .headers()
            .get(header::LOCATION)
            .unwrap()
            .to_str()
            .unwrap()
            .contains("ticket"));
    }

    #[test]
    fn forwarded_headers_remove_hop_by_hop_and_ticket_cookies() {
        let listener = test_listener();
        let mut headers = HeaderMap::new();
        headers.insert(header::CONTENT_LENGTH, HeaderValue::from_static("10"));
        headers.insert(
            header::TRANSFER_ENCODING,
            HeaderValue::from_static("chunked"),
        );
        headers.insert(header::CONNECTION, HeaderValue::from_static("keep-alive"));
        headers.insert(
            header::REFERER,
            HeaderValue::from_static("http://127.0.0.1:4100/ticket/docs"),
        );
        headers.insert(
            header::COOKIE,
            HeaderValue::from_static(
                "zem_serve_ticket=ticket; z.site.cookie=value; zem_serve_other=other",
            ),
        );

        let forwarded = request_headers(&headers, &listener);
        assert!(!forwarded.iter().any(|(name, _)| name == "content-length"));
        assert!(!forwarded
            .iter()
            .any(|(name, _)| name == "transfer-encoding"));
        assert!(!forwarded.iter().any(|(name, _)| name == "connection"));
        assert_eq!(
            forwarded
                .iter()
                .find(|(name, _)| name == "referer")
                .map(|(_, value)| value.as_str()),
            Some("http://127.0.0.1:4100/docs")
        );
        assert_eq!(
            forwarded
                .iter()
                .find(|(name, _)| name == "cookie")
                .map(|(_, value)| value.as_str()),
            Some("z.site.cookie=value")
        );
    }

    #[test]
    fn origin_keys_are_bounded_and_have_no_control_characters() {
        assert!(valid_key("https://example.com").is_ok());
        assert!(valid_key("").is_err());
        assert!(valid_key("bad\nkey").is_err());
        assert!(valid_key(&"x".repeat(MAX_KEY_LEN + 1)).is_err());
    }

    #[test]
    fn host_header_ports_are_not_part_of_the_public_host() {
        assert_eq!(host_without_port("127.0.0.1:50051"), "127.0.0.1");
        assert_eq!(host_without_port("example.test"), "example.test");
        assert_eq!(host_without_port("[::1]:50051"), "::1");
    }

    #[test]
    fn public_origin_uses_the_configured_port_template() {
        let config = ServeConfig {
            bind: "127.0.0.1:0".to_string(),
            public_url: Some("https://browser.example.com:{port}".to_string()),
        };
        let public = PublicContext {
            scheme: "http".to_string(),
            host: "127.0.0.1".to_string(),
        };
        assert_eq!(
            config.origin(&public, 4123).unwrap(),
            "https://browser.example.com:4123"
        );
    }

    #[test]
    fn public_origin_requires_a_port_placeholder() {
        let config = ServeConfig {
            bind: "127.0.0.1:0".to_string(),
            public_url: Some("https://browser.example.com".to_string()),
        };
        let public = PublicContext {
            scheme: "http".to_string(),
            host: "127.0.0.1".to_string(),
        };
        assert!(config.origin(&public, 4123).is_err());
    }

    #[test]
    fn queued_frames_are_batched_without_waiting() {
        let (tx, mut rx) = mpsc::channel(8);
        for stream in 1..=3u32 {
            tx.try_send(serve::encode(REQUEST_HEAD, stream, b"x"))
                .unwrap();
        }
        let first = rx.try_recv().unwrap();
        let batch = batch_frames(first, &mut rx);
        let frames = Decoder::default().push(&batch);
        assert_eq!(frames.len(), 3);
        assert!(rx.try_recv().is_err());
    }

    #[test]
    fn response_heads_do_not_reintroduce_hop_by_hop_headers() {
        let response = build_response(
            ServeResponseHead {
                status: 200,
                headers: vec![
                    ("content-type".to_string(), "text/plain".to_string()),
                    ("content-length".to_string(), "999".to_string()),
                    ("transfer-encoding".to_string(), "chunked".to_string()),
                    ("x-frame-options".to_string(), "DENY".to_string()),
                ],
            },
            Body::empty(),
        );
        assert!(response.headers().get(header::CONTENT_LENGTH).is_none());
        assert!(response.headers().get(header::TRANSFER_ENCODING).is_none());
        assert!(response.headers().get(header::X_FRAME_OPTIONS).is_none());
        assert_eq!(
            response.headers().get(header::CONTENT_TYPE).unwrap(),
            "text/plain"
        );
    }
}
