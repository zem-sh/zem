//! Browser pane tunnels: a loopback HTTP origin for a pane's iframe, with every
//! request carried to the server's browser addon over the pane stream.
//!
//! A browser pane renders in an iframe, so it needs a real origin to load from,
//! and the pages it shows live on the server's own network — which the machine
//! running the app may not be able to reach at all. So this host serves the
//! iframe from a loopback proxy and tunnels each request through
//! `/ws/panes/{id}/stream` to the browser addon, which fetches on the server
//! and streams the response back.
//!
//! Every proxied URL keeps the path it has on the site it came from, and names
//! its origin in one reserved query parameter (`__zem_o`). A page's own
//! scripts are written against real paths — a bundler derives its chunk
//! identity from the URL of the script tag it arrived in, a module resolves its
//! relative imports against its own URL — so a scheme that hides the path
//! behind `/proxy?url=…` leaves those pages unable to boot.
//!
//! It lives here rather than in the desktop shell because this host is what
//! every client is served from: the shell loads its webview from it, and a
//! plain browser loads the app from the same origin. A pane therefore works in
//! both, and the shell keeps no tunnel of its own.
//!
//! The origin is a port of its own, never a path on the app's origin: a page
//! loaded from the app's own origin could read the app's storage and call the
//! server's API as this host, which is exactly what a page the pane fetched
//! must not be able to do.
//!
//! The framing is the addon's (`base`'s `lib/browser/tunnel.rs`):
//!
//! ```text
//! [u8 kind][u32 stream][u32 length][payload]
//! ```
//!
//! A request is `REQUEST_HEAD` (JSON: method, url, headers), `REQUEST_BODY`
//! chunks and `REQUEST_END`; the answer is `RESPONSE_HEAD` (JSON: status,
//! headers, final url), `RESPONSE_BODY` chunks and `RESPONSE_END`, or `ERROR`.

use std::collections::HashMap;
use std::fmt;
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

use axum::body::{Body, Bytes};
use axum::extract::{Request, State};
use axum::http::{HeaderMap, HeaderName, HeaderValue, StatusCode, Uri};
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

use crate::serve::{credential_for, resolve_api, Proxy, ServeState};

const REQUEST_HEAD: u8 = 1;
const REQUEST_BODY: u8 = 2;
const REQUEST_END: u8 = 3;
const RESPONSE_HEAD: u8 = 4;
const RESPONSE_BODY: u8 = 5;
const RESPONSE_END: u8 = 6;
const ERROR: u8 = 7;

const HEADER_LEN: usize = 9;

/// The addon refuses request bodies above this, so there is no point in reading
/// more of one here.
const MAX_REQUEST_BODY: usize = 64 * 1024 * 1024;

/// The addon's own limit; a larger frame means the stream is broken.
const MAX_FRAME_LEN: usize = 16 * 1024 * 1024;

/// How much already-queued frame data goes out in one socket message. Every
/// message is a serialized round trip to the addon, and a request's head, body
/// and end are usually queued together. The cap keeps one message well inside
/// the socket's frame limit once its bytes are written as a JSON array of
/// numbers; the frame that crosses the cap still goes out with the batch.
const MAX_BATCH_BYTES: usize = 512 * 1024;

/// The query parameter that names the origin a proxied URL is for.
///
/// Every proxied URL is the site's own path, plus this one parameter. A request
/// that carries it needs nothing else to be placed; one that does not — a URL a
/// bundler or a module built from the path alone — is placed by the `Referer`,
/// which is a URL that does.
const ORIGIN_MARKER: &str = "__zem_o";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Frame {
    pub kind: u8,
    pub stream: u32,
    pub payload: Vec<u8>,
}

fn encode(kind: u8, stream: u32, payload: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(HEADER_LEN + payload.len());
    out.push(kind);
    out.extend_from_slice(&stream.to_be_bytes());
    out.extend_from_slice(&(payload.len() as u32).to_be_bytes());
    out.extend_from_slice(payload);
    out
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

/// Turns the byte chunks the socket delivers into frames; a frame can be split
/// across messages and several frames can share one.
#[derive(Default)]
struct Decoder {
    buffer: Vec<u8>,
}

impl Decoder {
    fn push(&mut self, bytes: &[u8]) -> Vec<Frame> {
        self.buffer.extend_from_slice(bytes);
        let mut frames = Vec::new();
        let mut offset = 0usize;
        while self.buffer.len() - offset >= HEADER_LEN {
            let kind = self.buffer[offset];
            let stream = u32::from_be_bytes(
                self.buffer[offset + 1..offset + 5]
                    .try_into()
                    .expect("four bytes"),
            );
            let length = u32::from_be_bytes(
                self.buffer[offset + 5..offset + 9]
                    .try_into()
                    .expect("four bytes"),
            ) as usize;
            if length > MAX_FRAME_LEN {
                self.buffer.clear();
                return frames;
            }
            if self.buffer.len() - offset - HEADER_LEN < length {
                break;
            }
            let start = offset + HEADER_LEN;
            frames.push(Frame {
                kind,
                stream,
                payload: self.buffer[start..start + length].to_vec(),
            });
            offset = start + length;
        }
        if offset > 0 {
            self.buffer.drain(..offset);
        }
        frames
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct RequestHead {
    method: String,
    url: String,
    headers: Vec<(String, String)>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct ResponseHead {
    status: u16,
    headers: Vec<(String, String)>,
    #[serde(default)]
    final_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct ErrorPayload {
    message: String,
}

/// The app's foreground.
///
/// A pane's iframe loads from this host's loopback origin, not from the app's,
/// so the pages this host serves itself cannot read the app's CSS variables —
/// the app hands this over when it opens the tunnel. Only the text color: the
/// page paints no background of its own, because the pane's own surface is
/// what shows through the iframe.
#[derive(Debug, Clone, Default, Deserialize)]
pub struct Theme {
    #[serde(default)]
    pub foreground: String,
}

/// One CSS color, reduced to the characters a color value can contain. It is
/// written into an HTML attribute, so anything that could end that attribute
/// early is dropped rather than escaped.
fn css_color(raw: &str, fallback: &str) -> String {
    let cleaned: String = raw
        .trim()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || "#%(),.+-/ ".contains(*c))
        .collect();
    if cleaned.is_empty() {
        fallback.to_string()
    } else {
        cleaned
    }
}

/// One pane's tunnel: the loopback proxy plus the socket behind it.
struct Tunnel {
    /// Frames for the addon; the writer task turns them into pane-stream input.
    outgoing: mpsc::Sender<Vec<u8>>,
    /// The app's text color, for the pages this host serves itself.
    theme: Theme,
    /// One queue per in-flight request, unbounded so the reader never waits on
    /// one request: a bounded queue let a single slow request stall every other
    /// request of the pane, because the reader is the only thing that moves
    /// frames out of the socket. A request's queue holds its own response and
    /// ends with it; an entry whose receiver was dropped is removed by the
    /// reader on the next frame for it, so only a request that both finished
    /// and was abandoned outlives its response.
    pending: Arc<Mutex<HashMap<u32, mpsc::UnboundedSender<Frame>>>>,
    next_stream: AtomicU32,
    /// The origin this pane last loaded a page from. A sub-resource that names
    /// no origin and sends no referer — a `no-referrer` request for a URL the
    /// page built from a path alone — is placed against this rather than
    /// refused, which is right for every pane showing one site at a time.
    last_origin: Mutex<String>,
    /// The origin each path this pane has served came from. A sub-resource
    /// whose referer is itself an unmarked path — a chunk loading another chunk
    /// — is placed by looking its referer up here.
    served: Mutex<HashMap<String, String>>,
    /// The origins that recently served files in each directory, most recent
    /// first. WebKit reports the *document* as the Referer of a module's
    /// relative imports while Chrome reports the module itself, so an import
    /// from a cross-origin module arrives with no origin marker and a referer
    /// that names the wrong origin. The module was served from a directory
    /// this pane has already placed, so its siblings are tried against that
    /// directory's origin too.
    directories: Mutex<HashMap<String, Vec<String>>>,
    tasks: Mutex<Vec<JoinHandle<()>>>,
}

impl Tunnel {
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
            .send(encode(kind, stream, payload))
            .await
            .map_err(|_| "the pane tunnel is closed".to_string())
    }

    fn shutdown(&self) {
        for task in self
            .tasks
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .drain(..)
        {
            task.abort();
        }
        // Dropping the senders ends every request that is still waiting.
        self.pending
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clear();
    }
}

/// Every pane's tunnel, keyed by pane id.
///
/// A pane id holds one slot, which is either an open that has not landed yet or
/// the tunnel that did. The generation decides which open may land: a pane that
/// is closed, or opened again, while its open is still in flight leaves nothing
/// behind — the open that is no longer current shuts its own tunnel down
/// instead of inserting it, so no listener outlives the pane it was opened for.
#[derive(Default)]
pub struct Tunnels {
    slots: Mutex<HashMap<i32, Slot>>,
    next_generation: AtomicU64,
}

/// What a pane id holds: an open in flight, or the tunnel that landed.
enum Slot {
    Opening(u64),
    Open {
        generation: u64,
        tunnel: Arc<Tunnel>,
    },
}

impl Tunnels {
    fn lock(&self) -> std::sync::MutexGuard<'_, HashMap<i32, Slot>> {
        self.slots
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    /// Take the pane's slot for a new open, and answer with the generation that
    /// may land in it and the tunnel it replaces. An open that is still in
    /// flight is superseded: it will find it is no longer current when it tries
    /// to land, and shut itself down.
    fn begin(&self, pane_id: i32) -> (u64, Option<Arc<Tunnel>>) {
        let generation = self.next_generation.fetch_add(1, Ordering::Relaxed);
        let mut slots = self.lock();
        let replaced = match slots.insert(pane_id, Slot::Opening(generation)) {
            Some(Slot::Open { tunnel, .. }) => Some(tunnel),
            Some(Slot::Opening(_)) | None => None,
        };
        (generation, replaced)
    }

    /// Land a tunnel in the slot its open took, unless the pane has been closed
    /// or opened again since. `false` means the tunnel is the caller's alone and
    /// has to be shut down.
    fn land(&self, pane_id: i32, generation: u64, tunnel: &Arc<Tunnel>) -> bool {
        let mut slots = self.lock();
        let current = matches!(
            slots.get(&pane_id),
            Some(Slot::Opening(pending)) if *pending == generation
        );
        if current {
            slots.insert(
                pane_id,
                Slot::Open {
                    generation,
                    tunnel: Arc::clone(tunnel),
                },
            );
        }
        current
    }

    /// Drop the slot an open took when it failed, if it is still that open's.
    fn abandon(&self, pane_id: i32, generation: u64) {
        let mut slots = self.lock();
        let current = matches!(
            slots.get(&pane_id),
            Some(Slot::Opening(pending)) if *pending == generation
        );
        if current {
            slots.remove(&pane_id);
        }
    }

    /// Retire whatever the pane holds: its tunnel, or the open in flight, which
    /// can then no longer land.
    fn retire(&self, pane_id: i32) -> Option<Arc<Tunnel>> {
        match self.lock().remove(&pane_id) {
            Some(Slot::Open { tunnel, .. }) => Some(tunnel),
            Some(Slot::Opening(_)) | None => None,
        }
    }

    /// Retire the tunnel a generation landed, if it is still the pane's. A
    /// tunnel that has been replaced since is left alone.
    fn end(&self, pane_id: i32, generation: u64) -> Option<Arc<Tunnel>> {
        let mut slots = self.lock();
        let current = matches!(
            slots.get(&pane_id),
            Some(Slot::Open { generation: landed, .. }) if *landed == generation
        );
        if !current {
            return None;
        }
        match slots.remove(&pane_id) {
            Some(Slot::Open { tunnel, .. }) => Some(tunnel),
            Some(Slot::Opening(_)) | None => None,
        }
    }
}

impl fmt::Debug for Tunnels {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let open = self
            .lock()
            .values()
            .filter(|slot| matches!(slot, Slot::Open { .. }))
            .count();
        write!(f, "Tunnels({open} open)")
    }
}

/// The pane's stream ended, from either side of it: retire the tunnel it
/// carried, unless the pane has been opened again since. The flag covers the
/// window in which the stream dies before the tunnel has landed in its slot —
/// the reaper finds nothing to retire then, and the open that is still landing
/// sees the flag and retires itself.
fn end_stream(tunnels: &Tunnels, pane_id: i32, generation: u64, ended: &AtomicBool) {
    ended.store(true, Ordering::SeqCst);
    if let Some(tunnel) = tunnels.end(pane_id, generation) {
        tunnel.shutdown();
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TunnelInfo {
    base_url: String,
    port: u16,
}

/// The pane stream this tunnel runs over.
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
        .map_err(|error| format!("cannot reach the server to open the pane tunnel: {error}"))?;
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

/// Open a pane's tunnel and start serving its loopback proxy.
pub async fn open(state: &ServeState, pane_id: i32, theme: Theme) -> Result<TunnelInfo, String> {
    // A remount opens the pane's tunnel again; the previous one would keep
    // serving the same pane id's stream. Taking the slot first also settles an
    // open that is still in flight for this pane: it is no longer current, so it
    // shuts its own tunnel down rather than leaving a listener behind.
    let (generation, replaced) = state.tunnels.begin(pane_id);
    if let Some(tunnel) = replaced {
        tunnel.shutdown();
    }
    match connect(state, pane_id, theme, generation).await {
        Ok(info) => Ok(info),
        Err(message) => {
            state.tunnels.abandon(pane_id, generation);
            Err(message)
        }
    }
}

/// Everything an open does once it holds the pane's slot: reach the server,
/// attach to the pane's stream, and serve the pane's proxy from a port of its
/// own.
async fn connect(
    state: &ServeState,
    pane_id: i32,
    theme: Theme,
    generation: u64,
) -> Result<TunnelInfo, String> {
    let proxy = resolve_api(state)
        .await?
        .ok_or_else(|| "this host is not connected to a server".to_string())?;
    let credential = credential_for(state, &proxy).await?;
    let token = mint_stream_token(&proxy, credential.as_deref(), pane_id).await?;

    let mut request = stream_url(&proxy.base, pane_id, &token)
        .into_client_request()
        .map_err(|error| format!("cannot build the tunnel request: {error}"))?;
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
                    "cannot open the pane tunnel: the server answered {} {body}",
                    response.status()
                )
            }
            other => format!("cannot open the pane tunnel: {other}"),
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
        .map_err(|error| format!("cannot start the pane tunnel: {error}"))?;

    let (outgoing, mut outgoing_rx) = mpsc::channel::<Vec<u8>>(256);
    let pending: Arc<Mutex<HashMap<u32, mpsc::UnboundedSender<Frame>>>> = Arc::default();

    // Set when the pane's stream ends, from either side of it. Whoever sees it
    // first retires the tunnel; the flag covers the window in which the stream
    // dies before the tunnel has landed in its slot.
    let ended = Arc::new(AtomicBool::new(false));

    let writer_tunnels = Arc::clone(&state.tunnels);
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
        // The socket is gone, so nothing this tunnel serves can be answered.
        end_stream(&writer_tunnels, pane_id, generation, &writer_ended);
    });

    let reader_pending = Arc::clone(&pending);
    let reader_tunnels = Arc::clone(&state.tunnels);
    let reader_ended = Arc::clone(&ended);
    let reader = tokio::spawn(async move {
        let mut decoder = Decoder::default();
        while let Some(Ok(message)) = read.next().await {
            match message {
                Message::Binary(bytes) => {
                    for frame in decoder.push(&bytes) {
                        let stream = frame.stream;
                        let sender = reader_pending
                            .lock()
                            .unwrap_or_else(|poisoned| poisoned.into_inner())
                            .get(&stream)
                            .cloned();
                        if let Some(sender) = sender {
                            // Never awaited: one request that stopped reading
                            // used to hold every other request of this pane
                            // behind it. A request that is gone takes its
                            // frames with it.
                            if sender.send(frame).is_err() {
                                // The browser hung up on this response, so
                                // nothing will ever read it again.
                                reader_pending
                                    .lock()
                                    .unwrap_or_else(|poisoned| poisoned.into_inner())
                                    .remove(&stream);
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
        reader_pending
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clear();
        // The stream ended, so the pane's proxy has nothing left to tunnel to.
        end_stream(&reader_tunnels, pane_id, generation, &reader_ended);
    });

    let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
        .await
        .map_err(|error| format!("cannot bind the pane proxy: {error}"))?;
    let port = listener
        .local_addr()
        .map_err(|error| format!("cannot read the pane proxy port: {error}"))?
        .port();

    let tunnel = Arc::new(Tunnel {
        outgoing,
        theme,
        pending,
        next_stream: AtomicU32::new(1),
        last_origin: Mutex::new(String::new()),
        served: Mutex::default(),
        directories: Mutex::default(),
        tasks: Mutex::new(vec![writer, reader]),
    });

    let served = Arc::clone(&tunnel);
    let server = tokio::spawn(async move {
        let app = Router::new()
            .fallback(serve)
            .with_state(Arc::clone(&served));
        let _ = axum::serve(listener, app).await;
    });
    tunnel
        .tasks
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .push(server);

    // Land it, unless the pane was closed or opened again while this open was in
    // flight: then the tunnel is this call's alone and must not outlive it.
    if !state.tunnels.land(pane_id, generation, &tunnel) {
        tunnel.shutdown();
        return Err("the pane tunnel was closed while it was opening".to_string());
    }
    // The stream can die before the tunnel lands, in which case the reaper found
    // nothing to retire: retire it here, so no listener is left behind.
    if ended.load(Ordering::SeqCst) {
        if let Some(tunnel) = state.tunnels.end(pane_id, generation) {
            tunnel.shutdown();
        }
        return Err("the pane tunnel closed while it was opening".to_string());
    }

    Ok(TunnelInfo {
        base_url: format!("http://127.0.0.1:{port}"),
        port,
    })
}

/// Close a pane's tunnel and stop its proxy. An open still in flight for the
/// pane loses its slot, so it cannot land.
pub async fn close(state: &ServeState, pane_id: i32) {
    if let Some(tunnel) = state.tunnels.retire(pane_id) {
        tunnel.shutdown();
    }
}

/// Serve one iframe request: resolve what it is for, tunnel it, write the
/// answer back.
async fn serve(State(tunnel): State<Arc<Tunnel>>, request: Request) -> Response {
    let (parts, body) = request.into_parts();

    // `/proxy?url=<target>` is the entry point, and it names the whole target.
    // Everything loaded after it keeps the target's own path, so the document
    // is sent to the URL it would have on the site: relative URLs,
    // `import.meta.url` and a bundler's idea of its own chunk paths then resolve
    // the way the site meant them to. A method that carries a body is tunnelled
    // as it is, because a redirect would drop the body.
    if parts.uri.path() == "/proxy"
        && marker_origin(parts.uri.query().unwrap_or("")).is_none()
        && (parts.method == axum::http::Method::GET || parts.method == axum::http::Method::HEAD)
    {
        if let Some(location) = target_from_query(parts.uri.query().unwrap_or(""))
            .and_then(|target| proxied_path(&target))
        {
            return Response::builder()
                .status(StatusCode::FOUND)
                .header(axum::http::header::LOCATION, location)
                .body(Body::empty())
                .unwrap_or_else(|_| {
                    error_response(
                        StatusCode::BAD_GATEWAY,
                        "cannot build the redirect",
                        &tunnel.theme,
                    )
                });
        }
    }

    let mut targets = resolve_targets(&parts.uri, &parts.headers);
    let path = parts.uri.path();
    let query = parts.uri.query().unwrap_or("");
    // A marker, or the `/proxy?url=` entry point, names its target outright:
    // there is nothing to guess and no fallback to try.
    let named_explicitly = marker_origin(query).is_some() || path == "/proxy";
    if !named_explicitly {
        let mut extras = Vec::new();

        // The referer may itself be a path this pane served, with no origin of
        // its own: the pane remembers where that path came from.
        let from_referer = referer_path(&parts.headers).and_then(|referer_path| {
            tunnel
                .served
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner())
                .get(&referer_path)
                .cloned()
        });
        if let Some(origin) = from_referer {
            extras.push(marked_target(&origin, path, query));
        }

        // The exact path was served before, so this is the same file, or at
        // least a file from an origin this pane already knows for it.
        {
            let served = tunnel
                .served
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            if let Some(origin) = served.get(path) {
                extras.push(marked_target(origin, path, query));
            }
        }

        // WebKit's module imports name the document, not the module, as their
        // referer. The directory a module was served from is the only clue to
        // the origin of the relative imports it makes, so try the origins
        // that recently served that directory. The referer-based candidate
        // stays first: for an ordinary same-origin asset it is the right one.
        {
            let directories = tunnel
                .directories
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            for directory in candidate_directories(path) {
                if let Some(origins) = directories.get(directory) {
                    for origin in origins {
                        extras.push(marked_target(origin, path, query));
                    }
                }
            }
        }

        // Nothing named an origin and no referer said where the request came
        // from. The pane's last page is the only origin it can belong to.
        let origin = tunnel
            .last_origin
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clone();
        if !origin.is_empty() {
            extras.push(marked_target(&origin, path, query));
        }

        for extra in extras {
            if !targets.contains(&extra) {
                targets.push(extra);
            }
        }
    }
    if targets.is_empty() {
            return error_response(
                StatusCode::BAD_GATEWAY,
                "this request does not name a page to load",
            &tunnel.theme,
        );
        }

    let body = match axum::body::to_bytes(body, MAX_REQUEST_BODY).await {
        Ok(body) => body,
        Err(_) => {
            return error_response(
                StatusCode::PAYLOAD_TOO_LARGE,
                "the request is too large",
                &tunnel.theme,
            )
        }
    };

    let headers: Vec<(String, String)> = parts
        .headers
        .iter()
        .map(|(name, value)| {
            (
                name.as_str().to_string(),
                value.to_str().unwrap_or_default().to_string(),
            )
        })
        .collect();

    // Try each reading of the path until one is there. Only the response head
    // has been read at this point — nothing has been written to the browser —
    // so a 404 on the first candidate is still free to fall back to the next.
    let mut index = 0;
    let (response, stream, frames) = loop {
    let head = RequestHead {
        method: parts.method.as_str().to_string(),
            url: targets[index].clone(),
            headers: headers.clone(),
    };
        match exchange(&tunnel, &head, &body).await {
            Ok((response, stream, frames)) => {
                let miss = response.status == 404
                    || response_cannot_be_the_asset(&parts.headers, &response);
                if miss && index + 1 < targets.len() {
                    forget(&tunnel, stream);
                    drop(frames);
                    index += 1;
                    continue;
                }
                remember_served(&tunnel, path, &targets[index]);
                break (response, stream, frames);
            }
            Err(message) => {
                return error_response(StatusCode::BAD_GATEWAY, &message, &tunnel.theme);
            }
        }
    };

    // Nothing is collected here: the body is pulled out of the tunnel as it
    // arrives, so a large asset is written to the browser while the rest of it
    // is still coming down the socket.
    let body = Body::from_stream(body_stream(Arc::clone(&tunnel), stream, frames));
    build_response(response, body, &tunnel.theme)
}

/// Whether a response to a sub-resource is an HTML page rather than the asset
/// that was asked for. A wrong origin can answer a missing asset with its SPA
/// shell and a 200, so the status alone does not say the candidate was wrong.
fn response_cannot_be_the_asset(request_headers: &HeaderMap, response: &ResponseHead) -> bool {
    if matches!(response.status, 204 | 304) {
        return false;
    }
    let Some(destination) = request_headers
        .get("sec-fetch-dest")
        .and_then(|value| value.to_str().ok())
    else {
        return false;
    };
    if !matches!(
        destination,
        "script"
            | "style"
            | "image"
            | "font"
            | "audio"
            | "video"
            | "track"
            | "manifest"
            | "worker"
            | "sharedworker"
            | "serviceworker"
    ) {
        return false;
    }
    response.headers.iter().any(|(name, value)| {
        name.eq_ignore_ascii_case("content-type") && {
            let value = value.to_ascii_lowercase();
            value.contains("text/html") || value.contains("application/xhtml")
        }
    })
}

/// The directories a request path could have come from, most specific first:
/// `/assets/app/chunk.js` is tried in `/assets/app/`, then `/assets/`, then
/// `/`.
fn candidate_directories(path: &str) -> Vec<&str> {
    let mut directories = Vec::new();
    let mut rest = path;
    while let Some(slash) = rest.rfind('/') {
        directories.push(&rest[..=slash]);
        if slash == 0 {
            break;
        }
        rest = &rest[..slash];
    }
    directories
}

/// Remember where a path came from, and the directory it lives in. The
/// directory list is ordered by recency: a site's own assets and its CDN can
/// share a directory name, and the one that served the page's latest asset is
/// the only clue WebKit leaves for a module's relative imports.
fn remember_served(tunnel: &Tunnel, path: &str, target: &str) {
    let Some(origin) = reqwest::Url::parse(target)
        .ok()
        .as_ref()
        .and_then(origin_of)
    else {
        return;
    };
    *tunnel
        .last_origin
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner()) = origin.clone();

    let mut served = tunnel
        .served
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    // A pane can walk a whole site; the maps only have to cover what is still
    // being loaded, so they are dropped rather than grown.
    if served.len() >= 1024 {
        served.clear();
        tunnel
            .directories
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clear();
    }
    served.insert(path.to_string(), origin.clone());
    drop(served);

    let Some(directory) = candidate_directories(path).into_iter().next() else {
        return;
    };
    let mut directories = tunnel
        .directories
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    if directories.len() >= 512 {
        directories.clear();
    }
    let origins = directories.entry(directory.to_string()).or_default();
    origins.retain(|existing| existing != &origin);
    origins.insert(0, origin);
    origins.truncate(8);
}

/// One request through the tunnel: send it, wait for the response head, and
/// hand back the receiver its body will arrive on.
async fn exchange(
    tunnel: &Arc<Tunnel>,
    head: &RequestHead,
    body: &Bytes,
) -> Result<(ResponseHead, u32, mpsc::UnboundedReceiver<Frame>), String> {
    let stream = tunnel.next_stream();
    let (tx, mut frames) = mpsc::unbounded_channel::<Frame>();
    tunnel
        .pending
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .insert(stream, tx);

    let sent = async {
        tunnel
            .send(
                REQUEST_HEAD,
                stream,
                &serde_json::to_vec(head).unwrap_or_default(),
            )
            .await?;
        for chunk in body.chunks(64 * 1024) {
            tunnel.send(REQUEST_BODY, stream, chunk).await?;
        }
        tunnel.send(REQUEST_END, stream, &[]).await
    }
    .await;

    if let Err(message) = sent {
        forget(tunnel, stream);
        return Err(message);
    }

    match frames.recv().await {
        Some(frame) if frame.kind == RESPONSE_HEAD => {
            match serde_json::from_slice::<ResponseHead>(&frame.payload) {
                Ok(head) => Ok((head, stream, frames)),
                Err(error) => {
                    forget(tunnel, stream);
                    Err(format!("the server sent a malformed response: {error}"))
                }
            }
        }
        Some(frame) if frame.kind == ERROR => {
            forget(tunnel, stream);
            let message = serde_json::from_slice::<ErrorPayload>(&frame.payload)
                .map(|payload| payload.message)
                .unwrap_or_else(|_| "the server refused the request".to_string());
            Err(message)
        }
        _ => {
            forget(tunnel, stream);
            Err("the pane tunnel closed".to_string())
        }
    }
}

/// The response body, frame by frame, as the addon sends it.
///
/// The request's entry in `pending` is dropped when the stream ends — which
/// also covers the browser hanging up mid-download, because dropping the stream
/// drops the receiver and the reader then finds the sender closed.
fn body_stream(
    tunnel: Arc<Tunnel>,
    stream: u32,
    frames: mpsc::UnboundedReceiver<Frame>,
) -> impl futures_util::Stream<Item = Result<Bytes, std::io::Error>> {
    futures_util::stream::unfold(Some((tunnel, stream, frames)), |state| async move {
        let (tunnel, stream, mut frames) = state?;
        loop {
            match frames.recv().await {
                Some(frame) if frame.kind == RESPONSE_BODY => {
                    return Some((
                        Ok(Bytes::from(frame.payload)),
                        Some((tunnel, stream, frames)),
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
        forget(&tunnel, stream);
        None
    })
}

fn forget(tunnel: &Tunnel, stream: u32) {
    tunnel
        .pending
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .remove(&stream);
}

fn build_response(head: ResponseHead, body: Body, theme: &Theme) -> Response {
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
        error_response(StatusCode::BAD_GATEWAY, "cannot build the response", theme)
    })
}

/// The targets a request on the proxy origin could be for, best first.
///
/// A request that carries the origin marker is placed exactly: the marker names
/// the origin, and the path and query are the ones the site would have seen.
///
/// Anything else is a URL the page's own scripts built out of a path alone —
/// which neither the HTML rewriter nor the bridge ever saw: a module's relative
/// import, a dynamic `import()`, a bundler's public path. Those are placed by
/// the `Referer`, which is a URL that does carry the marker.
///
/// The last shape is a document loaded before this proxy kept paths, whose
/// `Referer` is still a `/proxy?url=…` URL. By then the original specifier is
/// gone: the browser resolved it against a URL whose path was `/proxy`, so
/// `/static/app.js` and `./app.js` from `/assets/main.js` arrive as the very
/// same request. Both readings are returned, and the caller falls back to the
/// next one when the first is not there.
fn resolve_targets(uri: &Uri, headers: &HeaderMap) -> Vec<String> {
    let path = uri.path();
    let query = uri.query().unwrap_or("");

    if let Some(origin) = marker_origin(query) {
        return vec![marked_target(&origin, path, query)];
    }

    if path == "/proxy" {
        return target_from_query(query).into_iter().collect();
    }

    let Some(referer) = headers.get("referer").and_then(|value| value.to_str().ok()) else {
        return Vec::new();
    };
    let Ok(referer) = reqwest::Url::parse(referer) else {
        return Vec::new();
    };

    if let Some(origin) = marker_origin(referer.query().unwrap_or("")) {
        return vec![marked_target(&origin, path, query)];
    }

    if referer.path() != "/proxy" {
        return Vec::new();
    }
    let Some(page) = referer
        .query_pairs()
        .find(|(name, _)| name == "url")
        .map(|(_, value)| value.into_owned())
    else {
        return Vec::new();
    };
    let Ok(page) = reqwest::Url::parse(&page) else {
        return Vec::new();
    };
    let origin = page.origin().ascii_serialization();
    if origin.is_empty() || origin == "null" {
        return Vec::new();
    }

    let path = uri.path_and_query().map(|pq| pq.as_str()).unwrap_or("/");
    let root = format!("{origin}{path}");
    // The same path read as relative to the referring file: `/app.js` asked for
    // by `https://x/assets/main.js` is `https://x/assets/app.js`.
    let reference = path.trim_start_matches('/');
    let reference = if reference.is_empty() { "." } else { reference };
    let relative = page
        .join(reference)
        .ok()
        .map(|url| url.to_string())
        .filter(|url| *url != root);

    let referer_is_a_file = page
        .path_segments()
        .and_then(|segments| segments.last())
        .is_some_and(|last| last.contains('.'));

    let mut targets = Vec::with_capacity(2);
    if referer_is_a_file {
        targets.extend(relative);
        targets.push(root);
    } else {
        targets.push(root);
        targets.extend(relative);
    }
    targets
}

/// The path a request came from, when its `Referer` is on this proxy.
fn referer_path(headers: &HeaderMap) -> Option<String> {
    let referer = headers
        .get("referer")
        .and_then(|value| value.to_str().ok())?;
    let referer = reqwest::Url::parse(referer).ok()?;
    Some(referer.path().to_string())
}

fn target_from_query(query: &str) -> Option<String> {
    let url = reqwest::Url::parse(&format!("http://127.0.0.1/proxy?{query}")).ok()?;
    url.query_pairs()
        .find(|(name, _)| name == "url")
        .map(|(_, value)| value.into_owned())
}

/// The origin a query's marker names, or `None` when it names none.
fn marker_origin(query: &str) -> Option<String> {
    let parsed = reqwest::Url::parse(&format!("http://127.0.0.1/?{query}")).ok()?;
    let raw = parsed
        .query_pairs()
        .filter(|(name, _)| name == ORIGIN_MARKER)
        .map(|(_, value)| value.into_owned())
        .last()?;
    origin_prefix(&raw)
}

/// `scheme://[userinfo@]host[:port]`, or `None` when `raw` is not one: a path, a
/// query or another scheme is never fetched on a marker's word.
fn origin_prefix(raw: &str) -> Option<String> {
    let trimmed = raw.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return None;
    }
    let parsed = reqwest::Url::parse(&format!("{trimmed}/")).ok()?;
    if !matches!(parsed.scheme(), "http" | "https") || parsed.host_str().is_none() {
        return None;
    }
    if parsed.path() != "/" || parsed.query().is_some() || parsed.fragment().is_some() {
        return None;
    }
    Some(trimmed.to_string())
}

/// The origin of a URL this proxy may fetch, written the way a marker carries
/// it — credentials included, because dropping them would fetch a different
/// page than the one that was asked for.
fn origin_of(url: &reqwest::Url) -> Option<String> {
    if !matches!(url.scheme(), "http" | "https") {
        return None;
    }
    let host = url.host_str()?;
    let mut origin = format!("{}://", url.scheme());
    if !url.username().is_empty() {
        origin.push_str(url.username());
        if let Some(password) = url.password() {
            origin.push(':');
            origin.push_str(password);
        }
        origin.push('@');
    }
    origin.push_str(host);
    if let Some(port) = url.port() {
        origin.push(':');
        origin.push_str(&port.to_string());
    }
    Some(origin)
}

/// The target a request is for once its origin is known: that origin, the path
/// the request asked for, and the query with the marker taken back out. The
/// rest of the query goes upstream exactly as the page wrote it.
fn marked_target(origin: &str, path: &str, query: &str) -> String {
    let kept: Vec<&str> = query
        .split('&')
        .filter(|pair| !pair.is_empty() && pair.split('=').next().unwrap_or("") != ORIGIN_MARKER)
        .collect();
    let mut target = String::with_capacity(origin.len() + path.len() + query.len() + 1);
    target.push_str(origin);
    if path.is_empty() {
        target.push('/');
    } else {
        target.push_str(path);
    }
    if !kept.is_empty() {
        target.push('?');
        target.push_str(&kept.join("&"));
    }
    target
}

/// The proxied URL for a whole target: the path and query it has on its own
/// site, with the origin in the marker. This is what the entry point redirects
/// to, so the document lives at the URL the site would have given it.
fn proxied_path(target: &str) -> Option<String> {
    let url = reqwest::Url::parse(target).ok()?;
    let origin = origin_of(&url)?;
    let path = if url.path().is_empty() {
        "/"
    } else {
        url.path()
    };
    let kept: Vec<&str> = url
        .query()
        .unwrap_or("")
        .split('&')
        .filter(|pair| !pair.is_empty() && pair.split('=').next().unwrap_or("") != ORIGIN_MARKER)
        .collect();

    let mut out = String::with_capacity(path.len() + origin.len() + 32);
    out.push_str(path);
    out.push('?');
    if !kept.is_empty() {
        out.push_str(&kept.join("&"));
        out.push('&');
    }
    out.push_str(ORIGIN_MARKER);
    out.push('=');
    out.push_str(&percent_encode(&origin));
    if let Some(fragment) = url.fragment() {
        out.push('#');
        out.push_str(fragment);
    }
    Some(out)
}

/// Percent-encode a query parameter's value, keeping only what needs no
/// encoding in one.
fn percent_encode(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for byte in value.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(byte as char)
            }
            _ => out.push_str(&format!("%{byte:02X}")),
        }
    }
    out
}

/// The page this host serves when it cannot serve the one that was asked for.
///
/// It paints no background: the pane's own surface is what shows through the
/// iframe, so a page of its own would be a rectangle of the wrong color inside
/// it. The text is the app's foreground, which the pane hands over when it
/// opens the tunnel. A caller that sent none falls back to the platform's own
/// scheme, which `color-scheme` is what makes adapt.
fn error_response(status: StatusCode, message: &str, theme: &Theme) -> Response {
    let body = format!(
        "<!doctype html><html style='background:transparent'>\
         <meta charset=utf-8><title>Zem browser pane</title>\
         <body style='font-family:system-ui;color-scheme:light dark;\
         background:transparent;color:{foreground};padding:2rem'>\
         <h2>This page could not be loaded</h2><p>{}</p>\
         <p style='opacity:.6;font-size:.85rem'>Pages are fetched on the server, not on \
         this machine.</p></body></html>",
        message.replace('<', "&lt;").replace('>', "&gt;"),
        foreground = css_color(&theme.foreground, "CanvasText"),
    );
    Response::builder()
        .status(status)
        .header(axum::http::header::CONTENT_TYPE, "text/html; charset=utf-8")
        .body(Body::from(body))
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
    fn encodes_the_documented_layout() {
        let frame = encode(REQUEST_HEAD, 3, b"hi");
        assert_eq!(frame[0], REQUEST_HEAD);
        assert_eq!(&frame[1..5], &3u32.to_be_bytes());
        assert_eq!(&frame[5..9], &2u32.to_be_bytes());
        assert_eq!(&frame[9..], b"hi");
    }

    #[test]
    fn queued_frames_go_out_in_one_message() {
        let (tx, mut rx) = mpsc::channel::<Vec<u8>>(8);
        for stream in 1..=4u32 {
            tx.try_send(encode(REQUEST_HEAD, stream, b"hi"))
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
    fn decodes_frames_split_across_messages() {
        let mut bytes = encode(RESPONSE_HEAD, 1, b"head");
        bytes.extend(encode(RESPONSE_END, 1, &[]));

        let mut decoder = Decoder::default();
        let mut frames = Vec::new();
        for byte in &bytes {
            frames.extend(decoder.push(&[*byte]));
        }
        assert_eq!(frames.len(), 2);
        assert_eq!(frames[0].kind, RESPONSE_HEAD);
        assert_eq!(frames[1].kind, RESPONSE_END);
    }

    #[test]
    fn reads_the_target_from_a_proxy_request() {
        let uri: Uri = "/proxy?url=http%3A%2F%2Flocalhost%3A3000%2Fdocs"
            .parse()
            .unwrap();
        let targets = resolve_targets(&uri, &HeaderMap::new());
        assert_eq!(targets, vec!["http://localhost:3000/docs".to_string()]);
    }

    #[test]
    fn resolves_an_origin_relative_sub_resource_from_the_referer() {
        let uri: Uri = "/_next/static/app.js?v=2".parse().unwrap();
        let mut headers = HeaderMap::new();
        headers.insert(
            "referer",
            HeaderValue::from_static(
                "http://127.0.0.1:5000/proxy?url=http%3A%2F%2Flocalhost%3A3000%2Fdocs%2Fpage",
            ),
        );
        let targets = resolve_targets(&uri, &headers);
        // A document asks for root-absolute paths, so that reading comes first;
        // the one relative to the document is the fallback.
        assert_eq!(targets[0], "http://localhost:3000/_next/static/app.js?v=2");
        assert_eq!(
            targets[1],
            "http://localhost:3000/docs/_next/static/app.js?v=2"
        );
    }

    #[test]
    fn a_files_own_directory_is_tried_first() {
        // What a module's `./app.js` looks like once the browser has resolved
        // it against the proxy URL: a bare path, with the module's directory
        // gone. The file it came from says where it really lives.
        let uri: Uri = "/app.js".parse().unwrap();
        let mut headers = HeaderMap::new();
        headers.insert(
            "referer",
            HeaderValue::from_static(
                "http://127.0.0.1:5000/proxy?url=https%3A%2F%2Fcdn.example.com%2Fassets%2Fmain.js",
            ),
        );
        let targets = resolve_targets(&uri, &headers);
        assert_eq!(targets[0], "https://cdn.example.com/assets/app.js");
        assert_eq!(targets[1], "https://cdn.example.com/app.js");
    }

    #[test]
    fn a_request_for_the_root_has_one_target_per_reading() {
        let uri: Uri = "/".parse().unwrap();
        let mut headers = HeaderMap::new();
        headers.insert(
            "referer",
            HeaderValue::from_static(
                "http://127.0.0.1:5000/proxy?url=https%3A%2F%2Fexample.com%2Fdocs%2Fpage",
            ),
        );
        let targets = resolve_targets(&uri, &headers);
        assert_eq!(targets[0], "https://example.com/");
        assert_eq!(targets[1], "https://example.com/docs/");
    }

    #[test]
    fn refuses_a_request_it_cannot_place() {
        let uri: Uri = "/favicon.ico".parse().unwrap();
        assert!(resolve_targets(&uri, &HeaderMap::new()).is_empty());

        // A referer that is not a proxy url says nothing about the target.
        let mut headers = HeaderMap::new();
        headers.insert(
            "referer",
            HeaderValue::from_static("http://127.0.0.1:5000/other"),
        );
        assert!(resolve_targets(&uri, &headers).is_empty());
    }

    #[test]
    fn a_marked_request_keeps_the_path_the_site_would_have() {
        let uri: Uri = "/_next/static/chunks/app.js?v=2&__zem_o=https%3A%2F%2Forca.dev"
            .parse()
            .unwrap();
        let targets = resolve_targets(&uri, &HeaderMap::new());
        assert_eq!(
            targets,
            vec!["https://orca.dev/_next/static/chunks/app.js?v=2".to_string()]
        );
    }

    #[test]
    fn a_url_the_page_built_from_a_path_alone_is_placed_by_its_referer() {
        // A module's relative import, or a bundler's public path: the browser
        // resolved it against a document that named its origin, so the path is
        // the real one and the referer says which origin it belongs to.
        let uri: Uri = "/assets/chunk.js".parse().unwrap();
        let mut headers = HeaderMap::new();
        headers.insert(
            "referer",
            HeaderValue::from_static(
                "http://127.0.0.1:5000/assets/main.js?__zem_o=https%3A%2F%2Fcdn.example.com",
            ),
        );
        let targets = resolve_targets(&uri, &headers);
        assert_eq!(
            targets,
            vec!["https://cdn.example.com/assets/chunk.js".to_string()]
        );
    }

    #[test]
    fn a_marker_that_is_not_an_origin_is_refused() {
        for marker in [
            "file%3A%2F%2F%2Fetc%2Fpasswd",
            "https%3A%2F%2Forca.dev%2Fpath",
            "not-an-origin",
        ] {
            let uri: Uri = format!("/app.js?__zem_o={marker}").parse().unwrap();
            assert!(
                resolve_targets(&uri, &HeaderMap::new()).is_empty(),
                "{marker} was accepted"
            );
        }
    }

    #[test]
    fn the_entry_point_lands_on_the_path_the_site_would_have_given_it() {
        assert_eq!(
            proxied_path("https://orca.dev/docs/page?q=1#top").as_deref(),
            Some("/docs/page?q=1&__zem_o=https%3A%2F%2Forca.dev#top")
        );
        assert_eq!(
            proxied_path("https://orca.dev").as_deref(),
            Some("/?__zem_o=https%3A%2F%2Forca.dev")
        );
        // A target that already carries a marker must not grow a second one.
        assert_eq!(
            proxied_path("https://orca.dev/a?__zem_o=https%3A%2F%2Felsewhere").as_deref(),
            Some("/a?__zem_o=https%3A%2F%2Forca.dev")
        );
        assert_eq!(proxied_path("file:///etc/passwd"), None);
    }

    #[tokio::test]
    async fn the_entry_point_redirects_to_the_path_the_site_would_have_given_it() {
        let request = Request::builder()
            .uri("/proxy?url=https%3A%2F%2Forca.dev%2Fdocs%2Fpage")
            .body(Body::empty())
            .expect("a request");

        let response = serve(State(idle_tunnel()), request).await;
        assert_eq!(response.status(), StatusCode::FOUND);
        assert_eq!(
            response
                .headers()
                .get("location")
                .and_then(|value| value.to_str().ok()),
            Some("/docs/page?__zem_o=https%3A%2F%2Forca.dev")
        );
    }

    #[tokio::test]
    async fn a_sub_resource_whose_referer_is_a_path_this_pane_served_is_placed_by_it() {
        let (outgoing, outgoing_rx) = mpsc::channel::<Vec<u8>>(8);
        let tunnel = Arc::new(Tunnel {
            outgoing,
            theme: Theme::default(),
            pending: Arc::default(),
            next_stream: AtomicU32::new(1),
            last_origin: Mutex::new(String::new()),
            served: Mutex::default(),
            directories: Mutex::default(),
            tasks: Mutex::new(Vec::new()),
        });
        let addon = tokio::spawn(answer_from_a_stub_addon(
            Arc::clone(&tunnel),
            outgoing_rx,
            "https://orca.dev/assets/chunk.js",
            2,
        ));

        // A script that names its own origin, so the pane learns which origin
        // this path came from.
        let script = Request::builder()
            .uri("/assets/main.js?__zem_o=https%3A%2F%2Forca.dev")
            .body(Body::empty())
            .expect("a request");
        let _ = serve(State(Arc::clone(&tunnel)), script).await;

        // What that script asks for next: a bare path whose referer is a path
        // with no origin of its own.
        let chunk = Request::builder()
            .uri("/assets/chunk.js")
            .header("referer", "http://127.0.0.1:5000/assets/main.js")
            .body(Body::empty())
            .expect("a request");
        let response = serve(State(Arc::clone(&tunnel)), chunk).await;
        assert_eq!(response.status(), StatusCode::OK);

        let asked = addon.await.expect("the stub addon");
        assert_eq!(
            asked,
            vec![
                "https://orca.dev/assets/main.js".to_string(),
                "https://orca.dev/assets/chunk.js".to_string(),
            ]
        );
    }

    #[tokio::test]
    async fn a_request_that_names_nothing_falls_back_to_the_panes_last_page() {
        let (outgoing, outgoing_rx) = mpsc::channel::<Vec<u8>>(8);
        let tunnel = Arc::new(Tunnel {
            outgoing,
            theme: Theme::default(),
            pending: Arc::default(),
            next_stream: AtomicU32::new(1),
            last_origin: Mutex::new("https://orca.dev".to_string()),
            served: Mutex::default(),
            directories: Mutex::default(),
            tasks: Mutex::new(Vec::new()),
        });
        let addon = tokio::spawn(answer_from_a_stub_addon(
            Arc::clone(&tunnel),
            outgoing_rx,
            "https://orca.dev/assets/chunk.js",
            1,
        ));

        let request = Request::builder()
            .uri("/assets/chunk.js")
            .body(Body::empty())
            .expect("a request");
        let response = serve(State(Arc::clone(&tunnel)), request).await;
        assert_eq!(response.status(), StatusCode::OK);

        let asked = addon.await.expect("the stub addon");
        assert_eq!(asked, vec!["https://orca.dev/assets/chunk.js".to_string()]);
    }

    /// The addon answering whatever it is asked for: a 404 for the target that
    /// is not there, a 200 for the one that is. Returns what it was asked for.
    async fn answer_from_a_stub_addon(
        tunnel: Arc<Tunnel>,
        mut outgoing: mpsc::Receiver<Vec<u8>>,
        exists: &'static str,
        expected: usize,
    ) -> Vec<String> {
        let mut decoder = Decoder::default();
        let mut asked = Vec::new();
        while let Some(bytes) = outgoing.recv().await {
            for frame in decoder.push(&bytes) {
                if frame.kind != REQUEST_HEAD {
                    continue;
                }
                let head: RequestHead =
                    serde_json::from_slice(&frame.payload).expect("a request head");
                asked.push(head.url.clone());
                let status = if head.url == exists { 200 } else { 404 };
                let sender = tunnel
                    .pending
                    .lock()
                    .unwrap()
                    .get(&frame.stream)
                    .cloned()
                    .expect("the host registered the stream before sending");
                sender
                    .send(Frame {
                        kind: RESPONSE_HEAD,
                        stream: frame.stream,
                        payload: serde_json::to_vec(&ResponseHead {
                            status,
                            headers: Vec::new(),
                            final_url: head.url,
                        })
                        .expect("a response head"),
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
            if asked.len() == expected {
                break;
            }
        }
        asked
    }

    #[tokio::test]
    async fn a_404_on_the_first_reading_falls_back_to_the_next() {
        // A module's `./app.js`: the browser resolved it against the proxy URL,
        // so it arrives as a bare path. The reading relative to the module is
        // tried first, and the root-absolute one is the fallback — the addon
        // only has the latter here.
        let (outgoing, outgoing_rx) = mpsc::channel::<Vec<u8>>(8);
        let tunnel = Arc::new(Tunnel {
            outgoing,
            theme: Theme::default(),
            pending: Arc::default(),
            next_stream: AtomicU32::new(1),
            last_origin: Mutex::new(String::new()),
            served: Mutex::default(),
            directories: Mutex::default(),
            tasks: Mutex::new(Vec::new()),
        });
        let addon = tokio::spawn(answer_from_a_stub_addon(
            Arc::clone(&tunnel),
            outgoing_rx,
            "https://cdn.example.com/app.js",
            2,
        ));

        let request = Request::builder()
            .uri("/app.js")
            .header(
                "referer",
                "http://127.0.0.1:5000/proxy?url=https%3A%2F%2Fcdn.example.com%2Fassets%2Fmain.js",
            )
            .body(Body::empty())
            .expect("a request");

        let response = serve(State(Arc::clone(&tunnel)), request).await;
        assert_eq!(response.status(), StatusCode::OK);

        let asked = addon.await.expect("the stub addon");
        assert_eq!(
            asked,
            vec![
                "https://cdn.example.com/assets/app.js".to_string(),
                "https://cdn.example.com/app.js".to_string(),
            ]
        );
    }

    #[test]
    fn directories_are_tried_most_specific_first() {
        assert_eq!(
            candidate_directories("/assets/app/chunk.js"),
            vec!["/assets/app/", "/assets/", "/"]
        );
        assert_eq!(candidate_directories("/chunk.js"), vec!["/"]);
        assert_eq!(candidate_directories("/"), vec!["/"]);
    }

    #[tokio::test]
    async fn a_webkits_document_referer_does_not_hide_a_modules_sibling_import() {
        // WebKit sends the document — not the importing module — as the
        // Referer of a module's relative import, so the import names the
        // document's origin while the file actually belongs to the CDN the
        // module came from. The directory that served the module is the clue
        // that has to survive that referer.
        let (outgoing, outgoing_rx) = mpsc::channel::<Vec<u8>>(8);
        let tunnel = Arc::new(Tunnel {
            outgoing,
            theme: Theme::default(),
            pending: Arc::default(),
            next_stream: AtomicU32::new(1),
            last_origin: Mutex::new(String::new()),
            served: Mutex::default(),
            directories: Mutex::default(),
            tasks: Mutex::new(Vec::new()),
        });
        let addon = tokio::spawn(answer_from_a_stub_addon(
            Arc::clone(&tunnel),
            outgoing_rx,
            "https://cdn.example.com/assets/chunk.js",
            3,
        ));

        let module = Request::builder()
            .uri("/assets/main.js?__zem_o=https%3A%2F%2Fcdn.example.com")
            .body(Body::empty())
            .expect("a request");
        let _ = serve(State(Arc::clone(&tunnel)), module).await;

        let import = Request::builder()
            .uri("/assets/chunk.js")
            .header(
                "referer",
                "http://127.0.0.1:5000/?__zem_o=https%3A%2F%2Fsite.example.com",
            )
            .header("sec-fetch-dest", "script")
            .body(Body::empty())
            .expect("a request");
        let response = serve(State(Arc::clone(&tunnel)), import).await;
        assert_eq!(response.status(), StatusCode::OK);

        let asked = addon.await.expect("the stub addon");
        assert_eq!(
            asked,
            vec![
                "https://cdn.example.com/assets/main.js".to_string(),
                "https://site.example.com/assets/chunk.js".to_string(),
                "https://cdn.example.com/assets/chunk.js".to_string(),
            ]
        );
        // The fallback, not the wrong first candidate, is what the pane
        // remembers for the next import.
        assert_eq!(
            tunnel.last_origin.lock().unwrap().as_str(),
            "https://cdn.example.com"
        );
        assert_eq!(
            tunnel
                .served
                .lock()
                .unwrap()
                .get("/assets/chunk.js")
                .map(String::as_str),
            Some("https://cdn.example.com")
        );
    }

    #[tokio::test]
    async fn an_html_page_for_a_script_falls_back_to_the_next_origin() {
        // A wrong origin can answer a missing asset with its SPA shell and a
        // 200. A script request getting HTML is a miss even without a 404.
        let (outgoing, outgoing_rx) = mpsc::channel::<Vec<u8>>(8);
        let tunnel = Arc::new(Tunnel {
            outgoing,
            theme: Theme::default(),
            pending: Arc::default(),
            next_stream: AtomicU32::new(1),
            last_origin: Mutex::new(String::new()),
            served: Mutex::default(),
            directories: Mutex::default(),
            tasks: Mutex::new(Vec::new()),
        });
        tunnel.directories.lock().unwrap().insert(
            "/assets/".to_string(),
            vec!["https://cdn.example.com".to_string()],
        );
        let addon = tokio::spawn(answer_with_html_for_missing_targets(
            Arc::clone(&tunnel),
            outgoing_rx,
            "https://cdn.example.com/assets/chunk.js",
            2,
        ));

        let import = Request::builder()
            .uri("/assets/chunk.js")
            .header(
                "referer",
                "http://127.0.0.1:5000/?__zem_o=https%3A%2F%2Fsite.example.com",
            )
            .header("sec-fetch-dest", "script")
            .body(Body::empty())
            .expect("a request");
        let response = serve(State(Arc::clone(&tunnel)), import).await;
        assert_eq!(response.status(), StatusCode::OK);

        let asked = addon.await.expect("the stub addon");
        assert_eq!(
            asked,
            vec![
                "https://site.example.com/assets/chunk.js".to_string(),
                "https://cdn.example.com/assets/chunk.js".to_string(),
            ]
        );
    }

    /// The addon answering like a site whose wrong origin serves its SPA shell
    /// with a 200, and whose CDN serves the script.
    async fn answer_with_html_for_missing_targets(
        tunnel: Arc<Tunnel>,
        mut outgoing: mpsc::Receiver<Vec<u8>>,
        exists: &'static str,
        expected: usize,
    ) -> Vec<String> {
        let mut decoder = Decoder::default();
        let mut asked = Vec::new();
        while let Some(bytes) = outgoing.recv().await {
            for frame in decoder.push(&bytes) {
                if frame.kind != REQUEST_HEAD {
                    continue;
                }
                let head: RequestHead =
                    serde_json::from_slice(&frame.payload).expect("a request head");
                asked.push(head.url.clone());
                let (status, content_type) = if head.url == exists {
                    (200, "application/javascript")
                } else {
                    (200, "text/html")
                };
                let sender = tunnel
                    .pending
                    .lock()
                    .unwrap()
                    .get(&frame.stream)
                    .cloned()
                    .expect("the host registered the stream before sending");
                sender
                    .send(Frame {
                        kind: RESPONSE_HEAD,
                        stream: frame.stream,
                        payload: serde_json::to_vec(&ResponseHead {
                            status,
                            headers: vec![("content-type".to_string(), content_type.to_string())],
                            final_url: head.url,
                        })
                        .expect("a response head"),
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
            if asked.len() == expected {
                break;
            }
        }
        asked
    }

    #[test]
    fn streams_never_reuse_zero() {
        let tunnel = Tunnel {
            outgoing: mpsc::channel(1).0,
            theme: Theme::default(),
            pending: Arc::default(),
            next_stream: AtomicU32::new(u32::MAX),
            last_origin: Mutex::new(String::new()),
            served: Mutex::default(),
            directories: Mutex::default(),
            tasks: Mutex::new(Vec::new()),
        };
        assert_eq!(tunnel.next_stream(), u32::MAX);
        assert_eq!(tunnel.next_stream(), 1);
        assert_eq!(tunnel.next_stream(), 2);
    }

    /// A tunnel with no socket behind it, for the tests that only exercise how
    /// frames are handed to a response body.
    fn idle_tunnel() -> Arc<Tunnel> {
        Arc::new(Tunnel {
            outgoing: mpsc::channel(1).0,
            theme: Theme::default(),
            pending: Arc::default(),
            next_stream: AtomicU32::new(1),
            last_origin: Mutex::new(String::new()),
            served: Mutex::default(),
            directories: Mutex::default(),
            tasks: Mutex::new(Vec::new()),
        })
    }

    /// The body of an error page, read back out of the response.
    async fn error_page_of(theme: &Theme, message: &str) -> String {
        let response = error_response(StatusCode::BAD_GATEWAY, message, theme);
        let bytes = axum::body::to_bytes(response.into_body(), 64 * 1024)
            .await
            .expect("a body");
        String::from_utf8_lossy(&bytes).to_string()
    }

    #[tokio::test]
    async fn the_error_page_uses_the_apps_foreground_and_paints_no_background() {
        let theme = Theme {
            foreground: "#ffffff".to_string(),
        };
        let page = error_page_of(&theme, "failed to fetch https://nice.ir/").await;

        assert!(page.contains("color:#ffffff"), "{page}");
        assert!(page.contains("failed to fetch https://nice.ir/"), "{page}");
        // The pane's own surface is behind the iframe, so the page must not
        // paint over it — on the root, which is where the canvas comes from,
        // and on the body.
        assert!(
            page.contains("<html style='background:transparent'>"),
            "{page}"
        );
        assert!(
            page.contains("background:transparent;color:#ffffff"),
            "{page}"
        );
    }

    #[tokio::test]
    async fn a_theme_color_cannot_end_the_attribute_it_is_written_into() {
        let theme = Theme {
            // A color that would otherwise close the attribute and start a tag.
            foreground: "#fff'><script>alert(1)</script>".to_string(),
        };
        let page = error_page_of(&theme, "boom").await;

        // The page has no scripts of its own, and the delimiter that would have
        // opened a second attribute is gone: it is written with exactly the
        // three style attributes it has.
        assert!(!page.contains("<script"), "{page}");
        assert_eq!(page.matches('\'').count(), 6, "{page}");
    }

    #[tokio::test]
    async fn a_modern_color_syntax_survives_untouched() {
        let theme = Theme {
            foreground: "oklch(0.72 0.11 250)".to_string(),
        };
        let page = error_page_of(&theme, "boom").await;

        assert!(page.contains("color:oklch(0.72 0.11 250)"), "{page}");
    }

    #[tokio::test]
    async fn a_caller_that_sent_no_theme_gets_the_platforms_own_scheme() {
        let page = error_page_of(&Theme::default(), "boom").await;

        assert!(page.contains("color-scheme:light dark"), "{page}");
        assert!(page.contains("color:CanvasText"), "{page}");
        assert!(page.contains("background:transparent"), "{page}");
    }

    #[tokio::test]
    async fn the_body_is_pulled_out_of_the_tunnel_as_it_arrives() {
        let tunnel = idle_tunnel();
        let (tx, rx) = mpsc::unbounded_channel::<Frame>();
        tunnel.pending.lock().unwrap().insert(9, tx.clone());
        let mut body = Box::pin(body_stream(Arc::clone(&tunnel), 9, rx));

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
        assert!(!tunnel.pending.lock().unwrap().contains_key(&9));
    }

    #[tokio::test]
    async fn a_response_the_addon_could_not_finish_ends_the_stream() {
        let tunnel = idle_tunnel();
        let (tx, rx) = mpsc::unbounded_channel::<Frame>();
        tunnel.pending.lock().unwrap().insert(9, tx.clone());
        let mut body = Box::pin(body_stream(Arc::clone(&tunnel), 9, rx));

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
        assert!(!tunnel.pending.lock().unwrap().contains_key(&9));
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
    fn a_pane_closed_while_its_open_is_in_flight_leaves_no_tunnel() {
        let tunnels = Tunnels::default();
        let (generation, replaced) = tunnels.begin(7);
        assert!(replaced.is_none());

        // The pane unmounts before the open lands, so there is nothing to retire
        // — and the open that is still in flight must not land afterwards.
        assert!(tunnels.retire(7).is_none());
        assert!(!tunnels.land(7, generation, &idle_tunnel()));
    }

    #[test]
    fn a_second_open_supersedes_the_first() {
        let tunnels = Tunnels::default();
        let (first, _) = tunnels.begin(7);
        let (second, replaced) = tunnels.begin(7);
        assert!(
            replaced.is_none(),
            "an open in flight has no tunnel to replace"
        );

        assert!(!tunnels.land(7, first, &idle_tunnel()));
        assert!(tunnels.land(7, second, &idle_tunnel()));
    }

    #[test]
    fn reopening_a_pane_retires_the_tunnel_it_replaces() {
        let tunnels = Tunnels::default();
        let (generation, _) = tunnels.begin(7);
        let tunnel = idle_tunnel();
        assert!(tunnels.land(7, generation, &tunnel));

        let (_, replaced) = tunnels.begin(7);
        assert!(Arc::ptr_eq(
            &replaced.expect("the tunnel it replaces"),
            &tunnel
        ));
    }

    #[test]
    fn an_ended_stream_retires_only_the_tunnel_it_carried() {
        let tunnels = Tunnels::default();
        let (generation, _) = tunnels.begin(7);
        let tunnel = idle_tunnel();
        assert!(tunnels.land(7, generation, &tunnel));

        assert!(Arc::ptr_eq(
            &tunnels.end(7, generation).expect("its tunnel"),
            &tunnel
        ));
        assert!(tunnels.end(7, generation).is_none(), "already retired");

        // A pane opened again keeps its newer tunnel when the older stream ends.
        let (older, _) = tunnels.begin(7);
        assert!(tunnels.land(7, older, &idle_tunnel()));
        let (newer, replaced) = tunnels.begin(7);
        assert!(replaced.is_some());
        let current = idle_tunnel();
        assert!(tunnels.land(7, newer, &current));

        assert!(tunnels.end(7, older).is_none());
        assert!(Arc::ptr_eq(
            &tunnels.end(7, newer).expect("the newer tunnel"),
            &current
        ));
    }

    #[test]
    fn a_stream_that_ends_before_the_tunnel_lands_is_remembered() {
        let tunnels = Tunnels::default();
        let (generation, _) = tunnels.begin(7);
        let ended = AtomicBool::new(false);

        // Nothing has landed, so the reaper retires nothing — the open that is
        // still landing reads the flag and retires the tunnel itself.
        end_stream(&tunnels, 7, generation, &ended);
        assert!(ended.load(Ordering::SeqCst));
        assert!(tunnels.end(7, generation).is_none());
    }

    #[test]
    fn a_failed_open_leaves_no_slot_behind() {
        let tunnels = Tunnels::default();
        let (generation, _) = tunnels.begin(7);
        tunnels.abandon(7, generation);

        assert!(!tunnels.land(7, generation, &idle_tunnel()));
    }
}
