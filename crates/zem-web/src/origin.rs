//! A pane's local origins: the loopback HTTP origins a pane's iframe can load
//! from, with every request carried to the pane's addon over the pane stream.
//!
//! A pane that renders in an iframe needs a real origin to load from, and what
//! it shows usually lives on a network the machine running the app cannot
//! reach at all. So this host serves that origin itself and carries each
//! request through `/ws/panes/{id}/stream` to the addon that answers it: the
//! addon fetches on the server and streams the response back.
//!
//! Nothing here knows what a pane is showing. A request goes to the addon
//! exactly as the browser made it — method, path and query, headers, body —
//! and the answer is written back as it came. What a path stands for, which
//! URL it is really for, and what to answer when nothing can be served are the
//! addon's business (`zem_addon_sdk::Pane::serve`).
//!
//! One pane has one stream, and as many origins as its addon asks for. Every
//! origin is a port of its own, and the addon names the key it wants one for:
//! a browser pane asks for one origin per site, because a browser gives a
//! page's storage to its origin, and a page's storage has to still be there
//! when the pane is opened again. The port a key is served from is remembered
//! in a file, so the origin a key had last time is the origin it has next
//! time. A port that is taken — by another pane's origin, or by anything else
//! on this machine — is answered with a port of the OS's choosing instead, and
//! the key only moves when nothing of this host's was holding it.
//!
//! It lives here rather than in the desktop shell because this host is what
//! every client is served from: the shell loads its webview from it, and a
//! plain browser loads the app from the same origin. A pane therefore works in
//! both, and the shell keeps no origin of its own.
//!
//! An origin is a port of its own, never a path on the app's origin: a page
//! loaded from the app's own origin could read the app's storage and call the
//! server's API as this host, which is exactly what a page a pane fetched must
//! not be able to do.
//!
//! The framing is the shared addon protocol's (`zem_addon_protocol::serve`).

use std::collections::{HashMap, HashSet};
use std::fmt;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::body::{Body, Bytes};
use axum::extract::{Request, State};
use axum::http::{HeaderName, HeaderValue, StatusCode};
use axum::response::Response;
use axum::Router;
use futures_util::{SinkExt, StreamExt};
use serde::{Deserialize, Serialize};
use tokio::sync::mpsc;
use tokio::task::JoinHandle;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::http::{
    HeaderName as WsHeaderName, HeaderValue as WsHeaderValue,
};
use tokio_tungstenite::tungstenite::Message;

use zem_addon_protocol::serve::{
    self, Decoder, Frame, ServeError, ServeOrigin, ServeOriginRequest, ServeRequestHead,
    ServeResponseHead, ServeTunnelOpen, CANCEL, ERROR, ORIGIN, ORIGIN_REQUEST, ORIGIN_STREAM,
    REQUEST_BODY, REQUEST_END, REQUEST_HEAD, RESPONSE_BODY, RESPONSE_END, RESPONSE_HEAD,
    TUNNEL_CLOSE, TUNNEL_DATA, TUNNEL_OPEN, TUNNEL_OPENED,
};

use crate::serve::{credential_for, resolve_api, Proxy, ServeState};

/// The addon refuses request bodies above this, so there is no point in reading
/// more of one here.
const MAX_REQUEST_BODY: usize = 64 * 1024 * 1024;

/// How much of a request body goes out in one frame.
const CHUNK_LEN: usize = 64 * 1024;

/// How much already-queued frame data goes out in one socket message. Every
/// message is a serialized round trip to the addon, and a request's head, body
/// and end are usually queued together. The cap keeps one message well inside
/// the socket's frame limit once its bytes are written as a JSON array of
/// numbers; the frame that crosses the cap still goes out with the batch.
const MAX_BATCH_BYTES: usize = 512 * 1024;

/// How many origins one pane may serve at once. A pane that walks the web asks
/// for an origin per site it visits; the cap is what keeps a pane that never
/// closes from holding every port it ever used.
const MAX_LISTENERS: usize = 32;

/// How many keys keep their port across sessions. Beyond this the key that was
/// used longest ago is forgotten, and gets a port of the moment next time.
const MAX_REGISTRY: usize = 512;

/// How long a key may be. A key names an origin, not a URL, so this is only
/// here to keep an addon from writing a book into the registry.
const MAX_KEY_LEN: usize = 256;

fn lock<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// Append the frames already queued behind `first`, so one message carries a
/// whole request. Never waits: a frame that is not queued yet goes out in the
/// next message, so batching cannot delay anything.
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

/// The app's text colour, handed to the addon that answers a pane's origin.
///
/// A pane's iframe loads from this host's loopback origin, not from the app's,
/// so a page the addon renders itself — an error page, say — cannot read the
/// app's CSS variables. The app hands this over when it opens the origin.
#[derive(Debug, Clone, Default, Deserialize)]
pub struct Theme {
    #[serde(default)]
    pub foreground: String,
}

/// One pane's origins: the socket behind them plus every listener they serve.
pub(crate) struct Origin {
    /// Frames for the addon; the writer task turns them into pane-stream input.
    outgoing: mpsc::Sender<Vec<u8>>,
    /// One queue per in-flight request, unbounded so the reader never waits on
    /// one request: a bounded queue let a single slow request stall every other
    /// request of the pane, because the reader is the only thing that moves
    /// frames out of the socket. A request's queue holds its own response and
    /// ends with it; an entry whose receiver was dropped is removed by the
    /// reader on the next frame for it, so only a request that both finished
    /// and was abandoned outlives its response.
    pub(crate) pending: Arc<Mutex<HashMap<u32, mpsc::UnboundedSender<Frame>>>>,
    next_stream: AtomicU32,
    /// The origins this pane serves, by the key each was opened for. The origin
    /// a pane starts with was opened for no key at all.
    listeners: Mutex<HashMap<String, Listener>>,
    /// The ports this host's listeners hold, shared with every other pane's, so
    /// a port that is busy because another pane is using it is not mistaken for
    /// one something else has taken.
    held: Arc<Mutex<HashSet<u16>>>,
    /// One origin request at a time, so two requests for the same key cannot
    /// both bind a listener for it.
    opening: tokio::sync::Mutex<()>,
    /// Set when the pane's stream is gone: nothing this origin serves can be
    /// answered any more, and no new listener may be opened for it.
    pub(crate) closed: AtomicBool,
    tasks: Mutex<Vec<JoinHandle<()>>>,
    /// The listener servers, kept apart from the stream's tasks so shutting an
    /// origin down can wait for their sockets to close.
    servers: Mutex<Vec<JoinHandle<()>>>,
}

/// One origin a pane serves.
#[derive(Clone, Debug)]
struct Listener {
    port: u16,
    origin: String,
}

impl Origin {
    pub(crate) fn new(
        outgoing: mpsc::Sender<Vec<u8>>,
        held: Arc<Mutex<HashSet<u16>>>,
    ) -> Arc<Origin> {
        Arc::new(Origin {
            outgoing,
            pending: Arc::default(),
            next_stream: AtomicU32::new(1),
            listeners: Mutex::new(HashMap::new()),
            held,
            opening: tokio::sync::Mutex::new(()),
            closed: AtomicBool::new(false),
            tasks: Mutex::new(Vec::new()),
            servers: Mutex::new(Vec::new()),
        })
    }

    fn next_stream(&self) -> u32 {
        // Zero is never used, so a wrapped counter cannot collide with a stream
        // that is still open from the start of the counter's life.
        let stream = self.next_stream.fetch_add(1, Ordering::Relaxed);
        if stream == 0 {
            self.next_stream.store(2, Ordering::Relaxed);
            1
        } else {
            stream
        }
    }

    async fn send(&self, kind: u8, stream: u32, payload: &[u8]) -> Result<(), String> {
        self.outgoing
            .send(serve::encode(kind, stream, payload))
            .await
            .map_err(|_| "the pane origin is closed".to_string())
    }

    /// Tell the addon to abandon a request nobody is waiting for any more.
    /// Never blocks: a full queue means the addon is already behind, and the
    /// frames it has queued end the same way.
    fn cancel(&self, stream: u32) {
        let _ = self.outgoing.try_send(serve::encode(CANCEL, stream, &[]));
    }

    /// Stop serving this pane's origins. The listeners go first, and this waits
    /// until their sockets are really closed: a port only counts as free once
    /// that has happened, and the next pane asking for the same key is waiting
    /// for exactly that origin.
    async fn shutdown(&self) {
        self.closed.store(true, Ordering::SeqCst);
        // An origin that is being opened right now finishes first, so nothing
        // is registered behind this one's back.
        let _opening = self.opening.lock().await;
        let servers: Vec<JoinHandle<()>> = lock(&self.servers).drain(..).collect();
        for server in &servers {
            server.abort();
        }
        for server in servers {
            let _ = server.await;
        }
        for task in lock(&self.tasks).drain(..) {
            task.abort();
        }
        // Dropping the senders ends every request that is still waiting.
        lock(&self.pending).clear();
        let mut held = lock(&self.held);
        for (_, listener) in lock(&self.listeners).drain() {
            held.remove(&listener.port);
        }
    }
}

/// A request this host is still waiting on. Dropping it takes the request out
/// of the origin's queues, and — unless it was completed — tells the addon to
/// stop working on it, so a page the browser navigated away from is not
/// fetched to its last byte for nobody.
struct InFlight {
    origin: Arc<Origin>,
    stream: u32,
    completed: bool,
}

impl InFlight {
    /// The addon is done with this request, one way or another: nothing is
    /// left to cancel.
    fn complete(&mut self) {
        self.completed = true;
        lock(&self.origin.pending).remove(&self.stream);
    }
}

impl Drop for InFlight {
    fn drop(&mut self) {
        if !self.completed {
            lock(&self.origin.pending).remove(&self.stream);
            self.origin.cancel(self.stream);
        }
    }
}

/// Every pane's origins, keyed by pane id.
///
/// A pane id holds one slot, which is either an open that has not landed yet or
/// the origin that did. The generation decides which open may land: a pane that
/// is closed, or opened again, while its open is still in flight leaves nothing
/// behind — the open that is no longer current shuts its own origin down
/// instead of inserting it, so no listener outlives the pane it was opened for.
#[derive(Default)]
pub struct Origins {
    slots: Mutex<HashMap<i32, Slot>>,
    next_generation: AtomicU64,
    registry: Registry,
    held: Arc<Mutex<HashSet<u16>>>,
}

/// Which port each key's origin is served from, kept across sessions.
///
/// A browser gives a page's storage to its origin, and an origin here is a
/// loopback port. Keeping a key on the port it had means the storage a page
/// wrote is still there when the pane is opened again, which is what a login
/// kept in web storage needs.
struct Registry {
    path: Option<PathBuf>,
    entries: Mutex<HashMap<String, Entry>>,
    clock: AtomicU64,
}

impl Default for Registry {
    /// A registry that remembers nothing beyond the life of the process.
    fn default() -> Self {
        Self {
            path: None,
            entries: Mutex::new(HashMap::new()),
            clock: AtomicU64::new(0),
        }
    }
}

#[derive(Clone, Copy, Serialize, Deserialize)]
struct Entry {
    port: u16,
    /// When the key was last asked for, so the registry forgets the keys that
    /// have gone quiet rather than the ones still in use.
    used: u64,
}

#[derive(Serialize, Deserialize)]
struct RegistryFile {
    origins: HashMap<String, Entry>,
}

impl Registry {
    fn load(path: &Path) -> Self {
        let entries = std::fs::read(path)
            .ok()
            .and_then(|bytes| serde_json::from_slice::<RegistryFile>(&bytes).ok())
            .map(|file| file.origins)
            .unwrap_or_default();
        let clock = entries.values().map(|entry| entry.used).max().unwrap_or(0);
        Self {
            path: Some(path.to_path_buf()),
            entries: Mutex::new(entries),
            clock: AtomicU64::new(clock),
        }
    }

    fn tick(&self) -> u64 {
        self.clock.fetch_add(1, Ordering::Relaxed) + 1
    }

    fn port_for(&self, key: &str) -> Option<u16> {
        lock(&self.entries).get(key).map(|entry| entry.port)
    }

    /// Mark a key as used. Only in memory: the file is written when a port
    /// changes, and it carries these stamps with it.
    fn touch(&self, key: &str) {
        let used = self.tick();
        if let Some(entry) = lock(&self.entries).get_mut(key) {
            entry.used = used;
        }
    }

    fn is_another_keys_port(&self, port: u16, key: &str) -> bool {
        lock(&self.entries)
            .iter()
            .any(|(other, entry)| other != key && entry.port == port)
    }

    /// Give a key a port to come back to, and write the registry out.
    fn remember(&self, key: &str, port: u16) {
        let used = self.tick();
        {
            let mut entries = lock(&self.entries);
            entries.insert(key.to_string(), Entry { port, used });
            if entries.len() > MAX_REGISTRY {
                let mut by_age: Vec<(String, u64)> = entries
                    .iter()
                    .map(|(key, entry)| (key.clone(), entry.used))
                    .collect();
                by_age.sort_by_key(|(_, used)| *used);
                for (key, _) in by_age.into_iter().take(entries.len() - MAX_REGISTRY) {
                    entries.remove(&key);
                }
            }
        }
        self.save();
    }

    fn save(&self) {
        let Some(path) = &self.path else {
            return;
        };
        let file = RegistryFile {
            origins: lock(&self.entries).clone(),
        };
        let Ok(bytes) = serde_json::to_vec_pretty(&file) else {
            return;
        };
        // Written beside the file and moved over it, so a crash halfway through
        // leaves the registry that was there before rather than half of one.
        let temporary = path.with_extension("json.tmp");
        if std::fs::write(&temporary, bytes).is_ok() {
            let _ = std::fs::rename(&temporary, path);
        }
    }
}

/// What a pane id holds: an open in flight, or the origin that landed.
enum Slot {
    Opening(u64),
    Open {
        generation: u64,
        origin: Arc<Origin>,
    },
}

impl Origins {
    /// Origins that remember, in `path`, which port each key is served from —
    /// so the origin a key had last time is the origin it has next time.
    pub fn with_registry(path: impl Into<PathBuf>) -> Self {
        let path = path.into();
        Self {
            registry: Registry::load(&path),
            ..Self::default()
        }
    }
    /// Take the pane's slot for a new open, and answer with the generation that
    /// may land in it and the origin it replaces. An open that is still in
    /// flight is superseded: it will find it is no longer current when it tries
    /// to land, and shut itself down.
    pub(crate) fn begin(&self, pane_id: i32) -> (u64, Option<Arc<Origin>>) {
        let generation = self.next_generation.fetch_add(1, Ordering::Relaxed);
        let mut slots = lock(&self.slots);
        let replaced = match slots.insert(pane_id, Slot::Opening(generation)) {
            Some(Slot::Open { origin, .. }) => Some(origin),
            Some(Slot::Opening(_)) | None => None,
        };
        (generation, replaced)
    }

    /// Land an origin in the slot its open took, unless the pane has been closed
    /// or opened again since. `false` means the origin is the caller's alone and
    /// has to be shut down.
    pub(crate) fn land(&self, pane_id: i32, generation: u64, origin: &Arc<Origin>) -> bool {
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
                    origin: Arc::clone(origin),
                },
            );
        }
        current
    }

    /// Drop the slot an open took when it failed, if it is still that open's.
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

    /// Retire whatever the pane holds: its origin, or the open in flight, which
    /// can then no longer land.
    fn retire(&self, pane_id: i32) -> Option<Arc<Origin>> {
        match lock(&self.slots).remove(&pane_id) {
            Some(Slot::Open { origin, .. }) => Some(origin),
            Some(Slot::Opening(_)) | None => None,
        }
    }

    /// The origin a pane holds, if it has landed. An open still in flight has
    /// no stream to carry anything yet, so it is not one.
    pub(crate) fn get(&self, pane_id: i32) -> Option<Arc<Origin>> {
        match lock(&self.slots).get(&pane_id) {
            Some(Slot::Open { origin, .. }) => Some(Arc::clone(origin)),
            Some(Slot::Opening(_)) | None => None,
        }
    }

    /// Retire the origin a generation landed, if it is still the pane's. An
    /// origin that has been replaced since is left alone.
    fn end(&self, pane_id: i32, generation: u64) -> Option<Arc<Origin>> {
        let mut slots = lock(&self.slots);
        let current = matches!(
            slots.get(&pane_id),
            Some(Slot::Open { generation: landed, .. }) if *landed == generation
        );
        if !current {
            return None;
        }
        match slots.remove(&pane_id) {
            Some(Slot::Open { origin, .. }) => Some(origin),
            Some(Slot::Opening(_)) | None => None,
        }
    }
}

impl fmt::Debug for Origins {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let open = lock(&self.slots)
            .values()
            .filter(|slot| matches!(slot, Slot::Open { .. }))
            .count();
        write!(f, "Origins({open} open)")
    }
}

/// The pane's stream ended, from either side of it: retire the origin it
/// carried, unless the pane has been opened again since. The flag covers the
/// window in which the stream dies before the origin has landed in its slot —
/// the reaper finds nothing to retire then, and the open that is still landing
/// sees the flag and retires itself.
async fn end_stream(origins: &Origins, pane_id: i32, generation: u64, ended: &AtomicBool) {
    ended.store(true, Ordering::SeqCst);
    if let Some(origin) = origins.end(pane_id, generation) {
        origin.shutdown().await;
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OriginInfo {
    base_url: String,
    port: u16,
}

/// The pane stream this origin runs over.
///
/// The server mounts its WebSocket routes at `/ws` (`crates/zem/src/api/mod.rs`),
/// not under `/api` — the same path the terminal pane opens
/// (`base/src/panes/terminal/ws-pty-transport.ts`).
fn stream_url(server_url: &str, pane_id: i32, token: &str) -> String {
    let base = server_url.trim_end_matches('/').replacen("http", "ws", 1);
    format!("{base}/ws/panes/{pane_id}/stream?token={token}")
}

/// Ask the server for the one-time token that opens this pane's stream.
///
/// The pane never sees it: this host mints it with the credential it was paired
/// with, exactly as it forwards every other call to the server.
async fn mint_stream_token(
    proxy: &Proxy,
    credential: Option<&str>,
    pane_id: i32,
) -> Result<String, String> {
    #[derive(Deserialize)]
    struct TokenResponse {
        token: String,
    }

    let url = format!("{}/api/auth/ws-token", proxy.base.trim_end_matches('/'));
    let mut request = proxy
        .client
        .post(url)
        .json(&serde_json::json!({ "kind": "pane", "resource_id": pane_id }));
    if let Some(credential) = credential {
        request = request.header(
            axum::http::header::AUTHORIZATION,
            format!("Bearer {credential}"),
        );
    }

    let response = request
        .send()
        .await
        .map_err(|error| format!("cannot reach the server to open the pane origin: {error}"))?;
    let status = response.status();
    if !status.is_success() {
        let body = response.text().await.unwrap_or_default();
        return Err(format!(
            "the server refused a stream token for this pane: {status} {}",
            body.trim()
        ));
    }
    response
        .json::<TokenResponse>()
        .await
        .map(|body| body.token)
        .map_err(|error| format!("the server sent a malformed stream token: {error}"))
}

/// Open a pane's origin and start serving it.
pub async fn open(state: &ServeState, pane_id: i32, theme: Theme) -> Result<OriginInfo, String> {
    // A remount opens the pane's origin again; the previous one would keep
    // serving the same pane id's stream. Taking the slot first also settles an
    // open that is still in flight for this pane: it is no longer current, so it
    // shuts its own origin down rather than leaving a listener behind.
    let (generation, replaced) = state.origins.begin(pane_id);
    if let Some(origin) = replaced {
        origin.shutdown().await;
    }
    match connect(state, pane_id, &theme, generation).await {
        Ok(info) => Ok(info),
        Err(message) => {
            state.origins.abandon(pane_id, generation);
            Err(message)
        }
    }
}

/// Everything an open does once it holds the pane's slot: reach the server,
/// attach to the pane's stream, and serve the pane's origin from a port of its
/// own.
async fn connect(
    state: &ServeState,
    pane_id: i32,
    theme: &Theme,
    generation: u64,
) -> Result<OriginInfo, String> {
    let proxy = resolve_api(state)
        .await?
        .ok_or_else(|| "this host is not connected to a server".to_string())?;
    let credential = credential_for(state, &proxy).await?;
    let token = mint_stream_token(&proxy, credential.as_deref(), pane_id).await?;

    let mut request = stream_url(&proxy.base, pane_id, &token)
        .into_client_request()
        .map_err(|error| format!("cannot build the pane stream request: {error}"))?;
    if let Some(credential) = &credential {
        if let (Ok(name), Ok(value)) = (
            WsHeaderName::from_bytes(b"authorization"),
            WsHeaderValue::from_str(&format!("Bearer {credential}")),
        ) {
            request.headers_mut().insert(name, value);
        }
    }

    let (socket, _response) = tokio_tungstenite::connect_async(request)
        .await
        .map_err(|error| match &error {
            tokio_tungstenite::tungstenite::Error::Http(response) => {
                let body = response
                    .body()
                    .as_deref()
                    .map(|bytes| String::from_utf8_lossy(bytes).trim().to_string())
                    .unwrap_or_default();
                format!(
                    "cannot open the pane stream: the server answered {} {body}",
                    response.status()
                )
            }
            other => format!("cannot open the pane stream: {other}"),
        })?;
    let (mut write, mut read) = socket.split();

    // The stream only starts once it has been told who is attaching.
    let init = serde_json::json!({
        "pane_id": pane_id,
        "kind": "init",
        "data": b"{}".to_vec(),
    });
    write
        .send(Message::Text(init.to_string().into()))
        .await
        .map_err(|error| format!("cannot start the pane stream: {error}"))?;

    let (outgoing, mut outgoing_rx) = mpsc::channel::<Vec<u8>>(256);
    let origin = Origin::new(outgoing, Arc::clone(&state.origins.held));

    // Set when the pane's stream ends, from either side of it. Whoever sees it
    // first retires the origin; the flag covers the window in which the stream
    // dies before the origin has landed in its slot.
    let ended = Arc::new(AtomicBool::new(false));

    let writer_origins = Arc::clone(&state.origins);
    let writer_ended = Arc::clone(&ended);
    let writer = tokio::spawn(async move {
        while let Some(first) = outgoing_rx.recv().await {
            let input = serde_json::json!({
                "pane_id": pane_id,
                "kind": "input",
                "data": batch_frames(first, &mut outgoing_rx),
            });
            if write
                .send(Message::Text(input.to_string().into()))
                .await
                .is_err()
            {
                break;
            }
        }
        // The socket is gone, so nothing this origin serves can be answered.
        end_stream(&writer_origins, pane_id, generation, &writer_ended).await;
    });

    let reader_pane = Arc::clone(&origin);
    let reader_origins = Arc::clone(&state.origins);
    let reader_ended = Arc::clone(&ended);
    let reader_theme = theme.clone();
    let reader = tokio::spawn(async move {
        let mut decoder = Decoder::default();
        while let Some(Ok(message)) = read.next().await {
            match message {
                Message::Binary(bytes) => {
                    for frame in decoder.push(&bytes) {
                        if frame.kind == ORIGIN_REQUEST {
                            // The addon wants an origin of its own. Answering
                            // binds a port, which must never hold the reader
                            // up: it is the only thing moving frames out of
                            // this socket.
                            let pane = Arc::clone(&reader_pane);
                            let origins = Arc::clone(&reader_origins);
                            let theme = reader_theme.clone();
                            let stream = frame.stream;
                            let payload = frame.payload;
                            tokio::spawn(async move {
                                let answer = answer_origin_request(
                                    &origins, &pane, &theme, stream, &payload,
                                )
                                .await;
                                let _ = pane.outgoing.send(answer).await;
                            });
                            continue;
                        }
                        let stream = frame.stream;
                        let sender = lock(&reader_pane.pending).get(&stream).cloned();
                        if let Some(sender) = sender {
                            // Never awaited: one request that stopped reading
                            // used to hold every other request of this pane
                            // behind it. A request that is gone takes its
                            // frames with it.
                            if sender.send(frame).is_err() {
                                // The browser hung up on this response, so
                                // nothing will ever read it again.
                                lock(&reader_pane.pending).remove(&stream);
                            }
                        }
                    }
                }
                // Control messages (an exit, an error) end the stream; every
                // request still waiting is failed by dropping the senders.
                Message::Close(_) => break,
                _ => {}
            }
        }
        lock(&reader_pane.pending).clear();
        // The stream ended, so the pane's origin has nothing left to carry to.
        end_stream(&reader_origins, pane_id, generation, &reader_ended).await;
    });

    lock(&origin.tasks).push(writer);
    lock(&origin.tasks).push(reader);

    // The origin every pane starts with. The addon asks for the others, one per
    // key, as it needs them.
    let listener = match open_listener(&state.origins, &origin, None).await {
        Ok(listener) => listener,
        Err(message) => {
            // The stream's own tasks are already running: they go with it.
            origin.shutdown().await;
            return Err(message);
        }
    };

    // Tell the addon which origin it is answering for, and what the app's text
    // colour is: it renders pages of its own on this origin, where the app's
    // own CSS cannot be read. It goes out on the same queue as every request,
    // before the first one can exist — the app learns the port from the answer
    // below.
    if origin
        .outgoing
        .send(announce(&listener.origin, None, theme))
        .await
        .is_err()
    {
        origin.shutdown().await;
        return Err("the pane stream closed while the origin was opening".to_string());
    }

    // Land it, unless the pane was closed or opened again while this open was in
    // flight: then the origin is this call's alone and must not outlive it.
    if !state.origins.land(pane_id, generation, &origin) {
        origin.shutdown().await;
        return Err("the pane origin was closed while it was opening".to_string());
    }
    // The stream can die before the origin lands, in which case the reaper found
    // nothing to retire: retire it here, so no listener is left behind.
    if ended.load(Ordering::SeqCst) {
        if let Some(origin) = state.origins.end(pane_id, generation) {
            origin.shutdown().await;
        }
        return Err("the pane origin closed while it was opening".to_string());
    }

    Ok(OriginInfo {
        base_url: listener.origin,
        port: listener.port,
    })
}

/// Close a pane's origins. An open still in flight for the pane loses its slot,
/// so it cannot land.
pub async fn close(state: &ServeState, pane_id: i32) {
    if let Some(origin) = state.origins.retire(pane_id) {
        origin.shutdown().await;
    }
}

/// How long a tunnel waits for the addon to hold a socket to the host it was
/// asked for. The addon answers as soon as it has connected or failed, so this
/// is only what a pane whose addon has gone quiet costs.
const TUNNEL_OPEN_TIMEOUT: Duration = Duration::from_secs(10);

/// What the far end of a tunnel sent.
#[derive(Debug)]
pub(crate) enum TunnelEvent {
    Data(Vec<u8>),
    /// The far end closed, or the addon ended the tunnel.
    Closed,
    /// The addon could not reach the host, or said why it will not.
    Failed(String),
}

/// The half of a tunnel that writes to the far end.
pub(crate) struct TunnelSender {
    origin: Arc<Origin>,
    stream: u32,
}

impl TunnelSender {
    /// Send bytes to the far end.
    pub(crate) async fn send(&self, bytes: &[u8]) -> Result<(), String> {
        self.origin.send(TUNNEL_DATA, self.stream, bytes).await
    }

    /// Say this side will send nothing more. The far end may still send.
    pub(crate) async fn close(&self) -> Result<(), String> {
        self.origin.send(TUNNEL_CLOSE, self.stream, &[]).await
    }
}

/// The half of a tunnel that reads from the far end. Dropping it takes the
/// tunnel's stream out of the origin, so nothing is carried for a reader that
/// has gone.
pub(crate) struct TunnelReceiver {
    origin: Arc<Origin>,
    stream: u32,
    frames: mpsc::UnboundedReceiver<Frame>,
}

impl TunnelReceiver {
    /// The next thing the far end sent, or the end of the tunnel.
    pub(crate) async fn recv(&mut self) -> TunnelEvent {
        loop {
            match self.frames.recv().await {
                Some(frame) if frame.kind == TUNNEL_DATA => {
                    return TunnelEvent::Data(frame.payload)
                }
                Some(frame) if frame.kind == TUNNEL_CLOSE => return TunnelEvent::Closed,
                Some(frame) if frame.kind == ERROR => {
                    let message = serde_json::from_slice::<ServeError>(&frame.payload)
                        .map(|error| error.message)
                        .unwrap_or_else(|_| "the addon refused the tunnel".to_string());
                    return TunnelEvent::Failed(message);
                }
                // The pane's stream ended, so nothing will ever arrive.
                None => return TunnelEvent::Closed,
                // A frame for this stream that is none of a tunnel's: there is
                // nothing to hand back, so keep reading rather than end a
                // tunnel that is still carrying bytes.
                Some(_) => continue,
            }
        }
    }
}

impl Drop for TunnelReceiver {
    fn drop(&mut self) {
        lock(&self.origin.pending).remove(&self.stream);
    }
}

/// Open a tunnel from a pane's addon to `host:port`.
///
/// The addon is the side of a pane that can reach the network its content lives
/// on, so the socket is opened there and this host only carries the bytes. What
/// a client does with such a socket is its own business: nothing here reads it.
///
/// A pane's tunnels ride the stream its origin already has, so a pane with no
/// origin open has nowhere to carry one.
pub(crate) async fn tunnel(
    origin: &Arc<Origin>,
    host: &str,
    port: u16,
) -> Result<(TunnelSender, TunnelReceiver), String> {
    if origin.closed.load(Ordering::SeqCst) {
        return Err("the pane origin is closed".to_string());
    }
    let stream = origin.next_stream();
    let (tx, mut frames) = mpsc::unbounded_channel::<Frame>();
    lock(&origin.pending).insert(stream, tx);

    let payload = serde_json::to_vec(&ServeTunnelOpen {
        host: host.to_string(),
        port,
    })
    .unwrap_or_default();
    if let Err(message) = origin.send(TUNNEL_OPEN, stream, &payload).await {
        lock(&origin.pending).remove(&stream);
        return Err(message);
    }

    let refused = |origin: &Arc<Origin>, message: String| {
        lock(&origin.pending).remove(&stream);
        Err(message)
    };
    match tokio::time::timeout(TUNNEL_OPEN_TIMEOUT, frames.recv()).await {
        Ok(Some(frame)) if frame.kind == TUNNEL_OPENED => Ok((
            TunnelSender {
                origin: Arc::clone(origin),
                stream,
            },
            TunnelReceiver {
                origin: Arc::clone(origin),
                stream,
                frames,
            },
        )),
        Ok(Some(frame)) if frame.kind == ERROR => {
            let message = serde_json::from_slice::<ServeError>(&frame.payload)
                .map(|error| error.message)
                .unwrap_or_else(|_| "the addon refused the tunnel".to_string());
            refused(origin, message)
        }
        Ok(Some(_)) => refused(
            origin,
            "the addon answered a tunnel with something else".to_string(),
        ),
        Ok(None) => refused(origin, "the pane origin closed".to_string()),
        Err(_) => refused(origin, "the addon did not open the tunnel".to_string()),
    }
}

/// The frame that tells the addon which origin it is answering for, and what
/// the app's text colour is. Sent on stream zero, where no request is.
fn announce(origin: &str, key: Option<&str>, theme: &Theme) -> Vec<u8> {
    serve::encode(
        ORIGIN,
        ORIGIN_STREAM,
        &origin_payload(origin, key, theme),
    )
}

fn origin_payload(origin: &str, key: Option<&str>, theme: &Theme) -> Vec<u8> {
    let payload = ServeOrigin {
        origin: origin.to_string(),
        foreground: Some(theme.foreground.clone()).filter(|foreground| !foreground.is_empty()),
        key: key.map(str::to_string),
    };
    serde_json::to_vec(&payload).unwrap_or_default()
}

/// Answer an addon's request for an origin, on the stream it asked on: the
/// origin this host serves for that key, or why it cannot serve one.
async fn answer_origin_request(
    origins: &Origins,
    pane: &Arc<Origin>,
    theme: &Theme,
    stream: u32,
    payload: &[u8],
) -> Vec<u8> {
    let refused = |message: String| {
        serve::encode(
            ERROR,
            stream,
            &serde_json::to_vec(&ServeError { message }).unwrap_or_default(),
        )
    };
    let Ok(request) = serde_json::from_slice::<ServeOriginRequest>(payload) else {
        return refused("the origin request was malformed".to_string());
    };
    if let Err(message) = valid_key(&request.key) {
        return refused(message);
    }
    match open_listener(origins, pane, Some(&request.key)).await {
        Ok(listener) => serve::encode(
            ORIGIN,
            stream,
            &origin_payload(&listener.origin, Some(&request.key), theme),
        ),
        Err(message) => refused(message),
    }
}

fn valid_key(key: &str) -> Result<(), String> {
    if key.is_empty() || key.len() > MAX_KEY_LEN || key.chars().any(char::is_control) {
        return Err("that is not a key an origin can be opened for".to_string());
    }
    Ok(())
}

/// Serve one more origin for a pane, on the pane's own stream.
///
/// Asking twice for the same key answers with the origin that is already being
/// served, so an addon that asks from two places at once gets one origin.
async fn open_listener(
    origins: &Origins,
    pane: &Arc<Origin>,
    key: Option<&str>,
) -> Result<Listener, String> {
    // One at a time, so two requests for the same key cannot both bind a port
    // for it and leave one listener nobody will ever ask for again.
    let _opening = pane.opening.lock().await;
    if pane.closed.load(Ordering::SeqCst) {
        return Err("the pane origin is closed".to_string());
    }

    let slot = key.unwrap_or("").to_string();
    if let Some(listener) = lock(&pane.listeners).get(&slot) {
        return Ok(listener.clone());
    }
    if lock(&pane.listeners).len() >= MAX_LISTENERS {
        return Err("this pane is already serving too many origins".to_string());
    }

    let (listener, port) = bind_origin(origins, key).await?;
    lock(&pane.held).insert(port);

    let origin = format!("http://127.0.0.1:{port}");
    let state = ListenerState {
        pane: Arc::clone(pane),
        origin: origin.clone(),
        key: key.map(str::to_string),
    };
    let server = tokio::spawn(async move {
        let app = Router::new().fallback(serve).with_state(state);
        let _ = axum::serve(listener, app).await;
    });
    lock(&pane.servers).push(server);

    let listener = Listener { port, origin };
    lock(&pane.listeners).insert(slot, listener.clone());
    Ok(listener)
}

/// Bind the port a key's origin is served from: the one it had last time when
/// that port is free, and a port of the OS's choosing when it is not.
async fn bind_origin(
    origins: &Origins,
    key: Option<&str>,
) -> Result<(tokio::net::TcpListener, u16), String> {
    let remembered = key.and_then(|key| origins.registry.port_for(key));
    if let (Some(key), Some(port)) = (key, remembered) {
        // A port this host's own listeners hold is busy for now, not for good:
        // a pane that is closing gives the key's origin back, so it is worth
        // waiting a moment for it rather than moving the key to another port
        // and leaving the storage on the old one behind.
        for attempt in 0..4 {
            if let Ok(listener) = tokio::net::TcpListener::bind(("127.0.0.1", port)).await {
                origins.registry.touch(key);
                return Ok((listener, port));
            }
            if !lock(&origins.held).contains(&port) {
                break;
            }
            tokio::time::sleep(std::time::Duration::from_millis(25 * (attempt + 1))).await;
        }
    }

    // A port of the OS's choosing — but not one another key is waiting to come
    // back to, even though nothing is holding it right now: a pane's first
    // origin squatting there would keep that site from its own origin for as
    // long as the pane lives.
    let mut taken = None;
    for _ in 0..8 {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
            .await
            .map_err(|error| format!("cannot bind the pane origin: {error}"))?;
        let port = listener
            .local_addr()
            .map_err(|error| format!("cannot read the pane origin port: {error}"))?
            .port();
        if origins.registry.is_another_keys_port(port, key.unwrap_or("")) {
            taken = Some((listener, port));
            continue;
        }
        let Some(key) = key else {
            return Ok((listener, port));
        };
        // A port this host's own listeners hold is only busy for now: the key
        // keeps the port it had, so the next pane to ask for it gets that
        // origin — and the storage on it — back. Anything else has taken the
        // port for good, so the key moves to the port it can have.
        let ours = remembered.is_some_and(|remembered| lock(&origins.held).contains(&remembered));
        if !ours {
            origins.registry.remember(key, port);
        }
        return Ok((listener, port));
    }
    // Every port the OS offered is one a key is waiting for. Taking it is still
    // better than serving nothing: that key falls back to a port of its own.
    taken.ok_or_else(|| "cannot bind the pane origin".to_string())
}

/// What the listener that took a request knows about it: which pane's stream
/// answers it, and which of that pane's origins it arrived on.
#[derive(Clone)]
struct ListenerState {
    pane: Arc<Origin>,
    origin: String,
    key: Option<String>,
}

/// Serve one request on one of a pane's origins: hand it to the addon as the
/// browser made it, and write the answer back.
async fn serve(State(state): State<ListenerState>, request: Request) -> Response {
    let (parts, body) = request.into_parts();

    let body = match axum::body::to_bytes(body, MAX_REQUEST_BODY).await {
        Ok(body) => body,
        Err(_) => {
            return transport_error(StatusCode::PAYLOAD_TOO_LARGE, "the request is too large")
        }
    };

    let head = ServeRequestHead {
        method: parts.method.as_str().to_string(),
        // The request target as the browser wrote it: the path, and the query
        // when there is one. Placing it is the addon's job.
        path: parts
            .uri
            .path_and_query()
            .map(|target| target.as_str().to_string())
            .unwrap_or_else(|| "/".to_string()),
        headers: parts
            .headers
            .iter()
            .map(|(name, value)| {
                (
                    name.as_str().to_string(),
                    value.to_str().unwrap_or_default().to_string(),
                )
            })
            .collect(),
        // A pane can be serving several origins at once, so the addon is told
        // which of them this request came in on.
        origin: Some(state.origin.clone()),
        key: state.key.clone(),
    };

    match exchange(&state.pane, &head, &body).await {
        // Nothing is collected here: the body is pulled out of the stream as it
        // arrives, so a large answer is written to the browser while the rest of
        // it is still coming down the socket.
        Ok((response, frames, in_flight)) => {
            build_response(response, Body::from_stream(body_stream(frames, in_flight)))
        }
        Err(message) => transport_error(StatusCode::BAD_GATEWAY, &message),
    }
}

/// One request through the origin: send it, wait for the response head, and
/// hand back the receiver its body will arrive on.
async fn exchange(
    origin: &Arc<Origin>,
    head: &ServeRequestHead,
    body: &Bytes,
) -> Result<(ServeResponseHead, mpsc::UnboundedReceiver<Frame>, InFlight), String> {
    let stream = origin.next_stream();
    let (tx, mut frames) = mpsc::unbounded_channel::<Frame>();
    lock(&origin.pending).insert(stream, tx);
    let mut in_flight = InFlight {
        origin: Arc::clone(origin),
        stream,
        completed: false,
    };

    let sent = async {
        origin
            .send(
                REQUEST_HEAD,
                stream,
                &serde_json::to_vec(head).unwrap_or_default(),
            )
            .await?;
        for chunk in body.chunks(CHUNK_LEN) {
            origin.send(REQUEST_BODY, stream, chunk).await?;
        }
        origin.send(REQUEST_END, stream, &[]).await
    }
    .await;

    if let Err(message) = sent {
        in_flight.complete();
        return Err(message);
    }

    match frames.recv().await {
        Some(frame) if frame.kind == RESPONSE_HEAD => {
            match serde_json::from_slice::<ServeResponseHead>(&frame.payload) {
                Ok(head) => Ok((head, frames, in_flight)),
                Err(error) => {
                    in_flight.complete();
                    Err(format!("the addon sent a malformed response: {error}"))
                }
            }
        }
        Some(frame) if frame.kind == ERROR => {
            in_flight.complete();
            let message = serde_json::from_slice::<ServeError>(&frame.payload)
                .map(|payload| payload.message)
                .unwrap_or_else(|_| "the addon refused the request".to_string());
            Err(message)
        }
        _ => {
            in_flight.complete();
            Err("the pane origin closed".to_string())
        }
    }
}

/// The response body, frame by frame, as the addon sends it.
///
/// The request is taken out of `pending` when the stream ends — which also
/// covers the browser hanging up mid-download, because dropping the stream
/// drops the [`InFlight`] and the addon is told to stop.
fn body_stream(
    frames: mpsc::UnboundedReceiver<Frame>,
    in_flight: InFlight,
) -> impl futures_util::Stream<Item = Result<Bytes, std::io::Error>> {
    futures_util::stream::unfold(Some((frames, in_flight)), |state| async move {
        let (mut frames, mut in_flight) = state?;
        loop {
            match frames.recv().await {
                Some(frame) if frame.kind == RESPONSE_BODY => {
                    return Some((
                        Ok(Bytes::from(frame.payload)),
                        Some((frames, in_flight)),
                    ));
                }
                // The body is complete, or the addon could not finish it.
                // Either way nothing more is coming for this request, and
                // ending the stream is the only honest signal left: the
                // head has already gone out, so the browser sees a
                // truncated body rather than a padded one.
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
        if let (Ok(name), Ok(value)) = (
            HeaderName::from_bytes(name.as_bytes()),
            HeaderValue::from_str(&value),
        ) {
            builder = builder.header(name, value);
        }
    }
    builder.body(body).unwrap_or_else(|_| {
        transport_error(StatusCode::BAD_GATEWAY, "cannot build the response")
    })
}

/// The answer to a request this host could not carry at all — a body too large
/// to read, or an addon that never answered. Plain text: what a pane shows is
/// the addon's business, and this host has no page of its own to offer.
fn transport_error(status: StatusCode, message: &str) -> Response {
    Response::builder()
        .status(status)
        .header(axum::http::header::CONTENT_TYPE, "text/plain; charset=utf-8")
        .body(Body::from(message.to_string()))
        .unwrap_or_else(|_| {
            Response::builder()
                .status(status)
                .body(Body::empty())
                .unwrap()
        })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::TcpListener;

    #[test]
    fn opens_the_servers_pane_stream() {
        // The server mounts its sockets at `/ws`; `/api/ws/...` is a 404.
        assert_eq!(
            stream_url("http://127.0.0.1:50051/", 7, "abc"),
            "ws://127.0.0.1:50051/ws/panes/7/stream?token=abc"
        );
        assert_eq!(
            stream_url("https://example.test", 1, "t"),
            "wss://example.test/ws/panes/1/stream?token=t"
        );
    }

    #[test]
    fn queued_frames_go_out_in_one_message() {
        let (tx, mut rx) = mpsc::channel::<Vec<u8>>(8);
        for stream in 1..=4u32 {
            tx.try_send(serve::encode(REQUEST_HEAD, stream, b"hi"))
                .expect("queued");
        }

        let first = rx.try_recv().expect("the first frame");
        let batch = batch_frames(first, &mut rx);

        // Four frames in one message, and the addon's decoder cuts them apart
        // again, in order.
        let frames = Decoder::default().push(&batch);
        assert_eq!(
            frames.iter().map(|frame| frame.stream).collect::<Vec<_>>(),
            vec![1, 2, 3, 4]
        );
        assert!(matches!(
            rx.try_recv(),
            Err(mpsc::error::TryRecvError::Empty)
        ));
    }

    #[test]
    fn a_batch_stops_at_the_cap_and_leaves_the_rest_queued() {
        let (tx, mut rx) = mpsc::channel::<Vec<u8>>(64);
        for _ in 0..64 {
            tx.try_send(vec![0u8; 64 * 1024]).expect("queued");
        }

        let first = rx.try_recv().expect("the first frame");
        let batch = batch_frames(first, &mut rx);

        assert!(batch.len() >= MAX_BATCH_BYTES, "batch was {}", batch.len());
        assert!(
            batch.len() < MAX_BATCH_BYTES + 64 * 1024,
            "batch was {}",
            batch.len()
        );
        assert!(rx.try_recv().is_ok(), "the rest stays queued");
    }

    #[test]
    fn the_origin_frame_names_the_origin_and_the_apps_colour() {
        let frames = Decoder::default().push(&announce(
            "http://127.0.0.1:5000",
            None,
            &Theme {
                foreground: "#ffffff".to_string(),
            },
        ));
        assert_eq!(frames.len(), 1);
        assert_eq!(frames[0].kind, ORIGIN);
        assert_eq!(frames[0].stream, ORIGIN_STREAM);
        let origin: ServeOrigin = serde_json::from_slice(&frames[0].payload).expect("an origin");
        assert_eq!(origin.origin, "http://127.0.0.1:5000");
        assert_eq!(origin.foreground.as_deref(), Some("#ffffff"));

        // An app that sent no colour leaves the page to the platform's scheme.
        let frames = Decoder::default().push(&announce(
            "http://127.0.0.1:5000",
            None,
            &Theme::default(),
        ));
        let origin: ServeOrigin =
            serde_json::from_slice(&frames[0].payload).expect("an origin without a colour");
        assert_eq!(origin.foreground, None);
    }

    #[tokio::test]
    async fn a_request_reaches_the_addon_as_the_browser_sent_it() {
        let (outgoing, mut outgoing_rx) = mpsc::channel::<Vec<u8>>(8);
        let origin = Origin::new(outgoing, Arc::default());

        // The addon: read what it is asked, answer it, and hand back what it
        // saw.
        let addon = tokio::spawn({
            let origin = Arc::clone(&origin);
            async move {
                let mut decoder = Decoder::default();
                let mut head = None;
                let mut body = Vec::new();
                let mut ended = false;
                while !ended {
                    let Some(bytes) = outgoing_rx.recv().await else {
                        break;
                    };
                    for frame in decoder.push(&bytes) {
                        match frame.kind {
                            REQUEST_HEAD => {
                                head = Some(
                                    serde_json::from_slice::<ServeRequestHead>(&frame.payload)
                                        .expect("a request head"),
                                );
                                let sender = lock(&origin.pending)
                                    .get(&frame.stream)
                                    .cloned()
                                    .expect("the host registered the stream before sending");
                                sender
                                    .send(Frame {
                                        kind: RESPONSE_HEAD,
                                        stream: frame.stream,
                                        payload: serde_json::to_vec(&ServeResponseHead {
                                            status: 201,
                                            headers: vec![(
                                                "content-type".to_string(),
                                                "text/plain".to_string(),
                                            )],
                                        })
                                        .expect("a response head"),
                                    })
                                    .expect("the receiver is alive");
                                sender
                                    .send(Frame {
                                        kind: RESPONSE_BODY,
                                        stream: frame.stream,
                                        payload: b"hi".to_vec(),
                                    })
                                    .expect("the receiver is alive");
                                sender
                                    .send(Frame {
                                        kind: RESPONSE_END,
                                        stream: frame.stream,
                                        payload: Vec::new(),
                                    })
                                    .expect("the receiver is alive");
                            }
                            REQUEST_BODY => body.extend_from_slice(&frame.payload),
                            REQUEST_END => ended = true,
                            _ => {}
                        }
                    }
                }
                (head, body)
            }
        });

        let request = Request::builder()
            .method("POST")
            .uri("/a/b?c=1")
            .header("x-test", "1")
            .body(Body::from("payload"))
            .expect("a request");
        let response = serve(State(listener_state(&origin)), request).await;
        assert_eq!(response.status(), StatusCode::CREATED);
        let bytes = axum::body::to_bytes(response.into_body(), 64 * 1024)
            .await
            .expect("a body");
        assert_eq!(&bytes[..], b"hi");

        let (head, body) = addon.await.expect("the stub addon");
        let head = head.expect("a request head");
        // The host places nothing: the addon gets the target the browser wrote.
        assert_eq!(head.method, "POST");
        assert_eq!(head.path, "/a/b?c=1");
        assert!(head
            .headers
            .contains(&("x-test".to_string(), "1".to_string())));
        assert_eq!(body, b"payload");
    }

    #[tokio::test]
    async fn a_request_nobody_answers_ends_in_plain_text() {
        // An origin whose socket is gone: nothing can answer, and this host has
        // no page of its own to show in place of the addon's.
        let (outgoing, outgoing_rx) = mpsc::channel::<Vec<u8>>(1);
        drop(outgoing_rx);
        let origin = Origin::new(outgoing, Arc::default());

        let request = Request::builder()
            .uri("/")
            .body(Body::empty())
            .expect("a request");
        let response = serve(State(listener_state(&origin)), request).await;
        assert_eq!(response.status(), StatusCode::BAD_GATEWAY);
        assert_eq!(
            response
                .headers()
                .get("content-type")
                .and_then(|value| value.to_str().ok()),
            Some("text/plain; charset=utf-8")
        );
    }

    #[tokio::test]
    async fn an_abandoned_request_is_cancelled() {
        let (outgoing, mut outgoing_rx) = mpsc::channel::<Vec<u8>>(8);
        let origin = Origin::new(outgoing, Arc::default());
        lock(&origin.pending).insert(5, mpsc::unbounded_channel().0);

        // The browser navigated away mid-answer: the addon is told to stop, and
        // nothing is left in the origin's queues.
        drop(InFlight {
            origin: Arc::clone(&origin),
            stream: 5,
            completed: false,
        });
        assert!(lock(&origin.pending).is_empty());

        let frames = Decoder::default().push(&outgoing_rx.recv().await.expect("a frame"));
        assert_eq!(frames.len(), 1);
        assert_eq!(frames[0].kind, CANCEL);
        assert_eq!(frames[0].stream, 5);
    }

    #[tokio::test]
    async fn a_completed_request_is_not_cancelled() {
        let (outgoing, mut outgoing_rx) = mpsc::channel::<Vec<u8>>(8);
        let origin = Origin::new(outgoing, Arc::default());
        lock(&origin.pending).insert(5, mpsc::unbounded_channel().0);

        let mut in_flight = InFlight {
            origin: Arc::clone(&origin),
            stream: 5,
            completed: false,
        };
        in_flight.complete();
        drop(in_flight);

        assert!(lock(&origin.pending).is_empty());
        assert!(
            outgoing_rx.try_recv().is_err(),
            "the addon already finished this one"
        );
    }

    #[test]
    fn streams_never_reuse_zero() {
        let origin = Origin::new(mpsc::channel(1).0, Arc::default());
        origin.next_stream.store(u32::MAX, Ordering::Relaxed);
        assert_eq!(origin.next_stream(), u32::MAX);
        assert_eq!(origin.next_stream(), 1);
        assert_eq!(origin.next_stream(), 2);
    }

    /// An origin with no socket behind it, for the tests that only exercise how
    /// frames are handed to a response body.
    fn idle_origin() -> Arc<Origin> {
        Origin::new(mpsc::channel(1).0, Arc::default())
    }

    /// The state of the origin a pane starts with: the one no key was asked
    /// for.
    fn listener_state(pane: &Arc<Origin>) -> ListenerState {
        ListenerState {
            pane: Arc::clone(pane),
            origin: "http://127.0.0.1:5000".to_string(),
            key: None,
        }
    }

    #[tokio::test]
    async fn the_body_is_pulled_out_of_the_stream_as_it_arrives() {
        let origin = idle_origin();
        let (tx, frames) = mpsc::unbounded_channel::<Frame>();
        lock(&origin.pending).insert(9, tx.clone());
        let in_flight = InFlight {
            origin: Arc::clone(&origin),
            stream: 9,
            completed: false,
        };
        let mut body = Box::pin(body_stream(frames, in_flight));

        // The first chunk is available as soon as it is sent, while the rest of
        // the response is still to come: nothing waits for RESPONSE_END.
        tx.send(Frame {
            kind: RESPONSE_BODY,
            stream: 9,
            payload: b"one".to_vec(),
        })
        .unwrap();
        assert_eq!(
            body.next().await.expect("a chunk").expect("bytes"),
            Bytes::from_static(b"one")
        );

        tx.send(Frame {
            kind: RESPONSE_BODY,
            stream: 9,
            payload: b"two".to_vec(),
        })
        .unwrap();
        tx.send(Frame {
            kind: RESPONSE_END,
            stream: 9,
            payload: Vec::new(),
        })
        .unwrap();
        assert_eq!(
            body.next().await.expect("a chunk").expect("bytes"),
            Bytes::from_static(b"two")
        );
        assert!(
            body.next().await.is_none(),
            "the stream ends with the response"
        );

        // A finished response leaves nothing behind for the reader to fill.
        assert!(!lock(&origin.pending).contains_key(&9));
    }

    #[tokio::test]
    async fn a_response_the_addon_could_not_finish_ends_the_stream() {
        let origin = idle_origin();
        let (tx, frames) = mpsc::unbounded_channel::<Frame>();
        lock(&origin.pending).insert(9, tx.clone());
        let in_flight = InFlight {
            origin: Arc::clone(&origin),
            stream: 9,
            completed: false,
        };
        let mut body = Box::pin(body_stream(frames, in_flight));

        tx.send(Frame {
            kind: RESPONSE_BODY,
            stream: 9,
            payload: b"half".to_vec(),
        })
        .unwrap();
        tx.send(Frame {
            kind: ERROR,
            stream: 9,
            payload: b"{}".to_vec(),
        })
        .unwrap();

        assert_eq!(
            body.next().await.expect("a chunk").expect("bytes"),
            Bytes::from_static(b"half")
        );
        // The head has already gone out, so the only signal left is that the
        // body stopped: the browser sees a truncated response, not a complete
        // one.
        assert!(body.next().await.is_none());
        assert!(!lock(&origin.pending).contains_key(&9));
    }

    #[tokio::test]
    async fn mints_a_pane_token_with_this_hosts_credential() {
        let (port, received) = stub_token_server();
        let proxy = Proxy::new(format!("http://127.0.0.1:{port}"));

        let token = mint_stream_token(&proxy, Some("host-token"), 7)
            .await
            .expect("token");
        assert_eq!(token, "minted");

        let request = received
            .lock()
            .expect("captured")
            .clone()
            .unwrap_or_default();
        assert!(request.contains("POST /api/auth/ws-token"), "{request}");
        assert!(
            request.contains("authorization: Bearer host-token"),
            "{request}"
        );
        assert!(request.contains("\"resource_id\":7"), "{request}");
    }

    /// A one-shot server that answers the token mint with `{"token":"minted"}`
    /// and hands back what it was asked.
    fn stub_token_server() -> (u16, Arc<Mutex<Option<String>>>) {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind");
        let port = listener.local_addr().expect("addr").port();
        let received = Arc::new(Mutex::new(None));
        let captured = Arc::clone(&received);
        std::thread::spawn(move || {
            let Ok((mut stream, _)) = listener.accept() else {
                return;
            };
            let mut buffer = [0u8; 4096];
            let read = stream.read(&mut buffer).unwrap_or(0);
            *captured.lock().expect("capture") =
                Some(String::from_utf8_lossy(&buffer[..read]).to_string());
            let body = "{\"token\":\"minted\"}";
            let head = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n",
                body.len()
            );
            let _ = stream.write_all(head.as_bytes());
            let _ = stream.write_all(body.as_bytes());
        });
        (port, received)
    }

    #[test]
    fn a_pane_closed_while_its_open_is_in_flight_leaves_no_origin() {
        let origins = Origins::default();
        let (generation, replaced) = origins.begin(7);
        assert!(replaced.is_none());

        // The pane unmounts before the open lands, so there is nothing to retire
        // — and the open that is still in flight must not land afterwards.
        assert!(origins.retire(7).is_none());
        assert!(!origins.land(7, generation, &idle_origin()));
    }

    #[test]
    fn a_second_open_supersedes_the_first() {
        let origins = Origins::default();
        let (first, _) = origins.begin(7);
        let (second, replaced) = origins.begin(7);
        assert!(
            replaced.is_none(),
            "an open in flight has no origin to replace"
        );

        assert!(!origins.land(7, first, &idle_origin()));
        assert!(origins.land(7, second, &idle_origin()));
    }

    #[test]
    fn reopening_a_pane_retires_the_origin_it_replaces() {
        let origins = Origins::default();
        let (generation, _) = origins.begin(7);
        let origin = idle_origin();
        assert!(origins.land(7, generation, &origin));

        let (_, replaced) = origins.begin(7);
        assert!(Arc::ptr_eq(
            &replaced.expect("the origin it replaces"),
            &origin
        ));
    }

    #[test]
    fn an_ended_stream_retires_only_the_origin_it_carried() {
        let origins = Origins::default();
        let (generation, _) = origins.begin(7);
        let origin = idle_origin();
        assert!(origins.land(7, generation, &origin));

        assert!(Arc::ptr_eq(
            &origins.end(7, generation).expect("its origin"),
            &origin
        ));
        assert!(origins.end(7, generation).is_none(), "already retired");

        // A pane opened again keeps its newer origin when the older stream ends.
        let (older, _) = origins.begin(7);
        assert!(origins.land(7, older, &idle_origin()));
        let (newer, replaced) = origins.begin(7);
        assert!(replaced.is_some());
        let current = idle_origin();
        assert!(origins.land(7, newer, &current));

        assert!(origins.end(7, older).is_none());
        assert!(Arc::ptr_eq(
            &origins.end(7, newer).expect("the newer origin"),
            &current
        ));
    }

    #[tokio::test]
    async fn a_stream_that_ends_before_the_origin_lands_is_remembered() {
        let origins = Origins::default();
        let (generation, _) = origins.begin(7);
        let ended = AtomicBool::new(false);

        // Nothing has landed, so the reaper retires nothing — the open that is
        // still landing reads the flag and retires the origin itself.
        end_stream(&origins, 7, generation, &ended).await;
        assert!(ended.load(Ordering::SeqCst));
        assert!(origins.end(7, generation).is_none());
    }

    #[test]
    fn a_failed_open_leaves_no_slot_behind() {
        let origins = Origins::default();
        let (generation, _) = origins.begin(7);
        origins.abandon(7, generation);

        assert!(!origins.land(7, generation, &idle_origin()));
    }

    /// A pane with no socket behind it, bound to this host's own origins.
    fn pane_of(origins: &Origins) -> Arc<Origin> {
        Origin::new(mpsc::channel(1).0, Arc::clone(&origins.held))
    }

    #[tokio::test]
    async fn a_key_comes_back_to_the_origin_it_had() {
        let origins = Origins::default();
        let key = "https://example.test";

        let first_pane = pane_of(&origins);
        let first = open_listener(&origins, &first_pane, Some(key))
            .await
            .expect("an origin");
        // The pane goes away — a window reload, a remount — and another one asks
        // for the same site. What the page wrote to that origin is still there
        // only if the origin is the same one.
        first_pane.shutdown().await;

        let second_pane = pane_of(&origins);
        let second = open_listener(&origins, &second_pane, Some(key))
            .await
            .expect("an origin");
        assert_eq!(first.port, second.port);
        assert_eq!(first.origin, second.origin);
    }

    #[tokio::test]
    async fn asking_twice_for_one_key_serves_one_origin() {
        let origins = Origins::default();
        let pane = pane_of(&origins);

        let first = open_listener(&origins, &pane, Some("https://example.test"))
            .await
            .expect("an origin");
        let second = open_listener(&origins, &pane, Some("https://example.test"))
            .await
            .expect("an origin");
        assert_eq!(first.port, second.port);
        assert_eq!(lock(&pane.listeners).len(), 1);
    }

    #[tokio::test]
    async fn a_pane_holding_a_keys_origin_does_not_take_it_from_the_next_one() {
        let origins = Origins::default();
        let key = "https://example.test";

        let first_pane = pane_of(&origins);
        let first = open_listener(&origins, &first_pane, Some(key))
            .await
            .expect("an origin");

        // A second pane on the same site gets an origin of its own — two panes
        // cannot share one port — but the key keeps the port it had, so the
        // origin comes back the moment the first pane lets go of it.
        let second_pane = pane_of(&origins);
        let second = open_listener(&origins, &second_pane, Some(key))
            .await
            .expect("an origin");
        assert_ne!(first.port, second.port);
        assert_eq!(origins.registry.port_for(key), Some(first.port));

        first_pane.shutdown().await;
        let third_pane = pane_of(&origins);
        let third = open_listener(&origins, &third_pane, Some(key))
            .await
            .expect("an origin");
        assert_eq!(third.port, first.port);
    }

    #[tokio::test]
    async fn a_port_something_else_holds_moves_the_key() {
        let origins = Origins::default();
        let key = "https://example.test";

        // Something on this machine that is not this host has the port the key
        // was served from last time, and is not going to give it back.
        let squatter = std::net::TcpListener::bind("127.0.0.1:0").expect("bind");
        let taken = squatter.local_addr().expect("addr").port();
        origins.registry.remember(key, taken);

        let pane = pane_of(&origins);
        let listener = open_listener(&origins, &pane, Some(key))
            .await
            .expect("an origin");
        assert_ne!(listener.port, taken);
        assert_eq!(origins.registry.port_for(key), Some(listener.port));
    }

    #[tokio::test]
    async fn a_closed_pane_opens_no_more_origins() {
        let origins = Origins::default();
        let pane = pane_of(&origins);
        pane.shutdown().await;

        let message = open_listener(&origins, &pane, Some("https://example.test"))
            .await
            .expect_err("a closed pane serves nothing");
        assert!(message.contains("closed"), "{message}");
    }

    #[tokio::test]
    async fn a_pane_serves_a_bounded_number_of_origins() {
        let origins = Origins::default();
        let pane = pane_of(&origins);

        for index in 0..MAX_LISTENERS {
            open_listener(&origins, &pane, Some(&format!("https://site-{index}.test")))
                .await
                .expect("an origin");
        }
        let message = open_listener(&origins, &pane, Some("https://one-too-many.test"))
            .await
            .expect_err("the cap");
        assert!(message.contains("too many origins"), "{message}");
    }

    #[tokio::test]
    async fn an_addon_is_answered_with_an_origin_for_its_key() {
        let origins = Origins::default();
        let pane = pane_of(&origins);
        let theme = Theme::default();
        let payload = serde_json::to_vec(&ServeOriginRequest {
            key: "https://example.test".to_string(),
        })
        .expect("an origin request");

        let answer = answer_origin_request(&origins, &pane, &theme, 1 << 30, &payload).await;
        let frames = Decoder::default().push(&answer);
        assert_eq!(frames.len(), 1);
        assert_eq!(frames[0].kind, ORIGIN);
        assert_eq!(frames[0].stream, 1 << 30, "answered on the stream it asked on");
        let origin: ServeOrigin = serde_json::from_slice(&frames[0].payload).expect("an origin");
        assert_eq!(origin.key.as_deref(), Some("https://example.test"));
        assert!(origin.origin.starts_with("http://127.0.0.1:"), "{origin:?}");

        // Asking again is answered with the origin that is already served.
        let again = answer_origin_request(&origins, &pane, &theme, (1 << 30) + 1, &payload).await;
        let frames = Decoder::default().push(&again);
        let again: ServeOrigin = serde_json::from_slice(&frames[0].payload).expect("an origin");
        assert_eq!(again.origin, origin.origin);
    }

    #[tokio::test]
    async fn an_addon_cannot_ask_for_an_origin_under_a_key_that_is_not_one() {
        let origins = Origins::default();
        let pane = pane_of(&origins);
        let theme = Theme::default();

        for key in ["", "a key\nwith a newline", &"k".repeat(MAX_KEY_LEN + 1)] {
            let payload =
                serde_json::to_vec(&ServeOriginRequest { key: key.to_string() }).expect("a key");
            let answer = answer_origin_request(&origins, &pane, &theme, 1 << 30, &payload).await;
            let frames = Decoder::default().push(&answer);
            assert_eq!(frames[0].kind, ERROR, "{key:?} is not a key");
        }
        assert!(lock(&pane.listeners).is_empty(), "nothing was opened");
    }

    #[tokio::test]
    async fn a_request_says_which_origin_it_came_in_on() {
        let (outgoing, mut outgoing_rx) = mpsc::channel::<Vec<u8>>(8);
        let pane = Origin::new(outgoing, Arc::default());
        let state = ListenerState {
            pane: Arc::clone(&pane),
            origin: "http://127.0.0.1:6001".to_string(),
            key: Some("https://example.test".to_string()),
        };

        let request = Request::builder()
            .uri("/a")
            .body(Body::empty())
            .expect("a request");
        // Nothing answers it: the test only reads what the addon is asked.
        let served = tokio::spawn(async move { serve(State(state), request).await });

        let bytes = outgoing_rx.recv().await.expect("a frame");
        let frames = Decoder::default().push(&bytes);
        let head: ServeRequestHead =
            serde_json::from_slice(&frames[0].payload).expect("a request head");
        assert_eq!(head.path, "/a");
        assert_eq!(head.origin.as_deref(), Some("http://127.0.0.1:6001"));
        assert_eq!(head.key.as_deref(), Some("https://example.test"));
        drop(served);
    }

    #[test]
    fn a_registry_outlives_the_process_that_wrote_it() {
        let dir = std::env::temp_dir().join(format!("zem-origins-{}", std::process::id()));
        std::fs::create_dir_all(&dir).expect("a directory");
        let path = dir.join("pane-origins.json");

        let origins = Origins::with_registry(&path);
        origins.registry.remember("https://example.test", 45999);

        // A new host, reading the file the last one wrote.
        let again = Origins::with_registry(&path);
        assert_eq!(
            again.registry.port_for("https://example.test"),
            Some(45999)
        );
        assert_eq!(again.registry.port_for("https://other.test"), None);

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_registry_forgets_the_keys_that_have_gone_quiet() {
        let origins = Origins::default();
        for index in 0..(MAX_REGISTRY + 8) {
            origins
                .registry
                .remember(&format!("https://site-{index}.test"), 40000 + index as u16);
        }
        assert_eq!(lock(&origins.registry.entries).len(), MAX_REGISTRY);
        // The oldest went first; the newest are still there.
        assert_eq!(origins.registry.port_for("https://site-0.test"), None);
        assert!(origins
            .registry
            .port_for(&format!("https://site-{}.test", MAX_REGISTRY + 7))
            .is_some());
    }

    /// An addon that answers a tunnel the way the SDK does: it says the socket
    /// is open, echoes what it is sent, and ends when told the client is done.
    ///
    /// It holds the origin's `pending` rather than the origin, so dropping the
    /// origin closes the stream and this ends on its own.
    fn an_addon_that_echoes(
        pending: Arc<Mutex<HashMap<u32, mpsc::UnboundedSender<Frame>>>>,
        mut outgoing_rx: mpsc::Receiver<Vec<u8>>,
    ) -> tokio::task::JoinHandle<Option<ServeTunnelOpen>> {
        tokio::spawn(async move {
            let mut decoder = Decoder::default();
            let mut asked = None;
            while let Some(bytes) = outgoing_rx.recv().await {
                for frame in decoder.push(&bytes) {
                    let sender = lock(&pending).get(&frame.stream).cloned();
                    let Some(sender) = sender else { continue };
                    let answer = |kind: u8, payload: &[u8]| {
                        let _ = sender.send(Frame {
                            kind,
                            stream: frame.stream,
                            payload: payload.to_vec(),
                        });
                    };
                    match frame.kind {
                        TUNNEL_OPEN => {
                            asked = serde_json::from_slice(&frame.payload).ok();
                            answer(TUNNEL_OPENED, &[]);
                        }
                        TUNNEL_DATA => answer(TUNNEL_DATA, &frame.payload),
                        TUNNEL_CLOSE => answer(TUNNEL_CLOSE, &[]),
                        _ => {}
                    }
                }
            }
            asked
        })
    }

    #[tokio::test]
    async fn a_tunnel_carries_bytes_both_ways() {
        let (outgoing, outgoing_rx) = mpsc::channel::<Vec<u8>>(8);
        let origin = Origin::new(outgoing, Arc::default());
        let addon = an_addon_that_echoes(Arc::clone(&origin.pending), outgoing_rx);

        let (sender, mut receiver) = tunnel(&origin, "example.test", 443)
            .await
            .expect("an open tunnel");

        sender.send(b"ping").await.expect("sent");
        match receiver.recv().await {
            TunnelEvent::Data(bytes) => assert_eq!(bytes, b"ping"),
            other => panic!("expected the echoed bytes, got {other:?}"),
        }

        sender.close().await.expect("closed");
        assert!(matches!(receiver.recv().await, TunnelEvent::Closed));

        // Nothing holds the origin's sender any more, so the addon sees the
        // stream end and hands back what it was asked for.
        drop(sender);
        drop(receiver);
        drop(origin);
        let asked = addon.await.expect("the addon").expect("a tunnel open");
        assert_eq!(asked.host, "example.test");
        assert_eq!(asked.port, 443);
    }

    #[tokio::test]
    async fn a_tunnel_the_addon_refuses_says_why() {
        let (outgoing, mut outgoing_rx) = mpsc::channel::<Vec<u8>>(8);
        let origin = Origin::new(outgoing, Arc::default());
        let pending = Arc::clone(&origin.pending);
        let addon = tokio::spawn(async move {
            while let Some(bytes) = outgoing_rx.recv().await {
                for frame in Decoder::default().push(&bytes) {
                    if frame.kind != TUNNEL_OPEN {
                        continue;
                    }
                    let sender = lock(&pending)
                        .get(&frame.stream)
                        .cloned()
                        .expect("the host registered the stream");
                    let _ = sender.send(Frame {
                        kind: ERROR,
                        stream: frame.stream,
                        payload: serde_json::to_vec(&ServeError {
                            message: "cannot reach example.test:443".to_string(),
                        })
                        .expect("an error"),
                    });
                }
            }
        });

        let message = tunnel(&origin, "example.test", 443)
            .await
            .err()
            .expect("a refused tunnel");
        assert_eq!(message, "cannot reach example.test:443");
        // A refused tunnel leaves nothing behind for the reader to fan into.
        assert!(lock(&origin.pending).is_empty());

        drop(origin);
        addon.abort();
    }

    #[tokio::test]
    async fn a_tunnel_needs_a_pane_stream_that_is_still_open() {
        let (outgoing, _outgoing_rx) = mpsc::channel::<Vec<u8>>(8);
        let origin = Origin::new(outgoing, Arc::default());
        origin.closed.store(true, Ordering::SeqCst);

        let message = tunnel(&origin, "example.test", 443)
            .await
            .err()
            .expect("a refused tunnel");
        assert!(message.contains("closed"), "{message}");
    }

    #[tokio::test]
    async fn a_pane_with_no_origin_has_no_tunnel() {
        let origins = Origins::default();
        // An open that has not landed has no stream to carry anything.
        origins.begin(7);
        assert!(origins.get(7).is_none());
        assert!(origins.get(8).is_none());
    }

    #[tokio::test]
    async fn dropping_a_tunnel_takes_its_stream_out_of_the_origin() {
        let (outgoing, outgoing_rx) = mpsc::channel::<Vec<u8>>(8);
        let origin = Origin::new(outgoing, Arc::default());
        let addon = an_addon_that_echoes(Arc::clone(&origin.pending), outgoing_rx);

        let (sender, receiver) = tunnel(&origin, "example.test", 443)
            .await
            .expect("an open tunnel");
        let stream = sender.stream;
        assert!(lock(&origin.pending).contains_key(&stream));

        drop(receiver);
        assert!(!lock(&origin.pending).contains_key(&stream));

        drop(sender);
        drop(origin);
        addon.abort();
    }
}
