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
use std::sync::atomic::{AtomicU32, Ordering};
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

/// How many frames a single request may have queued before the reader has to
/// wait for it — enough that a fast page load never stalls on the tunnel.
const RESPONSE_QUEUE: usize = 256;

/// The addon's own limit; a larger frame means the stream is broken.
const MAX_FRAME_LEN: usize = 16 * 1024 * 1024;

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

/// One pane's tunnel: the loopback proxy plus the socket behind it.
struct Tunnel {
    /// Frames for the addon; the writer task turns them into pane-stream input.
    outgoing: mpsc::Sender<Vec<u8>>,
    pending: Arc<Mutex<HashMap<u32, mpsc::Sender<Frame>>>>,
    next_stream: AtomicU32,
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
#[derive(Default)]
pub struct Tunnels {
    panes: Mutex<HashMap<i32, Arc<Tunnel>>>,
}

impl fmt::Debug for Tunnels {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let open = self
            .panes
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .len();
        write!(f, "Tunnels({open} open)")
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
pub async fn open(state: &ServeState, pane_id: i32) -> Result<TunnelInfo, String> {
    // A remount opens the pane's tunnel again; the previous one would keep
    // serving the same pane id's stream.
    close(state, pane_id).await;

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
    let pending: Arc<Mutex<HashMap<u32, mpsc::Sender<Frame>>>> = Arc::default();

    let writer = tokio::spawn(async move {
        while let Some(frame) = outgoing_rx.recv().await {
            let input = serde_json::json!({
                "pane_id": pane_id,
                "kind": "input",
                "data": frame,
            });
            if write.send(Message::Text(input.to_string().into())).await.is_err() {
                break;
            }
        }
    });

    let reader_pending = Arc::clone(&pending);
    let reader = tokio::spawn(async move {
        let mut decoder = Decoder::default();
        while let Some(Ok(message)) = read.next().await {
            match message {
                Message::Binary(bytes) => {
                    for frame in decoder.push(&bytes) {
                        let sender = reader_pending
                            .lock()
                            .unwrap_or_else(|poisoned| poisoned.into_inner())
                            .get(&frame.stream)
                            .cloned();
                        if let Some(sender) = sender {
                            let _ = sender.send(frame).await;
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
        pending,
        next_stream: AtomicU32::new(1),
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

    state
        .tunnels
        .panes
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .insert(pane_id, tunnel);

    Ok(TunnelInfo {
        base_url: format!("http://127.0.0.1:{port}"),
        port,
    })
}

/// Close a pane's tunnel and stop its proxy.
pub async fn close(state: &ServeState, pane_id: i32) {
    let tunnel = state
        .tunnels
        .panes
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .remove(&pane_id);
    if let Some(tunnel) = tunnel {
        tunnel.shutdown();
    }
}

/// Serve one iframe request: resolve what it is for, tunnel it, write the
/// answer back.
async fn serve(State(tunnel): State<Arc<Tunnel>>, request: Request) -> Response {
    let (parts, body) = request.into_parts();
    let target = match resolve_target(&parts.uri, &parts.headers) {
        Some(target) => target,
        None => {
            return error_response(
                StatusCode::BAD_GATEWAY,
                "this request does not name a page to load",
            )
        }
    };

    let body = match axum::body::to_bytes(body, MAX_REQUEST_BODY).await {
        Ok(body) => body,
        Err(_) => return error_response(StatusCode::PAYLOAD_TOO_LARGE, "the request is too large"),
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

    let head = RequestHead {
        method: parts.method.as_str().to_string(),
        url: target,
        headers,
    };
    let stream = tunnel.next_stream();
    let (tx, mut rx) = mpsc::channel::<Frame>(RESPONSE_QUEUE);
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
                &serde_json::to_vec(&head).unwrap_or_default(),
            )
            .await?;
        for chunk in body.chunks(64 * 1024) {
            tunnel.send(REQUEST_BODY, stream, chunk).await?;
        }
        tunnel.send(REQUEST_END, stream, &[]).await
    }
    .await;

    if let Err(message) = sent {
        forget(&tunnel, stream);
        return error_response(StatusCode::BAD_GATEWAY, &message);
    }

    let response = match rx.recv().await {
        Some(frame) if frame.kind == RESPONSE_HEAD => {
            match serde_json::from_slice::<ResponseHead>(&frame.payload) {
                Ok(head) => head,
                Err(error) => {
                    forget(&tunnel, stream);
                    return error_response(
                        StatusCode::BAD_GATEWAY,
                        &format!("the server sent a malformed response: {error}"),
                    );
                }
            }
        }
        Some(frame) if frame.kind == ERROR => {
            forget(&tunnel, stream);
            let message = serde_json::from_slice::<ErrorPayload>(&frame.payload)
                .map(|payload| payload.message)
                .unwrap_or_else(|_| "the server refused the request".to_string());
            return error_response(StatusCode::BAD_GATEWAY, &message);
        }
        _ => {
            forget(&tunnel, stream);
            return error_response(StatusCode::BAD_GATEWAY, "the pane tunnel closed");
        }
    };

    let mut body = Vec::new();
    while let Some(frame) = rx.recv().await {
        match frame.kind {
            RESPONSE_BODY => body.extend_from_slice(&frame.payload),
            RESPONSE_END => break,
            ERROR => {
                forget(&tunnel, stream);
                let message = serde_json::from_slice::<ErrorPayload>(&frame.payload)
                    .map(|payload| payload.message)
                    .unwrap_or_else(|_| "the server refused the request".to_string());
                return error_response(StatusCode::BAD_GATEWAY, &message);
            }
            _ => {}
        }
    }
    forget(&tunnel, stream);

    build_response(response, body)
}

fn forget(tunnel: &Tunnel, stream: u32) {
    tunnel
        .pending
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .remove(&stream);
}

fn build_response(head: ResponseHead, body: Vec<u8>) -> Response {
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
    builder
        .body(Body::from(Bytes::from(body)))
        .unwrap_or_else(|_| error_response(StatusCode::BAD_GATEWAY, "cannot build the response"))
}

/// The target a request on the proxy origin is for.
///
/// `/proxy?url=<target>` names it directly. Anything else is a sub-resource the
/// page's own scripts resolved against the proxy origin — which the HTML
/// rewriter never saw — so it is resolved against the target of the page that
/// asked for it, taken from the `Referer`.
fn resolve_target(uri: &Uri, headers: &HeaderMap) -> Option<String> {
    if uri.path() == "/proxy" {
        return target_from_query(uri.query().unwrap_or(""));
    }
    let referer = headers.get("referer")?.to_str().ok()?;
    let referer = reqwest::Url::parse(referer).ok()?;
    if referer.path() != "/proxy" {
        return None;
    }
    let page = referer
        .query_pairs()
        .find(|(name, _)| name == "url")
        .map(|(_, value)| value.into_owned())?;
    let page = reqwest::Url::parse(&page).ok()?;
    let origin = page.origin().ascii_serialization();
    if origin.is_empty() || origin == "null" {
        return None;
    }
    let path = uri.path_and_query().map(|pq| pq.as_str()).unwrap_or("/");
    Some(format!("{origin}{path}"))
}

fn target_from_query(query: &str) -> Option<String> {
    let url = reqwest::Url::parse(&format!("http://127.0.0.1/proxy?{query}")).ok()?;
    url.query_pairs()
        .find(|(name, _)| name == "url")
        .map(|(_, value)| value.into_owned())
}

fn error_response(status: StatusCode, message: &str) -> Response {
    let body = format!(
        "<!doctype html><meta charset=utf-8><title>Zem browser pane</title>\
         <body style='font-family:system-ui;padding:2rem'>\
         <h2>This page could not be loaded</h2><p>{}</p>\
         <p style='opacity:.6;font-size:.85rem'>Pages are fetched on the server, not on \
         this machine.</p></body>",
        message.replace('<', "&lt;").replace('>', "&gt;")
    );
    Response::builder()
        .status(status)
        .header(axum::http::header::CONTENT_TYPE, "text/html; charset=utf-8")
        .body(Body::from(body))
        .unwrap_or_else(|_| Response::builder().status(status).body(Body::empty()).unwrap())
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
        let uri: Uri = "/proxy?url=http%3A%2F%2Flocalhost%3A3000%2Fdocs".parse().unwrap();
        let target = resolve_target(&uri, &HeaderMap::new()).unwrap();
        assert_eq!(target, "http://localhost:3000/docs");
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
        let target = resolve_target(&uri, &headers).unwrap();
        assert_eq!(target, "http://localhost:3000/_next/static/app.js?v=2");
    }

    #[test]
    fn refuses_a_request_it_cannot_place() {
        let uri: Uri = "/favicon.ico".parse().unwrap();
        assert!(resolve_target(&uri, &HeaderMap::new()).is_none());

        // A referer that is not a proxy url says nothing about the target.
        let mut headers = HeaderMap::new();
        headers.insert(
            "referer",
            HeaderValue::from_static("http://127.0.0.1:5000/other"),
        );
        assert!(resolve_target(&uri, &headers).is_none());
    }

    #[test]
    fn streams_never_reuse_zero() {
        let tunnel = Tunnel {
            outgoing: mpsc::channel(1).0,
            pending: Arc::default(),
            next_stream: AtomicU32::new(u32::MAX),
            tasks: Mutex::new(Vec::new()),
        };
        assert_eq!(tunnel.next_stream(), u32::MAX);
        assert_eq!(tunnel.next_stream(), 1);
        assert_eq!(tunnel.next_stream(), 2);
    }

    #[tokio::test]
    async fn mints_a_pane_token_with_this_hosts_credential() {
        let (port, received) = stub_token_server();
        let proxy = Proxy::new(format!("http://127.0.0.1:{port}"));

        let token = mint_stream_token(&proxy, Some("host-token"), 7)
            .await
            .expect("token");
        assert_eq!(token, "minted");

        let request = received.lock().expect("captured").clone().unwrap_or_default();
        assert!(request.contains("POST /api/auth/ws-token"), "{request}");
        assert!(request.contains("authorization: Bearer host-token"), "{request}");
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
}
