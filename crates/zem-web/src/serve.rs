//! The HTTP surface: the built SPA, the host duties the browser build cannot
//! perform itself, and the API of the server this host is connected to.
//!
//! The browser holds nothing: no server address, no token, no pairing. It talks
//! to this origin, and this host talks to the server — with the credential it
//! was paired with, kept in the OS keychain. That is what makes the app the same
//! for every browser that opens it.
//!
//! Three rules, all in [`guard`]:
//!
//! * **Peer address is the credential.** Everything under `/host/` except the
//!   pane bundles — and the whole of the connected server's API, which is
//!   reached with this host's own credential — is answered for loopback peers
//!   only.
//! * **A mutation must come from this server's own page**, a loopback origin,
//!   or something that is not a browser. That is what stops a foreign page from
//!   driving a loopback host with a form post.
//! * **The page's identity never reaches the server.** `Origin` and
//!   `Authorization` are dropped on the way through, so the server vets a client
//!   it paired with rather than a page it has never seen.

use std::collections::HashMap;
use std::io;
use std::net::{IpAddr, SocketAddr};
use std::path::PathBuf;
use std::pin::Pin;
use std::sync::{Arc, Mutex};
use std::task::{Context as TaskContext, Poll};

use axum::body::Bytes;
use axum::extract::{ConnectInfo, Path as UrlPath, Request, State};
use axum::http::{header, HeaderMap, HeaderValue, Method, StatusCode};
use axum::middleware::{from_fn_with_state, Next};
use axum::response::Response;
use axum::routing::{any, get, post};
use axum::Router;
use hyper_util::rt::TokioIo;
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt, ReadBuf};
use tokio::net::TcpStream;

use crate::fonts;
use crate::origin;
use crate::secrets::{self, TokenStore};
use crate::spa;
use crate::{config, connections, detect, ext_install, lifecycle};

/// Everything the handlers touch. Injectable, so tests never read or write a
/// real home directory.
/// Where a raw connection goes.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Authority {
    pub host: String,
    pub port: u16,
    /// Whether the connection is TLS.
    pub tls: bool,
}

impl Authority {
    /// The `Host` header for this authority: an IPv6 literal is bracketed and
    /// the scheme's default port is left off.
    pub fn host_header(&self) -> String {
        let host = if self.host.contains(':') {
            format!("[{}]", self.host)
        } else {
            self.host.clone()
        };
        let default_port = if self.tls { 443 } else { 80 };
        if self.port == default_port {
            host
        } else {
            format!("{host}:{}", self.port)
        }
    }

    /// Whether this authority names this machine.
    pub fn is_loopback(&self) -> bool {
        is_loopback_host(&self.host)
    }

    /// Open a connection to this authority, wrapped in TLS when it is https.
    async fn connect(&self) -> io::Result<Upstream> {
        let stream = TcpStream::connect((self.host.as_str(), self.port)).await?;
        if !self.tls {
            return Ok(Upstream::Plain(stream));
        }
        let connector = native_tls::TlsConnector::new()
            .map_err(|error| io::Error::other(error.to_string()))?;
        let stream = tokio_native_tls::TlsConnector::from(connector)
            .connect(&self.host, stream)
            .await
            .map_err(|error| io::Error::other(error.to_string()))?;
        Ok(Upstream::Tls(stream))
    }
}

impl std::fmt::Display for Authority {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}:{}", self.host, self.port)
    }
}

/// A connection to an upstream: plain, or wrapped in TLS.
enum Upstream {
    Plain(TcpStream),
    Tls(tokio_native_tls::TlsStream<TcpStream>),
}

impl AsyncRead for Upstream {
    fn poll_read(
        self: Pin<&mut Self>,
        cx: &mut TaskContext<'_>,
        buf: &mut ReadBuf<'_>,
    ) -> Poll<io::Result<()>> {
        match self.get_mut() {
            Upstream::Plain(stream) => Pin::new(stream).poll_read(cx, buf),
            Upstream::Tls(stream) => Pin::new(stream).poll_read(cx, buf),
        }
    }
}

impl AsyncWrite for Upstream {
    fn poll_write(
        self: Pin<&mut Self>,
        cx: &mut TaskContext<'_>,
        buf: &[u8],
    ) -> Poll<io::Result<usize>> {
        match self.get_mut() {
            Upstream::Plain(stream) => Pin::new(stream).poll_write(cx, buf),
            Upstream::Tls(stream) => Pin::new(stream).poll_write(cx, buf),
        }
    }

    fn poll_flush(self: Pin<&mut Self>, cx: &mut TaskContext<'_>) -> Poll<io::Result<()>> {
        match self.get_mut() {
            Upstream::Plain(stream) => Pin::new(stream).poll_flush(cx),
            Upstream::Tls(stream) => Pin::new(stream).poll_flush(cx),
        }
    }

    fn poll_shutdown(self: Pin<&mut Self>, cx: &mut TaskContext<'_>) -> Poll<io::Result<()>> {
        match self.get_mut() {
            Upstream::Plain(stream) => Pin::new(stream).poll_shutdown(cx),
            Upstream::Tls(stream) => Pin::new(stream).poll_shutdown(cx),
        }
    }
}

/// An upstream this host forwards to, and a pooled client for it.
#[derive(Debug, Clone)]
pub struct Proxy {
    /// Base URL, e.g. `http://127.0.0.1:1420`.
    pub base: String,
    /// Pooled client, so one page load does not open a connection per module.
    pub client: reqwest::Client,
}

impl Proxy {
    /// An upstream on `base`, with a pooled client for it.
    ///
    /// An upstream on this machine is reached directly. reqwest otherwise
    /// honours this machine's proxy configuration — the macOS system proxy, or
    /// `HTTP_PROXY` — and its exception list does not keep loopback out of it,
    /// so every module and API call would be carried by a proxy that has
    /// nothing to do with this machine. That is slow enough to look like an app
    /// that never finishes loading.
    pub fn new(base: String) -> Self {
        let client = if is_loopback_base(&base) {
            direct_client()
        } else {
            reqwest::Client::new()
        };
        Self { base, client }
    }

    /// Where a raw connection goes, or `None` when the base is not an absolute
    /// http(s) URL.
    pub fn authority(&self) -> Option<Authority> {
        authority_of(&self.base)
    }
}

/// Where a raw connection to `base` goes, or `None` when it is not an absolute
/// http(s) URL.
fn authority_of(base: &str) -> Option<Authority> {
    let (rest, tls) = match base.strip_prefix("http://") {
        Some(rest) => (rest, false),
        None => (base.strip_prefix("https://")?, true),
    };
    let authority = rest.split('/').next()?;
    // An IPv6 literal is bracketed, so the last colon is the port.
    let (host, port) = match authority.rsplit_once(':') {
        Some((host, port)) => (host, port.parse::<u16>().ok()?),
        None => (authority, if tls { 443 } else { 80 }),
    };
    let host = host.trim_start_matches('[').trim_end_matches(']');
    if host.is_empty() {
        return None;
    }
    Some(Authority {
        host: host.to_string(),
        port,
        tls,
    })
}

/// Whether an upstream's base names this machine.
fn is_loopback_base(base: &str) -> bool {
    authority_of(base).is_some_and(|authority| authority.is_loopback())
}

/// A pooled client that reaches its upstream directly, never through a proxy.
fn direct_client() -> reqwest::Client {
    reqwest::Client::builder()
        .no_proxy()
        .build()
        .expect("a client without a proxy")
}

#[derive(Debug, Clone)]
pub struct ServeState {
    /// Serve the SPA from this directory instead of the embedded build.
    pub web_root: Option<PathBuf>,
    /// `~/.config/zem/config.json`.
    pub config_path: PathBuf,
    /// `~/.zem/connections.json`.
    pub connections_path: PathBuf,
    /// `~/.zem/extensions` — pane bundles the browser loads.
    pub extensions_dir: PathBuf,
    /// System fonts this machine can hand to the web client, for browsers
    /// without the Local Font Access API (the desktop webview).
    pub fonts: fonts::FontCache,
    /// How detection looks at this machine.
    pub detect: detect::DetectOptions,
    /// Forward what this host does not own to a dev server instead of serving
    /// the built app. `None` in production.
    pub dev_proxy: Option<Proxy>,
    /// Forward the server's API and sockets here instead of to the server this
    /// host is connected to. `None` in production, where the connection decides.
    pub api_proxy: Option<Proxy>,
    /// Pooled client for the server this host is connected to.
    pub api_client: reqwest::Client,
    /// Pooled client for an upstream on this machine, which is never reached
    /// through a proxy (see [`Proxy::new`]).
    pub direct_client: reqwest::Client,
    /// Where the tokens this host was paired with live.
    pub tokens: Arc<dyn TokenStore>,
    /// Tokens already read from the store, so one page load does not ask the
    /// keychain for the same credential on every request. The handlers that
    /// change the store keep this in step with it.
    pub token_cache: Arc<Mutex<HashMap<String, Option<String>>>>,
    /// The panes' local origins: a loopback origin per pane, each carrying its
    /// requests to that pane's addon over the pane's stream.
    pub origins: Arc<origin::Origins>,
}

impl ServeState {
    /// This user's paths, with the embedded SPA.
    pub fn from_env() -> Self {
        Self {
            web_root: None,
            config_path: config::config_path(),
            connections_path: connections::connections_path(),
            extensions_dir: connections::data_dir().join("extensions"),
            fonts: fonts::FontCache::system(),
            detect: detect::DetectOptions::from_env(),
            dev_proxy: None,
            api_proxy: None,
            api_client: reqwest::Client::new(),
            direct_client: direct_client(),
            tokens: Arc::new(secrets::Keychain),
            token_cache: Arc::new(Mutex::new(HashMap::new())),
            origins: Arc::new(origin::Origins::with_registry(
                connections::data_dir().join("pane-origins.json"),
            )),
        }
    }

    /// The pooled client for an upstream: one on this machine is reached
    /// directly, never through a proxy.
    fn client_for(&self, base: &str) -> reqwest::Client {
        if is_loopback_base(base) {
            self.direct_client.clone()
        } else {
            self.api_client.clone()
        }
    }
}

/// The router: the app for everyone, the host surface and the connected
/// server's API for this machine.
pub fn router(state: Arc<ServeState>) -> Router {
    let mut app = Router::new()
        .route("/host/detect", get(detect_route))
        .route("/host/config", get(read_config).put(write_config))
        .route("/host/connections", get(list_connections).post(add_connection))
        .route("/host/connections/active", post(set_active_connection))
        .route("/host/connections/remove", post(remove_connection))
        .route("/host/extensions/install", post(extension_install))
        .route("/host/extensions/uninstall", post(extension_uninstall))
        .route("/host/server/start", post(server_start))
        .route("/host/server/stop", post(server_stop))
        .route("/host/server/restart", post(server_restart))
        // System fonts for the terminal pane: WebKit has no Local Font Access
        // API, so the host reads the machine's fonts and serves their bytes.
        .route("/host/fonts", get(host_fonts_list))
        .route("/host/fonts/resolve", get(host_fonts_resolve))
        // A pane's local origin: the loopback origin its iframe loads from, with
        // every request carried to the pane's addon as the browser made it.
        .route("/host/pane/origin/open", post(pane_origin_open))
        .route("/host/pane/origin/close", post(pane_origin_close))
        // The connected server's API and sockets, on this origin: the client
        // needs no cross-origin grant, no address and no credential of its own.
        .route("/api", any(api_proxy_route))
        .route("/api/{*path}", any(api_proxy_route))
        .route("/ws", any(api_proxy_route))
        .route("/ws/{*path}", any(api_proxy_route))
        .route("/api-docs/{*path}", any(api_proxy_route));

    app = if state.dev_proxy.is_some() {
        // Pane bundles come from disk here even in dev. They are built
        // artifacts, and the app resolves the shared runtime through the import
        // map in its own HTML, so a pane served raw resolves the very same
        // `/vendor/*` modules the app does — one React, one paneRegistry.
        // Forwarding them to the dev server instead made every pane open an
        // on-demand transform of the bundle plus its dependency graph.
        app.route("/host/extensions/{*path}", get(extension_bundle))
            .fallback(dev_proxy_route)
    } else {
        app.route("/host/extensions/{*path}", get(extension_bundle))
            .fallback(spa_route)
    };

    app.layer(from_fn_with_state(state.clone(), guard))
        .with_state(state)
}

/// Serve this host on a socket the caller has already bound.
///
/// An embedder binds first so it knows the port before anything is served —
/// the desktop shell loads its webview from this address — and hands the
/// listener over. The peer address stays available to the guard, which is what
/// decides whether a request comes from this machine.
pub async fn serve(
    listener: std::net::TcpListener,
    state: Arc<ServeState>,
) -> io::Result<()> {
    listener.set_nonblocking(true)?;
    let listener = tokio::net::TcpListener::from_std(listener)?;
    axum::serve(
        listener,
        router(state).into_make_service_with_connect_info::<SocketAddr>(),
    )
    .await
}

// ─── Policy ──────────────────────────────────────────────────────────────

/// Whether this peer is on this machine.
fn peer_is_local(peer: IpAddr) -> bool {
    peer.is_loopback()
}

/// Whether a path is answered for every peer.
///
/// The SPA is, and so are the pane bundles: they are app code the browser has
/// to load to run at all. Everything else under `/host/` touches this machine's
/// files or server — and the connected server's API is reached with this host's
/// own credential, so it is this machine's surface too. A browser elsewhere can
/// use the app; nothing off this machine can act as the owner.
fn is_open(method: &Method, path: &str) -> bool {
    if is_server_path(path) {
        return false;
    }
    if !path.starts_with("/host/") {
        return true;
    }
    method == Method::GET && path.starts_with("/host/extensions/")
}

/// Whether a path belongs to the connected server rather than to this host.
fn is_server_path(path: &str) -> bool {
    path == "/api"
        || path.starts_with("/api/")
        || path == "/ws"
        || path.starts_with("/ws/")
        || path.starts_with("/api-docs")
}

/// Whether a mutating request came from a page this server served, a loopback
/// page, or something that is not a browser at all.
fn mutating_origin_allowed(origin: Option<&str>, host_header: Option<&str>) -> bool {
    let Some(raw) = origin else {
        return true; // not a browser: there is no page to forge
    };
    let origin = raw.trim().trim_end_matches('/').to_ascii_lowercase();
    if origin.is_empty() || origin == "null" {
        return false;
    }
    if let Some(host) = host_header {
        let host = host.trim().to_ascii_lowercase();
        if !host.is_empty() && (origin == format!("http://{host}") || origin == format!("https://{host}"))
        {
            return true;
        }
    }
    is_loopback_origin(&origin)
}

/// Whether an origin's host is a loopback name, ignoring its port.
fn is_loopback_origin(origin: &str) -> bool {
    let Some(without_scheme) = origin
        .strip_prefix("http://")
        .or_else(|| origin.strip_prefix("https://"))
    else {
        // A custom scheme that happens to name localhost is a different trust
        // question and is not granted here.
        return false;
    };
    let authority = without_scheme
        .split(['/', '?', '#'])
        .next()
        .unwrap_or(without_scheme);
    let authority = authority
        .rsplit_once('@')
        .map(|(_, host)| host)
        .unwrap_or(authority);
    is_loopback_host(authority_host(authority))
}

/// The host of an authority: `host[:port]`, or `[v6][:port]`.
fn authority_host(authority: &str) -> &str {
    if let Some(bracketed) = authority.strip_prefix('[') {
        return bracketed.split(']').next().unwrap_or(bracketed);
    }
    authority.split(':').next().unwrap_or(authority)
}

/// Whether a host names this machine.
fn is_loopback_host(host: &str) -> bool {
    host == "localhost" || host.parse::<IpAddr>().is_ok_and(|ip| ip.is_loopback())
}

// ─── Guard ───────────────────────────────────────────────────────────────

async fn guard(request: Request, next: Next) -> Response {
    let path = request.uri().path().to_string();
    let method = request.method().clone();

    let peer = request
        .extensions()
        .get::<ConnectInfo<SocketAddr>>()
        .map(|info| info.0.ip());
    // No recorded peer means the connection layer did not tell us where this
    // came from; fail closed rather than assume the best.
    let local = peer.is_some_and(peer_is_local);

    if !local && !is_open(&method, &path) {
        return text(
            StatusCode::FORBIDDEN,
            "This host surface is available on this machine only",
        );
    }

    // Anything that can change state has to come from a page this server
    // served, a loopback page, or something that is not a browser. The API is
    // proxied as a loopback peer, so this is also what stops a foreign page
    // from driving the local server through this host.
    let origin = header_string(&request, header::ORIGIN);
    let host = header_string(&request, header::HOST);
    let origin_allowed = origin
        .as_deref()
        .is_some_and(|raw| mutating_origin_allowed(Some(raw), host.as_deref()));

    // A browser sends a preflight before anything that is not a simple request,
    // and it never sends the request itself unless the answer allows it. So the
    // preflight is judged by the same rule as the request it precedes — an
    // origin this host would accept must not be turned away here, or every call
    // carrying a `Content-Type` or an `Authorization` header fails before it is
    // sent.
    if method == Method::OPTIONS {
        if let Some(raw) = origin.as_deref() {
            if !origin_allowed {
                return text(StatusCode::FORBIDDEN, "Origin not allowed");
            }
            let requested = header_string(&request, header::ACCESS_CONTROL_REQUEST_HEADERS);
            let mut response = preflight(requested.as_deref());
            allow_origin(&mut response, raw);
            return response;
        }
    }

    if !matches!(method, Method::GET | Method::HEAD | Method::OPTIONS)
        && !mutating_origin_allowed(origin.as_deref(), host.as_deref())
    {
        return text(StatusCode::FORBIDDEN, "Origin not allowed");
    }

    let mut response = next.run(request).await;
    if let Some(raw) = origin.as_deref() {
        if origin_allowed {
            allow_origin(&mut response, raw);
        }
    }
    response
        .headers_mut()
        .insert(header::X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff"));
    response
}

/// The answer to a browser's preflight. It grants nothing on its own: the
/// request that follows is judged by [`guard`] like any other.
fn preflight(requested_headers: Option<&str>) -> Response {
    let mut response = Response::new(axum::body::Body::empty());
    *response.status_mut() = StatusCode::NO_CONTENT;
    let headers = response.headers_mut();
    headers.insert(
        header::ACCESS_CONTROL_ALLOW_METHODS,
        HeaderValue::from_static("GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS"),
    );
    let allowed = requested_headers
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .unwrap_or("content-type, authorization");
    if let Ok(value) = HeaderValue::from_str(allowed) {
        headers.insert(header::ACCESS_CONTROL_ALLOW_HEADERS, value);
    }
    headers.insert(header::ACCESS_CONTROL_MAX_AGE, HeaderValue::from_static("600"));
    response
}

/// Name the origin a response is for, so the browser accepts it. Only an origin
/// this host already allows gets here.
fn allow_origin(response: &mut Response, origin: &str) {
    let headers = response.headers_mut();
    if let Ok(value) = HeaderValue::from_str(origin) {
        headers.insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, value);
    }
    headers.append(header::VARY, HeaderValue::from_static("Origin"));
}

fn header_string(request: &Request, name: header::HeaderName) -> Option<String> {
    request
        .headers()
        .get(name)
        .and_then(|value| value.to_str().ok())
        .map(str::to_string)
}

// ─── Host surface ────────────────────────────────────────────────────────

/// Whether a Zem server is running, installed but stopped, or absent.
async fn detect_route(State(state): State<Arc<ServeState>>) -> Response {
    let options = state.detect.clone();
    match blocking(move || Ok(detect::detect(&options))).await {
        Ok(detected) => json(StatusCode::OK, &detected),
        Err(_) => text(StatusCode::INTERNAL_SERVER_ERROR, "Detection failed"),
    }
}

async fn read_config(State(state): State<Arc<ServeState>>) -> Response {
    let path = state.config_path.clone();
    match blocking(move || config::read(&path)).await {
        Ok(Some(contents)) => raw_json(StatusCode::OK, contents.into_bytes()),
        Ok(None) => text(StatusCode::NOT_FOUND, "No config has been written yet"),
        Err(error) => {
            eprintln!("zem-web: could not read the config: {error}");
            text(StatusCode::INTERNAL_SERVER_ERROR, "Could not read the config")
        }
    }
}

/// Replace the settings file. The body must be a JSON object, so a malformed
/// request can never leave the shared file unreadable by the other clients.
async fn write_config(State(state): State<Arc<ServeState>>, body: Bytes) -> Response {
    let Some(data) = json_object(&body) else {
        return text(StatusCode::BAD_REQUEST, "Expected a JSON object");
    };
    let path = state.config_path.clone();
    match blocking(move || config::write(&path, &data)).await {
        Ok(()) => written(),
        Err(error) => {
            eprintln!("zem-web: could not write the config: {error}");
            text(StatusCode::INTERNAL_SERVER_ERROR, "Could not write the config")
        }
    }
}

// ─── Connections ─────────────────────────────────────────────────────────

/// Connect this host to the Zem server running on this machine, when it has
/// never chosen one.
///
/// A machine with a local server has nothing to decide: the server is already
/// the owner's, it needs no credential, and every browser that opens the app
/// should land on it rather than on a "connect to a server" screen. So this is
/// done once, silently, and only while this machine has no address book at all
/// — a book that exists is the user's, and the CLI's `focused` decides what it
/// points at. Removing the local server afterwards leaves the book behind, so
/// that choice stands.
///
/// `Ok(None)` means there was nothing to adopt, or a book already exists.
pub fn adopt_local_server(state: &ServeState) -> Result<Option<String>, String> {
    if !connections::is_virgin(&state.connections_path) {
        return Ok(None);
    }

    let detected = detect::detect(&state.detect);
    if !detected.running() {
        return Ok(None);
    }
    let (Some(host), Some(port)) = (detected.host, detected.port) else {
        return Ok(None);
    };
    let address = format!("http://{host}:{port}");

    // An entry the CLI already has for this server keeps its name: renaming it
    // would be a change the user never asked for.
    let known = connections::list(&state.connections_path)?
        .into_iter()
        .any(|server| server.address == address);
    if !known {
        connections::upsert(
            &state.connections_path,
            &connections::Connection {
                name: "local".to_string(),
                address: address.clone(),
            },
        )?;
    }
    connections::write_focused(&state.connections_path, Some(connections::DEFAULT_FOCUSED))?;
    Ok(Some(address))
}

/// The server list, which one this host is connected to, and whether it holds
/// a credential for each.
async fn list_connections(State(state): State<Arc<ServeState>>) -> Response {
    // A server that was started after this host came up is picked up here: the
    // client asks for the list as it boots, and again while it is open.
    let adopting = state.clone();
    if let Err(error) = blocking(move || adopt_local_server(&adopting).map(|_| ())).await {
        eprintln!("zem-web: could not connect to the local server: {error}");
    }

    let path = state.connections_path.clone();
    let listed = blocking(move || {
        let servers = connections::list(&path)?;
        let active = connections::active_address(&path)?;
        Ok((servers, active))
    })
    .await;

    let (servers, active) = match listed {
        Ok(listed) => listed,
        Err(error) => {
            eprintln!("zem-web: could not read the connections: {error}");
            return text(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Could not read the connections",
            );
        }
    };

    let mut entries = Vec::with_capacity(servers.len());
    for server in servers {
        let paired = match paired_with(&state, &server.address).await {
            Ok(paired) => paired,
            Err(error) => {
                eprintln!("zem-web: could not read the token for {}: {error}", server.address);
                return text(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "Could not read this host's credentials",
                );
            }
        };
        entries.push(serde_json::json!({
            "name": server.name,
            "address": server.address,
            "paired": paired,
            "active": active.as_deref() == Some(server.address.as_str()),
        }));
    }

    json(
        StatusCode::OK,
        &serde_json::json!({ "servers": entries, "active": active }),
    )
}

/// Add a server, pairing with it when a code is given.
///
/// The code is redeemed here rather than in the browser: the token it returns is
/// this host's credential, and it never leaves the machine.
async fn add_connection(State(state): State<Arc<ServeState>>, body: Bytes) -> Response {
    let Ok(payload) = serde_json::from_slice::<serde_json::Value>(&body) else {
        return text(StatusCode::BAD_REQUEST, "Expected a JSON body");
    };
    let Some(raw_address) = payload.get("address").and_then(|value| value.as_str()) else {
        return text(StatusCode::BAD_REQUEST, "Missing `address`");
    };
    let address = match parse_address(raw_address) {
        Ok(address) => address,
        Err(error) => return text_owned(StatusCode::BAD_REQUEST, error),
    };
    let name = payload
        .get("name")
        .and_then(|value| value.as_str())
        .map(str::trim)
        .filter(|name| !name.is_empty())
        .unwrap_or(address.as_str())
        .to_string();
    let code = payload
        .get("code")
        .and_then(|value| value.as_str())
        .map(str::trim)
        .filter(|code| !code.is_empty())
        .map(str::to_string);
    let label = payload
        .get("label")
        .and_then(|value| value.as_str())
        .map(str::trim)
        .filter(|label| !label.is_empty())
        .map(str::to_string);

    let mut paired = match paired_with(&state, &address).await {
        Ok(paired) => paired,
        Err(error) => {
            eprintln!("zem-web: could not read the token for {address}: {error}");
            return text(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Could not read this host's credentials",
            );
        }
    };

    let mut entry = serde_json::json!({ "name": name, "address": address });
    if let Some(code) = code {
        let client = state.client_for(&address);
        let redeemed = match pair(&client, &address, &code, label.as_deref()).await {
            Ok(redeemed) => redeemed,
            Err((status, message)) => return text_owned(status, message),
        };

        let tokens = state.tokens.clone();
        let token_address = address.clone();
        let token = redeemed.token.clone();
        if let Err(error) = blocking(move || tokens.put(&token_address, &token)).await {
            eprintln!("zem-web: could not store the token for {address}: {error}");
            return text(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Could not store the token in the keychain",
            );
        }
        paired = true;
        state
            .token_cache
            .lock()
            .expect("token cache")
            .insert(address.clone(), Some(redeemed.token));

        if let Some(username) = redeemed.username {
            entry["username"] = serde_json::json!(username);
        }
        if let Some(role) = redeemed.role {
            entry["role"] = serde_json::json!(role);
        }
        if let Some(version) = redeemed.server_version {
            entry["server_version"] = serde_json::json!(version);
        }
    } else if !paired {
        return text(
            StatusCode::BAD_REQUEST,
            "A pairing code is required for a server that is not on this machine",
        );
    }
    entry["paired"] = serde_json::json!(paired);

    let path = state.connections_path.clone();
    let connection = connections::Connection {
        name,
        address: address.clone(),
    };
    let stored = blocking(move || {
        connections::upsert(&path, &connection)?;
        // Adding a server is asking to use it: the entry the client just added
        // is the one both this host and the CLI now point at.
        connections::write_focused(&path, Some(&connection.name))?;
        connections::active_address(&path)
    })
    .await;

    let active = match stored {
        Ok(active) => active,
        Err(error) => {
            eprintln!("zem-web: could not write the connections: {error}");
            return text(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Could not write the connections",
            );
        }
    };
    entry["active"] = serde_json::json!(active.as_deref() == Some(address.as_str()));

    json(StatusCode::OK, &entry)
}

/// Point this host at a server it already knows.
async fn set_active_connection(State(state): State<Arc<ServeState>>, body: Bytes) -> Response {
    let Ok(payload) = serde_json::from_slice::<serde_json::Value>(&body) else {
        return text(StatusCode::BAD_REQUEST, "Expected a JSON body");
    };
    let Some(raw_address) = payload.get("address").and_then(|value| value.as_str()) else {
        return text(StatusCode::BAD_REQUEST, "Missing `address`");
    };
    let address = match parse_address(raw_address) {
        Ok(address) => address,
        Err(error) => return text_owned(StatusCode::BAD_REQUEST, error),
    };

    match paired_with(&state, &address).await {
        Ok(true) => {}
        Ok(false) => {
            return text(
                StatusCode::CONFLICT,
                "Pair with this server before connecting to it",
            );
        }
        Err(error) => {
            eprintln!("zem-web: could not read the token for {address}: {error}");
            return text(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Could not read this host's credentials",
            );
        }
    }

    let path = state.connections_path.clone();
    let known = address.clone();
    let result = blocking(move || {
        let Some(name) = connections::name_for_address(&path, &known)? else {
            return Err("This host does not know that server".to_string());
        };
        // One pointer, shared with the CLI: focusing it here focuses it there.
        connections::write_focused(&path, Some(&name))
    })
    .await;

    match result {
        Ok(()) => json(StatusCode::OK, &serde_json::json!({ "active": address })),
        Err(error) => text_owned(StatusCode::BAD_REQUEST, error),
    }
}

/// Forget a server, and the credential this host holds for it.
async fn remove_connection(State(state): State<Arc<ServeState>>, body: Bytes) -> Response {
    let Ok(payload) = serde_json::from_slice::<serde_json::Value>(&body) else {
        return text(StatusCode::BAD_REQUEST, "Expected a JSON body");
    };
    let Some(raw_address) = payload.get("address").and_then(|value| value.as_str()) else {
        return text(StatusCode::BAD_REQUEST, "Missing `address`");
    };
    let address = match parse_address(raw_address) {
        Ok(address) => address,
        Err(error) => return text_owned(StatusCode::BAD_REQUEST, error),
    };

    let path = state.connections_path.clone();
    let target = address.clone();
    let removed = blocking(move || {
        let focused = connections::read_focused(&path)?;
        let name = connections::name_for_address(&path, &target)?;
        let removed = connections::remove(&path, &target)?;
        // The CLI would otherwise point at a name that is no longer there.
        if removed && name.is_some() && name == focused {
            connections::write_focused(&path, None)?;
        }
        Ok(removed)
    })
    .await;

    let removed = match removed {
        Ok(removed) => removed,
        Err(error) => {
            eprintln!("zem-web: could not write the connections: {error}");
            return text(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Could not write the connections",
            );
        }
    };

    let tokens = state.tokens.clone();
    let target = address.clone();
    if let Err(error) = blocking(move || tokens.delete(&target)).await {
        // The entry is gone from the list; a token left behind is a credential
        // this host should not keep, so say so rather than report a clean removal.
        eprintln!("zem-web: could not delete the token for {address}: {error}");
        return text(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Could not delete the token from the keychain",
        );
    }
    state
        .token_cache
        .lock()
        .expect("token cache")
        .remove(&address);

    json(StatusCode::OK, &serde_json::json!({ "removed": removed }))
}

/// Whether this host can reach `address`: a server on this machine needs no
/// credential — it recognises the connection by its socket — and anything else
/// needs the token this host was paired with.
async fn paired_with(state: &ServeState, address: &str) -> Result<bool, String> {
    if address_is_loopback(address) {
        return Ok(true);
    }
    Ok(token_for(state, address).await?.is_some())
}

/// What a redeemed pairing code gives this host.
struct Paired {
    token: String,
    username: Option<String>,
    role: Option<String>,
    server_version: Option<String>,
}

/// Redeem a pairing code against a server and return the token it issues.
///
/// This host is the client here, not a page: no `Origin` is sent, so the server
/// classifies the call by its socket and its own host rules — exactly as it does
/// for the desktop shell.
async fn pair(
    client: &reqwest::Client,
    address: &str,
    code: &str,
    label: Option<&str>,
) -> Result<Paired, (StatusCode, String)> {
    let mut body = serde_json::json!({ "code": code });
    if let Some(label) = label {
        body["label"] = serde_json::json!(label);
    }

    let response = client
        .post(format!("{address}/api/auth/pair"))
        .json(&body)
        .send()
        .await
        .map_err(|error| {
            (
                StatusCode::BAD_GATEWAY,
                format!("Cannot reach {address}: {error}"),
            )
        })?;

    let status = response.status();
    if !status.is_success() {
        // The server's message is specific — expired, already used, needs
        // Tailscale — so it is passed through rather than replaced.
        let message = response.text().await.unwrap_or_default();
        let message = if message.trim().is_empty() {
            format!("Pairing failed ({status})")
        } else {
            message.trim().to_string()
        };
        return Err((StatusCode::BAD_REQUEST, message));
    }

    let payload: serde_json::Value = response.json().await.map_err(|_| {
        (
            StatusCode::BAD_GATEWAY,
            "The server sent an unreadable pairing response".to_string(),
        )
    })?;
    let data = payload.get("data");
    let field = |name: &str| {
        data.and_then(|data| data.get(name))
            .and_then(|value| value.as_str())
            .map(str::to_string)
    };
    let token = field("token").ok_or_else(|| {
        (
            StatusCode::BAD_GATEWAY,
            "The server did not return a token".to_string(),
        )
    })?;

    Ok(Paired {
        token,
        username: field("username"),
        role: field("role"),
        server_version: field("server_version"),
    })
}

/// A server address this host can forward to: an absolute http(s) URL naming a
/// host and an optional port, with nothing else in it.
fn parse_address(raw: &str) -> Result<String, String> {
    let raw = raw.trim();
    let rest = match raw.strip_prefix("http://") {
        Some(rest) => rest,
        None => raw
            .strip_prefix("https://")
            .ok_or_else(|| "The address must start with http:// or https://".to_string())?,
    };
    if rest.contains(['/', '?', '#', '@', '\\', ' ']) {
        return Err("The address must be a host and a port, with no path".to_string());
    }

    let (host, port) = if let Some(bracketed) = rest.strip_prefix('[') {
        let (host, tail) = bracketed
            .split_once(']')
            .ok_or_else(|| "An IPv6 address must be bracketed".to_string())?;
        match tail.strip_prefix(':') {
            Some(port) => (host, Some(port)),
            None if tail.is_empty() => (host, None),
            None => return Err("The address must be a host and a port, with no path".to_string()),
        }
    } else {
        match rest.rsplit_once(':') {
            Some((host, port)) => (host, Some(port)),
            None => (rest, None),
        }
    };

    if host.is_empty() {
        return Err("The address needs a host".to_string());
    }
    if host.contains(':') && !rest.starts_with('[') {
        return Err("An IPv6 address must be bracketed".to_string());
    }
    if let Some(port) = port {
        if !matches!(port.parse::<u16>(), Ok(1..)) {
            return Err("The port must be a number between 1 and 65535".to_string());
        }
    }

    Ok(raw.to_string())
}

/// Whether an address names this machine.
fn address_is_loopback(address: &str) -> bool {
    let rest = address
        .strip_prefix("http://")
        .or_else(|| address.strip_prefix("https://"))
        .unwrap_or(address);
    is_loopback_host(authority_host(rest))
}

/// Install (or update) an extension from a GitHub release. This runs
/// third-party code in the app, which is why it is loopback-only.
async fn extension_install(State(state): State<Arc<ServeState>>, body: Bytes) -> Response {
    let Ok(payload) = serde_json::from_slice::<serde_json::Value>(&body) else {
        return text(StatusCode::BAD_REQUEST, "Expected a JSON body");
    };
    let Some(source) = payload.get("source").and_then(|value| value.as_str()) else {
        return text(StatusCode::BAD_REQUEST, "Missing `source` (owner/repo)");
    };
    if !is_repository(source) {
        return text(StatusCode::BAD_REQUEST, "`source` must be `owner/repo`");
    }
    let tag = payload
        .get("tag")
        .and_then(|value| value.as_str())
        .map(str::to_string);
    let dir = state.extensions_dir.clone();
    let source = source.to_string();

    match blocking(move || ext_install::install(&dir, &source, tag.as_deref())).await {
        Ok(installed) => json(StatusCode::OK, &installed),
        Err(error) => text_owned(StatusCode::BAD_REQUEST, error),
    }
}

async fn extension_uninstall(State(state): State<Arc<ServeState>>, body: Bytes) -> Response {
    let Ok(payload) = serde_json::from_slice::<serde_json::Value>(&body) else {
        return text(StatusCode::BAD_REQUEST, "Expected a JSON body");
    };
    let Some(id) = payload.get("id").and_then(|value| value.as_str()) else {
        return text(StatusCode::BAD_REQUEST, "Missing `id`");
    };
    let dir = state.extensions_dir.clone();
    let id = id.to_string();

    match blocking(move || ext_install::uninstall(&dir, &id)).await {
        Ok(()) => json(StatusCode::OK, &serde_json::json!({ "removed": true })),
        Err(error) => text_owned(StatusCode::BAD_REQUEST, error),
    }
}

/// Serve one pane bundle file. Open to every peer: the browser executes these
/// to run the app at all.
async fn extension_bundle(
    State(state): State<Arc<ServeState>>,
    UrlPath(path): UrlPath<String>,
    headers: HeaderMap,
) -> Response {
    match spa::asset(Some(&state.extensions_dir), &path) {
        Some(asset) => spa::into_response(asset, &headers),
        // A refused `..` and a missing file answer the same way, so a probe
        // cannot map the directory.
        None => text(StatusCode::NOT_FOUND, "Not found"),
    }
}

async fn server_start(State(state): State<Arc<ServeState>>) -> Response {
    let options = state.detect.clone();
    server_result(blocking(move || lifecycle::start(&options)).await)
}

async fn server_stop(State(state): State<Arc<ServeState>>) -> Response {
    let options = state.detect.clone();
    server_result(blocking(move || lifecycle::stop(&options)).await)
}

async fn server_restart(State(state): State<Arc<ServeState>>) -> Response {
    let options = state.detect.clone();
    server_result(blocking(move || lifecycle::restart(&options)).await)
}

fn server_result(result: Result<detect::LocalServer, String>) -> Response {
    match result {
        Ok(detected) => json(StatusCode::OK, &detected),
        Err(message) => text_owned(StatusCode::CONFLICT, message),
    }
}

// ─── Pane origins ────────────────────────────────────────────────────────

#[derive(serde::Deserialize)]
struct PaneOriginRequest {
    #[serde(alias = "paneId")]
    pane_id: i32,
    /// The app's colours, for a page the pane's addon renders itself. A caller
    /// that sends none leaves such a page to the platform's own scheme.
    #[serde(default)]
    theme: origin::Theme,
}

/// Open a pane's local origin and answer with the origin its iframe loads from.
///
/// The pane holds no credential and names no server: this host mints the pane's
/// one-time stream token and connects with the one it was paired with, exactly
/// as it forwards every other call.
async fn pane_origin_open(State(state): State<Arc<ServeState>>, body: Bytes) -> Response {
    let Ok(request) = serde_json::from_slice::<PaneOriginRequest>(&body) else {
        return text(StatusCode::BAD_REQUEST, "Expected a pane id");
    };
    match origin::open(&state, request.pane_id, request.theme).await {
        Ok(info) => json(StatusCode::OK, &info),
        Err(message) => text_owned(StatusCode::BAD_GATEWAY, message),
    }
}

/// Close a pane's local origin. Closing one that was never opened is not an
/// error: a pane unmounts whether or not its origin came up.
async fn pane_origin_close(State(state): State<Arc<ServeState>>, body: Bytes) -> Response {
    let Ok(request) = serde_json::from_slice::<PaneOriginRequest>(&body) else {
        return text(StatusCode::BAD_REQUEST, "Expected a pane id");
    };
    origin::close(&state, request.pane_id).await;
    text(StatusCode::OK, "closed")
}

// ─── System fonts ────────────────────────────────────────────────────────

/// Installed font family names for the Local Font picker.
async fn host_fonts_list(State(state): State<Arc<ServeState>>) -> Response {
    let fonts = state.fonts.clone();
    match blocking(move || Ok(fonts.families())).await {
        Ok(families) => json(StatusCode::OK, &serde_json::json!({ "families": families })),
        Err(message) => text_owned(StatusCode::INTERNAL_SERVER_ERROR, message),
    }
}

/// The best installed face for a matcher list, as font bytes.
///
/// `?matcher=…` may repeat; the list is the terminal font source's `matchers`
/// array, in the same order.
async fn host_fonts_resolve(State(state): State<Arc<ServeState>>, request: Request) -> Response {
    let matchers = font_matchers(request.uri().query());
    if matchers.is_empty() {
        return text(StatusCode::BAD_REQUEST, "Expected at least one matcher");
    }
    let fonts = state.fonts.clone();
    match blocking(move || Ok(fonts.resolve(&matchers))).await {
        Ok(Some(font)) => match HeaderValue::from_str(font.content_type) {
            Ok(content_type) => {
                let mut response = Response::new(axum::body::Body::from(font.bytes));
                large_font_headers(response.headers_mut(), content_type);
                response
            }
            Err(_) => text(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Invalid font content type",
            ),
        },
        Ok(None) => text(StatusCode::NOT_FOUND, "No installed font matches"),
        Err(message) => text_owned(StatusCode::INTERNAL_SERVER_ERROR, message),
    }
}

fn large_font_headers(headers: &mut HeaderMap, content_type: HeaderValue) {
    headers.insert(header::CONTENT_TYPE, content_type);
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
}

fn font_matchers(query: Option<&str>) -> Vec<String> {
    let mut matchers = Vec::new();
    let Some(query) = query else {
        return matchers;
    };
    for pair in query.split('&') {
        if pair.is_empty() {
            continue;
        }
        let (key, value) = pair.split_once('=').unwrap_or((pair, ""));
        if percent_decode(key) != "matcher" {
            continue;
        }
        let value = percent_decode(value);
        let value = value.trim().to_string();
        if !value.is_empty() {
            matchers.push(value);
        }
    }
    matchers
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        match bytes[index] {
            b'+' => {
                out.push(b' ');
                index += 1;
            }
            b'%' if index + 2 < bytes.len() => {
                let high = hex_digit(bytes[index + 1]);
                let low = hex_digit(bytes[index + 2]);
                if let (Some(high), Some(low)) = (high, low) {
                    out.push((high << 4) | low);
                    index += 3;
                } else {
                    out.push(b'%');
                    index += 1;
                }
            }
            byte => {
                out.push(byte);
                index += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn hex_digit(byte: u8) -> Option<u8> {
    match byte {
        b'0'..=b'9' => Some(byte - b'0'),
        b'a'..=b'f' => Some(byte - b'a' + 10),
        b'A'..=b'F' => Some(byte - b'A' + 10),
        _ => None,
    }
}

// ─── The SPA ─────────────────────────────────────────────────────────────

/// Everything that is not a host route: the built app.
///
/// A path that names a file and is missing is a 404; anything else is a
/// client-side route, so the entry document answers.
async fn spa_route(State(state): State<Arc<ServeState>>, request: Request) -> Response {
    let path = request.uri().path().to_string();
    let method = request.method().clone();
    let headers = request.headers().clone();

    if path.starts_with("/host/") {
        return text(StatusCode::NOT_FOUND, "Not found");
    }
    if method != Method::GET && method != Method::HEAD {
        let mut response = text(StatusCode::METHOD_NOT_ALLOWED, "Unsupported method");
        response
            .headers_mut()
            .insert(header::ALLOW, HeaderValue::from_static("GET, HEAD"));
        return response;
    }

    let root = state.web_root.as_deref();
    if let Some(asset) = spa::asset(root, &path) {
        return spa::into_response(asset, &headers);
    }
    if path.rsplit('/').next().is_some_and(|last| last.contains('.')) {
        return text(StatusCode::NOT_FOUND, "Not found");
    }
    match spa::index(root) {
        Some(asset) => spa::into_response(asset, &headers),
        None => text(StatusCode::NOT_FOUND, "Not found"),
    }
}

// ─── Dev proxy ───────────────────────────────────────────────────────────

/// A forwarded request body is a module, a ping or a JSON call — never an
/// upload — so one cap covers both upstreams.
const MAX_FORWARD_BODY: usize = 8 * 1024 * 1024;

/// Headers that describe this hop rather than the message, so a proxy must not
/// pass them on in either direction.
fn is_hop_by_hop(name: &header::HeaderName) -> bool {
    matches!(
        name.as_str(),
        "connection"
            | "keep-alive"
            | "proxy-authenticate"
            | "proxy-authorization"
            | "te"
            | "trailer"
            | "transfer-encoding"
            | "upgrade"
    )
}

/// Forward everything this host does not own to the dev server.
///
/// The host surface stays closed, and so do the pane bundles: they are served
/// from disk by their own route (see [`router`]). Nothing is cached, rewritten
/// or inspected on the way through — the point is that the browser sees one
/// origin.
async fn dev_proxy_route(State(state): State<Arc<ServeState>>, request: Request) -> Response {
    let Some(proxy) = state.dev_proxy.as_ref() else {
        return text(StatusCode::NOT_FOUND, "Not found");
    };

    let path = request.uri().path().to_string();
    if path.starts_with("/host/") && !path.starts_with("/host/extensions/") {
        return text(StatusCode::NOT_FOUND, "Not found");
    }

    forward(proxy, request, Caller::Page, None).await
}

/// The connected server's API and sockets, on this origin.
///
/// The browser names no server and sends no credential: this host forwards to
/// the one it is connected to, with the token it was paired with.
async fn api_proxy_route(State(state): State<Arc<ServeState>>, request: Request) -> Response {
    let proxy = match resolve_api(&state).await {
        Ok(Some(proxy)) => proxy,
        Ok(None) => {
            return text(
                StatusCode::SERVICE_UNAVAILABLE,
                "This host is not connected to a server",
            );
        }
        Err(error) => {
            eprintln!("zem-web: could not read this host's connections: {error}");
            return text(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Could not read this host's connections",
            );
        }
    };

    let credential = match credential_for(&state, &proxy).await {
        Ok(credential) => credential,
        Err(error) => {
            eprintln!("zem-web: could not read the token for {}: {error}", proxy.base);
            return text(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Could not read this host's credentials",
            );
        }
    };

    forward(&proxy, request, Caller::Host, credential.as_deref()).await
}

/// The upstream for the server's API: the flag when one was given, otherwise
/// the server this host is connected to.
pub(crate) async fn resolve_api(state: &ServeState) -> Result<Option<Proxy>, String> {
    if let Some(proxy) = state.api_proxy.clone() {
        return Ok(Some(proxy));
    }
    let path = state.connections_path.clone();
    let Some(address) = blocking(move || connections::active_address(&path)).await? else {
        return Ok(None);
    };
    let client = state.client_for(&address);
    Ok(Some(Proxy {
        base: address,
        client,
    }))
}

/// The credential to send to an upstream.
///
/// A server on this machine is asked for none: it places the caller by its
/// socket and ignores the header entirely, so a keychain it does not need must
/// not be able to break it — on a machine with no usable keychain, that would
/// be the difference between a working local server and none at all. Anything
/// else needs the token this host was paired with.
pub(crate) async fn credential_for(state: &ServeState, proxy: &Proxy) -> Result<Option<String>, String> {
    match proxy.authority() {
        Some(authority) if !authority.is_loopback() => {}
        _ => return Ok(None),
    }
    token_for(state, &proxy.base).await
}

/// The token this host holds for `address`, reading the store once and
/// remembering the answer — including that there is none.
///
/// A server on this machine ignores the header entirely (it places the caller
/// by its socket), so sending it costs nothing and keeps one rule for every
/// upstream.
async fn token_for(state: &ServeState, address: &str) -> Result<Option<String>, String> {
    if let Some(cached) = state
        .token_cache
        .lock()
        .expect("token cache")
        .get(address)
        .cloned()
    {
        return Ok(cached);
    }

    let tokens = state.tokens.clone();
    let key = address.to_string();
    let token = blocking(move || tokens.get(&key)).await?;
    state
        .token_cache
        .lock()
        .expect("token cache")
        .insert(address.to_string(), token.clone());
    Ok(token)
}

/// Who the upstream should think is calling.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Caller {
    /// The page itself: its headers go through as they are.
    Page,
    /// This host: the page's `Origin` and `Authorization` are dropped and this
    /// host's own credential is added, so the server vets a client it paired
    /// with rather than a page it has never seen.
    Host,
}

/// Hand a request to an upstream, tunnelling it when it asks to upgrade.
async fn forward(
    proxy: &Proxy,
    request: Request,
    caller: Caller,
    credential: Option<&str>,
) -> Response {
    if request.headers().contains_key(header::UPGRADE) {
        return tunnel(proxy, request, caller, credential).await;
    }
    http_forward(proxy, request, caller, credential).await
}

/// Whether a header is this host's business rather than the page's.
fn is_client_identity(name: &header::HeaderName) -> bool {
    name == header::ORIGIN || name == header::AUTHORIZATION
}

/// Forward a request as an ordinary HTTP exchange.
async fn http_forward(
    proxy: &Proxy,
    request: Request,
    caller: Caller,
    credential: Option<&str>,
) -> Response {
    let (parts, body) = request.into_parts();
    let target = format!(
        "{}{}",
        proxy.base.trim_end_matches('/'),
        parts
            .uri
            .path_and_query()
            .map(|path_and_query| path_and_query.as_str())
            .unwrap_or("/")
    );

    let Ok(body) = axum::body::to_bytes(body, MAX_FORWARD_BODY).await else {
        return text(StatusCode::PAYLOAD_TOO_LARGE, "Request body too large");
    };

    let mut upstream = proxy.client.request(parts.method, target.as_str());
    for (name, value) in &parts.headers {
        // `host` belongs to the upstream, and `content-length` is recomputed.
        if is_hop_by_hop(name) || name == header::HOST || name == header::CONTENT_LENGTH {
            continue;
        }
        if caller == Caller::Host && is_client_identity(name) {
            continue;
        }
        upstream = upstream.header(name.clone(), value.clone());
    }
    if let Some(credential) = credential {
        upstream = upstream.header(header::AUTHORIZATION, format!("Bearer {credential}"));
    }

    let response = match upstream.body(body).send().await {
        Ok(response) => response,
        Err(error) => {
            eprintln!("zem-web: could not reach {target}: {error}");
            return text(StatusCode::BAD_GATEWAY, "The upstream is not reachable");
        }
    };

    let status = response.status();
    let headers = response.headers().clone();
    let body = match response.bytes().await {
        Ok(body) => body,
        Err(error) => {
            eprintln!("zem-web: dev proxy lost the response from {target}: {error}");
            return text(StatusCode::BAD_GATEWAY, "The dev server closed the response");
        }
    };

    let mut forwarded = Response::new(axum::body::Body::from(body));
    *forwarded.status_mut() = status;
    for (name, value) in &headers {
        // The body arrives decoded, and its length is recomputed here.
        if is_hop_by_hop(name)
            || name == header::CONTENT_LENGTH
            || name == header::CONTENT_ENCODING
        {
            continue;
        }
        forwarded.headers_mut().insert(name.clone(), value.clone());
    }
    forwarded
}

/// The most of an upstream's response head we will read before giving up.
const MAX_UPSTREAM_HEAD: usize = 64 * 1024;

/// Forward an upgrade as bytes.
///
/// An HTTP client cannot carry one, and relaying messages instead would drop
/// the subprotocol and extensions the two ends negotiated. So the handshake is
/// replayed verbatim, the upstream's answer is handed back as-is, and the two
/// sockets are then copied into each other.
async fn tunnel(
    proxy: &Proxy,
    mut request: Request,
    caller: Caller,
    credential: Option<&str>,
) -> Response {
    // The upgrade future has to be taken before the request is consumed.
    let upgrade = hyper::upgrade::on(&mut request);

    let Some(authority) = proxy.authority() else {
        return text(
            StatusCode::BAD_GATEWAY,
            "The upstream address is not an absolute http(s) URL",
        );
    };

    let (parts, body) = request.into_parts();
    let Ok(body) = axum::body::to_bytes(body, MAX_FORWARD_BODY).await else {
        return text(StatusCode::PAYLOAD_TOO_LARGE, "Request body too large");
    };

    let mut upstream = match authority.connect().await {
        Ok(upstream) => upstream,
        Err(error) => {
            eprintln!("zem-web: could not open a tunnel to {authority}: {error}");
            return text(StatusCode::BAD_GATEWAY, "The upstream is not reachable");
        }
    };

    // Replay the handshake with this hop's own host. Every other header stays:
    // `Connection`, `Upgrade` and the websocket keys are the request itself.
    let path_and_query = parts
        .uri
        .path_and_query()
        .map(|path_and_query| path_and_query.as_str())
        .unwrap_or("/");
    let mut head = format!("{} {path_and_query} HTTP/1.1\r\n", parts.method).into_bytes();
    for (name, value) in &parts.headers {
        if name == header::HOST {
            continue;
        }
        if caller == Caller::Host && is_client_identity(name) {
            continue;
        }
        head.extend_from_slice(name.as_str().as_bytes());
        head.extend_from_slice(b": ");
        head.extend_from_slice(value.as_bytes());
        head.extend_from_slice(b"\r\n");
    }
    head.extend_from_slice(format!("Host: {}\r\n", authority.host_header()).as_bytes());
    if let Some(credential) = credential {
        head.extend_from_slice(format!("Authorization: Bearer {credential}\r\n").as_bytes());
    }
    head.extend_from_slice(b"\r\n");
    head.extend_from_slice(&body);

    if let Err(error) = upstream.write_all(&head).await {
        eprintln!("zem-web: could not send the handshake to {authority}: {error}");
        return text(StatusCode::BAD_GATEWAY, "The upstream closed the connection");
    }

    // Read exactly the response head: whatever follows it already belongs to
    // the tunnelled stream and must not be dropped.
    let mut received = Vec::new();
    let mut chunk = [0u8; 1024];
    let head_end = loop {
        if let Some(position) = find_head_end(&received) {
            break position;
        }
        if received.len() > MAX_UPSTREAM_HEAD {
            return text(
                StatusCode::BAD_GATEWAY,
                "The upstream sent an oversized response head",
            );
        }
        match upstream.read(&mut chunk).await {
            Ok(0) => {
                eprintln!("zem-web: {authority} closed before answering the handshake");
                return text(StatusCode::BAD_GATEWAY, "The upstream closed the connection");
            }
            Ok(count) => received.extend_from_slice(&chunk[..count]),
            Err(error) => {
                eprintln!("zem-web: could not read the handshake from {authority}: {error}");
                return text(StatusCode::BAD_GATEWAY, "The upstream closed the connection");
            }
        }
    };

    let (head_bytes, already_tunnelled) = received.split_at(head_end);
    let head_text = String::from_utf8_lossy(head_bytes);
    let mut lines = head_text.split("\r\n");
    let status = lines
        .next()
        .and_then(|status_line| status_line.split_whitespace().nth(1))
        .and_then(|code| code.parse::<u16>().ok());
    if status != Some(101) {
        eprintln!("zem-web: {authority} refused the upgrade ({status:?})");
        return text(StatusCode::BAD_GATEWAY, "The upstream refused the upgrade");
    }

    let mut response = Response::new(axum::body::Body::empty());
    *response.status_mut() = StatusCode::SWITCHING_PROTOCOLS;
    for line in lines {
        if line.is_empty() {
            break;
        }
        let Some((name, value)) = line.split_once(':') else {
            continue;
        };
        // Every header is passed on, hop-by-hop ones included: they are the
        // handshake the client needs to complete its own upgrade.
        if let (Ok(name), Ok(value)) = (
            header::HeaderName::from_bytes(name.trim().as_bytes()),
            HeaderValue::from_str(value.trim()),
        ) {
            response.headers_mut().insert(name, value);
        }
    }

    let already_tunnelled = already_tunnelled.to_vec();
    tokio::spawn(async move {
        let Ok(upgraded) = upgrade.await else {
            return;
        };
        let mut client = TokioIo::new(upgraded);
        if !already_tunnelled.is_empty() && client.write_all(&already_tunnelled).await.is_err() {
            return;
        }
        let _ = tokio::io::copy_bidirectional(&mut client, &mut upstream).await;
    });

    response
}

/// The offset just past the `\r\n\r\n` that ends an HTTP head.
fn find_head_end(bytes: &[u8]) -> Option<usize> {
    bytes
        .windows(4)
        .position(|window| window == b"\r\n\r\n")
        .map(|position| position + 4)
}

// ─── Helpers ─────────────────────────────────────────────────────────────

/// Run blocking work off the runtime, flattening both failure shapes.
async fn blocking<T, F>(work: F) -> Result<T, String>
where
    F: FnOnce() -> Result<T, String> + Send + 'static,
    T: Send + 'static,
{
    match tokio::task::spawn_blocking(work).await {
        Ok(inner) => inner,
        Err(error) => Err(error.to_string()),
    }
}

/// A JSON object body, re-serialised pretty. `None` for anything else.
fn json_object(body: &[u8]) -> Option<String> {
    let value: serde_json::Value = serde_json::from_slice(body).ok()?;
    if !value.is_object() {
        return None;
    }
    serde_json::to_string_pretty(&value).ok()
}

/// Only a GitHub `owner/repo`: it is interpolated into an API URL, so anything
/// else — a query string, a path, whitespace, a `..` segment — is refused.
fn is_repository(source: &str) -> bool {
    let parts: Vec<&str> = source.split('/').collect();
    parts.len() == 2
        && parts.iter().all(|part| {
            !part.is_empty()
                && *part != "."
                && *part != ".."
                && part
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
        })
}

fn written() -> Response {
    json(StatusCode::OK, &serde_json::json!({ "written": true }))
}

fn json<T: serde::Serialize>(status: StatusCode, value: &T) -> Response {
    match serde_json::to_vec(value) {
        Ok(body) => raw_json(status, body),
        Err(_) => text(StatusCode::INTERNAL_SERVER_ERROR, "Could not encode the response"),
    }
}

fn raw_json(status: StatusCode, body: Vec<u8>) -> Response {
    let mut response = Response::new(axum::body::Body::from(body));
    *response.status_mut() = status;
    let headers = response.headers_mut();
    headers.insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("application/json"),
    );
    // Config and connections can carry tokens: never let a cache keep them.
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response
}

fn text(status: StatusCode, body: &'static str) -> Response {
    text_owned(status, body.to_string())
}

fn text_owned(status: StatusCode, body: String) -> Response {
    let mut response = Response::new(axum::body::Body::from(body));
    *response.status_mut() = status;
    response.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("text/plain; charset=utf-8"),
    );
    response
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::{TcpListener, TcpStream};
    use std::path::Path;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::time::Duration;

    static SEQUENCE: AtomicUsize = AtomicUsize::new(0);

    fn scratch_dir(label: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "zem-web-{label}-{}-{}",
            std::process::id(),
            SEQUENCE.fetch_add(1, Ordering::Relaxed)
        ));
        std::fs::create_dir_all(&dir).expect("scratch dir");
        dir
    }

    fn closed_port() -> u16 {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind");
        let port = listener.local_addr().expect("addr").port();
        drop(listener);
        port
    }

    /// A state whose every path is inside `dir`, with no binary and no `PATH`,
    /// and whose tokens live in memory rather than in this machine's keychain.
    fn state_in(dir: &Path) -> ServeState {
        ServeState {
            web_root: Some(dir.join("web")),
            config_path: dir.join("config.json"),
            connections_path: dir.join("connections.json"),
            extensions_dir: dir.join("extensions"),
            fonts: fonts::FontCache::new(Vec::new()),
            detect: detect::DetectOptions {
                data_dir: dir.join("data"),
                host: detect::DEFAULT_HOST.to_string(),
                port: closed_port(),
                timeout: Duration::from_secs(2),
                binary_override: None,
                binary_candidates: Vec::new(),
                path_env: None,
            },
            dev_proxy: None,
            api_proxy: None,
            api_client: reqwest::Client::new(),
            direct_client: direct_client(),
            tokens: Arc::new(MemoryTokens::default()),
            token_cache: Arc::new(Mutex::new(HashMap::new())),
            origins: Arc::new(origin::Origins::default()),
        }
    }

    #[test]
    fn an_upstream_on_this_machine_is_reached_directly() {
        // The dev server and the local server are this machine's own: nothing
        // this host forwards to them may be carried by this machine's proxy.
        assert!(is_loopback_base("http://127.0.0.1:1420"));
        assert!(is_loopback_base("http://localhost:50051"));
        assert!(is_loopback_base("http://[::1]:1420"));
        assert!(!is_loopback_base("https://host.tailnet.ts.net"));
    }

    /// Tokens in memory, so a test never writes to this machine's keychain.
    #[derive(Debug, Default)]
    struct MemoryTokens(Mutex<HashMap<String, String>>);

    impl TokenStore for MemoryTokens {
        fn get(&self, address: &str) -> Result<Option<String>, String> {
            Ok(self.0.lock().expect("lock").get(address).cloned())
        }

        fn put(&self, address: &str, token: &str) -> Result<(), String> {
            self.0
                .lock()
                .expect("lock")
                .insert(address.to_string(), token.to_string());
            Ok(())
        }

        fn delete(&self, address: &str) -> Result<(), String> {
            self.0.lock().expect("lock").remove(address);
            Ok(())
        }
    }

    /// Serve on an ephemeral loopback port and return it.
    fn serve(state: ServeState) -> u16 {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind");
        listener.set_nonblocking(true).expect("nonblocking");
        let port = listener.local_addr().expect("addr").port();
        let app = router(Arc::new(state));
        std::thread::spawn(move || {
            let runtime = tokio::runtime::Runtime::new().expect("runtime");
            runtime.block_on(async move {
                let listener = tokio::net::TcpListener::from_std(listener).expect("listener");
                axum::serve(
                    listener,
                    app.into_make_service_with_connect_info::<SocketAddr>(),
                )
                .await
                .expect("serve");
            });
        });
        port
    }

    #[test]
    fn an_embedder_can_hand_over_a_socket_it_bound_itself() {
        let dir = scratch_dir("embed");
        let listener = std::net::TcpListener::bind("127.0.0.1:0").expect("bind");
        let port = listener.local_addr().expect("addr").port();
        let state = Arc::new(state_in(&dir));
        std::thread::spawn(move || {
            let runtime = tokio::runtime::Runtime::new().expect("runtime");
            runtime.block_on(async move { super::serve(listener, state).await.expect("serve") });
        });

        // The guard decides what a peer may do from the address the make-service
        // attaches, so a host route answering at all proves an embedder that
        // hands over a plain socket still gets its peer through.
        let response = request(port, "GET", "/host/config", &[], "");
        assert!(
            status(&response).contains("404"),
            "the host surface should have answered: {}",
            status(&response)
        );
        assert!(body(&response).contains("No config has been written yet"));
    }

    /// Send a raw request so the path and headers are exactly what is under
    /// test — an HTTP client would normalise `..` away before it left the process.
    fn request(port: u16, method: &str, path: &str, headers: &[(&str, &str)], body: &str) -> String {
        let supplies_host = headers
            .iter()
            .any(|(name, _)| name.eq_ignore_ascii_case("host"));
        let mut raw = format!("{method} {path} HTTP/1.1\r\nConnection: close\r\n");
        if !supplies_host {
            raw.push_str(&format!("Host: 127.0.0.1:{port}\r\n"));
        }
        for (name, value) in headers {
            raw.push_str(&format!("{name}: {value}\r\n"));
        }
        raw.push_str(&format!("Content-Length: {}\r\n\r\n", body.len()));
        raw.push_str(body);

        let mut stream = TcpStream::connect(("127.0.0.1", port)).expect("connect");
        stream.write_all(raw.as_bytes()).expect("write");
        let mut response = String::new();
        stream.read_to_string(&mut response).expect("read");
        response
    }

    /// Like [`request`], but keeps the body as bytes: a font file is binary.
    fn request_bytes(
        port: u16,
        method: &str,
        path: &str,
        headers: &[(&str, &str)],
        body: &str,
    ) -> Vec<u8> {
        let mut raw = format!("{method} {path} HTTP/1.1\r\nConnection: close\r\n");
        raw.push_str(&format!("Host: 127.0.0.1:{port}\r\n"));
        for (name, value) in headers {
            raw.push_str(&format!("{name}: {value}\r\n"));
        }
        raw.push_str(&format!("Content-Length: {}\r\n\r\n", body.len()));
        raw.push_str(body);
        let mut stream = TcpStream::connect(("127.0.0.1", port)).expect("connect");
        stream.write_all(raw.as_bytes()).expect("write");
        let mut response = Vec::new();
        stream.read_to_end(&mut response).expect("read");
        response
    }

    fn status_bytes(response: &[u8]) -> String {
        String::from_utf8_lossy(response)
            .lines()
            .next()
            .unwrap_or_default()
            .to_string()
    }

    fn header_bytes(response: &[u8], name: &str) -> Option<String> {
        let text = String::from_utf8_lossy(response);
        let (head, _) = text.split_once("\r\n\r\n")?;
        head.lines()
            .skip(1)
            .find(|line| {
                line.split_once(':')
                    .is_some_and(|(key, _)| key.eq_ignore_ascii_case(name))
            })
            .and_then(|line| line.split_once(':'))
            .map(|(_, value)| value.trim().to_string())
    }

    fn status(response: &str) -> String {
        response.lines().next().unwrap_or_default().to_string()
    }

    fn header(response: &str, name: &str) -> Option<String> {
        response
            .split_once("\r\n\r\n")
            .map(|(head, _)| head)?
            .lines()
            .skip(1)
            .find(|line| {
                line.split_once(':')
                    .is_some_and(|(key, _)| key.eq_ignore_ascii_case(name))
            })
            .and_then(|line| line.split_once(':'))
            .map(|(_, value)| value.trim().to_string())
    }

    fn body(response: &str) -> &str {
        response.split_once("\r\n\r\n").map(|(_, body)| body).unwrap_or("")
    }

    // ── Policy units ─────────────────────────────────────────────────────

    #[test]
    fn only_loopback_peers_are_local() {
        assert!(peer_is_local("127.0.0.1".parse().expect("ip")));
        assert!(peer_is_local("::1".parse().expect("ip")));
        assert!(!peer_is_local("10.0.0.9".parse().expect("ip")));
        assert!(!peer_is_local("192.168.1.4".parse().expect("ip")));
    }

    #[test]
    fn the_spa_and_pane_bundles_are_open_and_the_host_surface_is_not() {
        assert!(is_open(&Method::GET, "/"));
        assert!(is_open(&Method::GET, "/assets/index-abc.js"));
        assert!(is_open(&Method::GET, "/host/extensions/sh.zem.base/index.js"));

        assert!(!is_open(&Method::GET, "/host/config"));
        assert!(!is_open(&Method::GET, "/host/connections"));
        assert!(!is_open(&Method::GET, "/host/detect"));
        // The machine's fonts are its own too: reading one names a local file.
        assert!(!is_open(&Method::GET, "/host/fonts"));
        assert!(!is_open(&Method::GET, "/host/fonts/resolve"));
        assert!(!is_open(&Method::PUT, "/host/config"));
        // Installing a bundle is not reading one.
        assert!(!is_open(&Method::POST, "/host/extensions/install"));
        assert!(!is_open(&Method::POST, "/host/server/stop"));
    }

    #[test]
    fn the_connected_servers_api_is_this_machines_own() {
        // It is reached with this host's credential, so a browser elsewhere gets
        // the app and nothing else.
        for path in ["/api", "/api/info", "/ws", "/ws/terminal", "/api-docs/openapi.json"] {
            assert!(!is_open(&Method::GET, path), "{path} must not be open");
            assert!(!is_open(&Method::POST, path), "{path} must not be open");
        }
        // A client-side route that merely starts with the same letters is the app.
        assert!(is_open(&Method::GET, "/apiary"));
        assert!(is_open(&Method::GET, "/wsx"));
    }

    #[test]
    fn an_address_is_a_host_and_a_port_and_nothing_else() {
        assert_eq!(parse_address("http://127.0.0.1:50051").expect("loopback"), "http://127.0.0.1:50051");
        assert_eq!(parse_address(" https://host.ts.net ").expect("tailnet"), "https://host.ts.net");
        assert_eq!(parse_address("http://[::1]:50051").expect("ipv6"), "http://[::1]:50051");

        for rejected in [
            "",
            "127.0.0.1:50051",
            "ftp://127.0.0.1",
            "http://",
            "http://host/path",
            "http://host?q=1",
            "http://user@host",
            "http://host:0",
            "http://host:99999",
            "http://host:port",
            "http://::1:50051",
        ] {
            assert!(parse_address(rejected).is_err(), "{rejected:?} must be refused");
        }
    }

    #[test]
    fn an_address_on_this_machine_needs_no_credential() {
        assert!(address_is_loopback("http://127.0.0.1:50051"));
        assert!(address_is_loopback("http://localhost:50051"));
        assert!(address_is_loopback("http://[::1]:50051"));
        assert!(address_is_loopback("https://127.0.0.5"));

        assert!(!address_is_loopback("https://host.tailnet.ts.net"));
        assert!(!address_is_loopback("http://10.0.0.9:50051"));
        assert!(!address_is_loopback("http://localhost.evil.com"));
    }

    #[test]
    fn a_mutation_must_come_from_this_page_a_loopback_page_or_no_browser() {
        // Not a browser at all.
        assert!(mutating_origin_allowed(None, Some("127.0.0.1:50052")));
        // The page this server served.
        assert!(mutating_origin_allowed(
            Some("http://127.0.0.1:50052"),
            Some("127.0.0.1:50052")
        ));
        assert!(mutating_origin_allowed(
            Some("https://zem.example"),
            Some("zem.example")
        ));
        // Another loopback page, on any port.
        assert!(mutating_origin_allowed(Some("http://localhost:1420"), None));

        assert!(!mutating_origin_allowed(Some("https://evil.example"), Some("127.0.0.1:50052")));
        assert!(!mutating_origin_allowed(Some("null"), None));
        assert!(!mutating_origin_allowed(Some(""), None));
    }

    #[test]
    fn a_repository_source_is_owner_slash_repo_only() {
        assert!(is_repository("zem-sh/base"));
        assert!(is_repository("owner/repo.js"));
        assert!(!is_repository("../.."));
        assert!(!is_repository("owner/repo/extra"));
        assert!(!is_repository("owner"));
        assert!(!is_repository("/repo"));
        assert!(!is_repository("owner/"));
        assert!(!is_repository("owner/repo?x=1"));
    }

    // ── The SPA ──────────────────────────────────────────────────────────

    #[test]
    fn the_entry_document_is_served_with_an_etag_and_never_cached_hard() {
        let dir = scratch_dir("spa");
        std::fs::create_dir_all(dir.join("web")).expect("web root");
        std::fs::write(dir.join("web").join("index.html"), "<!doctype html>app").expect("index");
        let port = serve(state_in(&dir));

        let response = request(port, "GET", "/", &[], "");
        assert!(status(&response).contains("200"), "{}", status(&response));
        assert!(body(&response).contains("<!doctype html>app"));
        assert!(header(&response, "etag").is_some());
        assert_eq!(header(&response, "cache-control").as_deref(), Some("no-cache"));
        assert_eq!(header(&response, "x-content-type-options").as_deref(), Some("nosniff"));

        let etag = header(&response, "etag").expect("etag");
        let revalidated = request(port, "GET", "/", &[("If-None-Match", &etag)], "");
        assert!(status(&revalidated).contains("304"), "{}", status(&revalidated));
    }

    #[test]
    fn a_client_route_falls_back_to_the_entry_document_but_a_missing_file_does_not() {
        let dir = scratch_dir("fallback");
        std::fs::create_dir_all(dir.join("web").join("assets")).expect("web root");
        std::fs::write(dir.join("web").join("index.html"), "<!doctype html>app").expect("index");
        std::fs::write(dir.join("web").join("assets").join("index.js"), "export const a = 1;")
            .expect("asset");
        let port = serve(state_in(&dir));

        let route = request(port, "GET", "/settings/appearance", &[], "");
        assert!(status(&route).contains("200"), "{}", status(&route));
        assert!(body(&route).contains("<!doctype html>app"));

        let asset = request(port, "GET", "/assets/index.js", &[], "");
        assert!(status(&asset).contains("200"), "{}", status(&asset));
        assert_eq!(header(&asset, "content-type").as_deref(), Some("text/javascript"));

        let missing = request(port, "GET", "/assets/gone.js", &[], "");
        assert!(status(&missing).contains("404"), "{}", status(&missing));
        assert!(!body(&missing).contains("<!doctype html>app"));
    }

    #[test]
    fn an_unknown_host_path_is_not_the_spa() {
        let dir = scratch_dir("host-404");
        std::fs::create_dir_all(dir.join("web")).expect("web root");
        std::fs::write(dir.join("web").join("index.html"), "<!doctype html>app").expect("index");
        let port = serve(state_in(&dir));

        let response = request(port, "GET", "/host/nope", &[], "");
        assert!(status(&response).contains("404"), "{}", status(&response));
        assert!(!body(&response).contains("<!doctype html>app"));
    }

    #[test]
    fn the_host_lists_and_resolves_installed_fonts() {
        let dir = scratch_dir("host-fonts");
        let fonts_dir = dir.join("fonts");
        std::fs::create_dir_all(&fonts_dir).expect("fonts dir");
        let regular = fonts::test_support::sfnt(&[
            (1, "Test Mono"),
            (2, "Regular"),
            (4, "Test Mono Regular"),
            (6, "TestMono-Regular"),
        ]);
        let bold = fonts::test_support::sfnt(&[
            (1, "Test Mono"),
            (2, "Bold"),
            (4, "Test Mono Bold"),
            (6, "TestMono-Bold"),
        ]);
        std::fs::write(fonts_dir.join("TestMono-Regular.ttf"), &regular).expect("regular");
        std::fs::write(fonts_dir.join("TestMono-Bold.ttf"), &bold).expect("bold");
        let state = ServeState {
            fonts: fonts::FontCache::new(vec![fonts_dir]),
            ..state_in(&dir)
        };
        let port = serve(state);

        let listed = request(port, "GET", "/host/fonts", &[], "");
        assert!(status(&listed).contains("200"), "{}", status(&listed));
        assert!(body(&listed).contains("\"Test Mono\""), "{}", body(&listed));
        assert_eq!(
            header(&listed, "cache-control").as_deref(),
            Some("no-store")
        );

        // A repeated matcher parameter mirrors the terminal's matcher list;
        // `+` is how a URLSearchParams encodes a space.
        let resolved = request_bytes(
            port,
            "GET",
            "/host/fonts/resolve?matcher=test+mono&matcher=test+mono+bold",
            &[],
            "",
        );
        assert!(
            status_bytes(&resolved).contains("200"),
            "{}",
            status_bytes(&resolved)
        );
        assert_eq!(
            header_bytes(&resolved, "content-type").as_deref(),
            Some("font/ttf")
        );

        let missing_matcher = request(port, "GET", "/host/fonts/resolve", &[], "");
        assert!(
            status(&missing_matcher).contains("400"),
            "{}",
            status(&missing_matcher)
        );

        let unknown = request(
            port,
            "GET",
            "/host/fonts/resolve?matcher=not+installed",
            &[],
            "",
        );
        assert!(status(&unknown).contains("404"), "{}", status(&unknown));
    }

    #[test]
    fn a_write_method_on_the_spa_is_refused() {
        let dir = scratch_dir("spa-method");
        std::fs::create_dir_all(dir.join("web")).expect("web root");
        std::fs::write(dir.join("web").join("index.html"), "<!doctype html>app").expect("index");
        let port = serve(state_in(&dir));

        let response = request(port, "POST", "/", &[], "");
        assert!(status(&response).contains("405"), "{}", status(&response));
    }

    #[test]
    fn a_web_root_cannot_be_escaped() {
        let dir = scratch_dir("traversal");
        std::fs::create_dir_all(dir.join("web")).expect("web root");
        std::fs::write(dir.join("web").join("index.html"), "<!doctype html>app").expect("index");
        std::fs::write(dir.join("secret.txt"), "do not serve me").expect("secret");
        let port = serve(state_in(&dir));

        for path in [
            "/../secret.txt",
            "/assets/../../secret.txt",
            "/%2e%2e/secret.txt",
        ] {
            let response = request(port, "GET", path, &[], "");
            assert!(
                status(&response).contains("403") || status(&response).contains("404"),
                "{path}: {}",
                status(&response)
            );
            assert!(!body(&response).contains("do not serve me"), "{path} leaked");
        }
    }

    // ── Host surface ─────────────────────────────────────────────────────

    #[test]
    fn detection_answers_on_loopback() {
        let dir = scratch_dir("detect");
        let port = serve(state_in(&dir));

        let response = request(port, "GET", "/host/detect", &[], "");
        assert!(status(&response).contains("200"), "{}", status(&response));
        let payload: serde_json::Value = serde_json::from_str(body(&response)).expect("json");
        assert_eq!(payload["state"], "absent");
        assert_eq!(header(&response, "cache-control").as_deref(), Some("no-store"));
    }

    #[test]
    fn config_is_written_read_and_validated() {
        let dir = scratch_dir("config");
        let port = serve(state_in(&dir));

        let missing = request(port, "GET", "/host/config", &[], "");
        assert!(status(&missing).contains("404"), "{}", status(&missing));

        let rejected = request(port, "PUT", "/host/config", &[], "not json");
        assert!(status(&rejected).contains("400"), "{}", status(&rejected));

        let rejected = request(port, "PUT", "/host/config", &[], "[1,2]");
        assert!(status(&rejected).contains("400"), "{}", status(&rejected));

        let written = request(
            port,
            "PUT",
            "/host/config",
            &[("Content-Type", "application/json")],
            r#"{"general":{"zoom":1}}"#,
        );
        assert!(status(&written).contains("200"), "{}", status(&written));

        let read = request(port, "GET", "/host/config", &[], "");
        assert!(status(&read).contains("200"), "{}", status(&read));
        assert!(body(&read).contains("zoom"));
    }

    #[test]
    fn adding_a_server_focuses_it_for_the_host_and_the_cli() {
        let dir = scratch_dir("connections");
        let port = serve(state_in(&dir));

        let empty = request(port, "GET", "/host/connections", &[], "");
        assert!(status(&empty).contains("200"), "{}", status(&empty));
        assert!(body(&empty).contains("\"servers\":[]"), "{}", body(&empty));

        let added = request(
            port,
            "POST",
            "/host/connections",
            &[("Content-Type", "application/json")],
            r#"{"name":"local","address":"http://127.0.0.1:50051"}"#,
        );
        assert!(status(&added).contains("200"), "{}", status(&added));
        // A server on this machine needs no credential, and adding one is asking
        // to use it.
        assert!(body(&added).contains("\"paired\":true"), "{}", body(&added));
        assert!(body(&added).contains("\"active\":true"), "{}", body(&added));

        // The file the CLI reads keeps its schema, and its pointer is the one
        // this host uses: there is no second file.
        let written = std::fs::read_to_string(dir.join("connections.json")).expect("file");
        let value: serde_json::Value = serde_json::from_str(&written).expect("json");
        assert_eq!(value["servers"][0]["name"], "local");
        assert_eq!(value["servers"][0]["address"], "http://127.0.0.1:50051");
        assert_eq!(value["focused"], "local");

        // Adding another one focuses that one instead.
        let second = request(
            port,
            "POST",
            "/host/connections",
            &[],
            r#"{"name":"other","address":"http://127.0.0.1:50061"}"#,
        );
        assert!(body(&second).contains("\"active\":true"), "{}", body(&second));

        let listed = request(port, "GET", "/host/connections", &[], "");
        let payload: serde_json::Value = serde_json::from_str(body(&listed)).expect("json");
        assert_eq!(payload["servers"].as_array().expect("array").len(), 2);
        assert_eq!(payload["active"], "http://127.0.0.1:50061");

        // Switching back moves the CLI's pointer too.
        let chosen = request(
            port,
            "POST",
            "/host/connections/active",
            &[],
            r#"{"address":"http://127.0.0.1:50051"}"#,
        );
        assert!(status(&chosen).contains("200"), "{}", status(&chosen));
        let written = std::fs::read_to_string(dir.join("connections.json")).expect("file");
        let value: serde_json::Value = serde_json::from_str(&written).expect("json");
        assert_eq!(value["focused"], "local");

        // A server this host does not know is refused rather than invented.
        let unknown = request(
            port,
            "POST",
            "/host/connections/active",
            &[],
            r#"{"address":"http://127.0.0.1:50071"}"#,
        );
        assert!(status(&unknown).contains("400"), "{}", status(&unknown));
    }

    #[test]
    fn a_pairing_code_is_redeemed_here_and_the_token_never_leaves_the_host() {
        let dir = scratch_dir("pair");
        let (upstream, seen) = stub_pairing("issued-token");
        let address = format!("http://127.0.0.1:{upstream}");
        let tokens = Arc::new(MemoryTokens::default());
        let mut state = state_in(&dir);
        state.tokens = tokens.clone();
        let port = serve(state);

        let response = request(
            port,
            "POST",
            "/host/connections",
            &[("Content-Type", "application/json")],
            &format!(
                r#"{{"name":"paired","address":"{address}","code":"ABCDE-FGHIJ","label":"zem-web"}}"#
            ),
        );
        assert!(status(&response).contains("200"), "{}", status(&response));
        let payload: serde_json::Value = serde_json::from_str(body(&response)).expect("json");
        assert_eq!(payload["username"], "owner");
        assert_eq!(payload["paired"], true);
        assert_eq!(payload["active"], true);
        // The token is this host's, and the answer to the browser never carries it.
        assert!(!body(&response).contains("issued-token"));

        let sent = seen.lock().expect("lock").clone();
        assert!(sent.starts_with("POST /api/auth/pair "), "{sent}");
        assert!(sent.contains("ABCDE-FGHIJ"), "{sent}");
        assert!(sent.contains("zem-web"), "{sent}");

        assert_eq!(
            tokens.get(&address).expect("get").as_deref(),
            Some("issued-token")
        );

        // Removing it takes the credential with it.
        let removed = request(
            port,
            "POST",
            "/host/connections/remove",
            &[],
            &format!(r#"{{"address":"{address}"}}"#),
        );
        assert!(status(&removed).contains("200"), "{}", status(&removed));
        assert_eq!(tokens.get(&address).expect("get"), None);
        let listed = request(port, "GET", "/host/connections", &[], "");
        assert!(body(&listed).contains("\"servers\":[]"), "{}", body(&listed));
        assert!(body(&listed).contains("\"active\":null"), "{}", body(&listed));
    }

    #[test]
    fn a_server_off_this_machine_needs_a_pairing_code() {
        let dir = scratch_dir("unpaired");
        let port = serve(state_in(&dir));

        let refused = request(
            port,
            "POST",
            "/host/connections",
            &[],
            r#"{"name":"remote","address":"https://host.tailnet.ts.net"}"#,
        );
        assert!(status(&refused).contains("400"), "{}", status(&refused));
        assert!(body(&refused).contains("pairing code"), "{}", body(&refused));

        // Nothing was written, and nothing can be connected to.
        let listed = request(port, "GET", "/host/connections", &[], "");
        assert!(body(&listed).contains("\"servers\":[]"), "{}", body(&listed));

        let activate = request(
            port,
            "POST",
            "/host/connections/active",
            &[],
            r#"{"address":"https://host.tailnet.ts.net"}"#,
        );
        assert!(status(&activate).contains("409"), "{}", status(&activate));

        // A malformed address never reaches the list either.
        let malformed = request(
            port,
            "POST",
            "/host/connections",
            &[],
            r#"{"name":"bad","address":"http://host/path"}"#,
        );
        assert!(status(&malformed).contains("400"), "{}", status(&malformed));
    }

    #[test]
    fn a_server_the_cli_wrote_can_be_connected_to_and_forwarded_to() {
        let dir = scratch_dir("cli-entry");
        let upstream = stub_upstream("from the server");
        // The CLI stores `host:port`; both the browser and the proxy need a URL.
        let address = format!("127.0.0.1:{upstream}");
        std::fs::write(
            dir.join("connections.json"),
            format!(r#"{{"servers":[{{"name":"local","address":"{address}"}}]}}"#),
        )
        .expect("connections");
        let port = serve(state_in(&dir));

        let listed = request(port, "GET", "/host/connections", &[], "");
        assert!(
            body(&listed).contains(&format!("http://{address}")),
            "{}",
            body(&listed)
        );

        let activated = request(
            port,
            "POST",
            "/host/connections/active",
            &[],
            &format!(r#"{{"address":"http://{address}"}}"#),
        );
        assert!(status(&activated).contains("200"), "{}", status(&activated));

        let api = request(port, "GET", "/api/info", &[], "");
        assert!(status(&api).contains("200"), "{}", status(&api));
        assert_eq!(body(&api), "from the server");
    }

    /// A one-shot upstream that answers `/api/info` the way a zem server does.
    fn stub_zem_info() -> u16 {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind");
        let port = listener.local_addr().expect("addr").port();
        std::thread::spawn(move || {
            let Ok((mut stream, _)) = listener.accept() else {
                return;
            };
            let _ = read_request(&mut stream);
            answer(
                &mut stream,
                "application/json",
                r#"{"data":{"name":"zem","version":"9.9.9"}}"#,
            );
        });
        port
    }

    #[test]
    fn a_machine_with_no_address_book_gets_the_local_server() {
        let dir = scratch_dir("adopt");
        let upstream = stub_zem_info();
        let mut state = state_in(&dir);
        state.detect.port = upstream;
        let address = format!("http://127.0.0.1:{upstream}");

        assert_eq!(
            adopt_local_server(&state).expect("adopt").as_deref(),
            Some(address.as_str())
        );
        // It is in the shared list, and the CLI's own pointer names it.
        let listed = connections::list(&state.connections_path).expect("list");
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].name, "local");
        assert_eq!(listed[0].address, address);
        assert_eq!(
            connections::read_focused(&state.connections_path)
                .expect("focused")
                .as_deref(),
            Some("local")
        );
        assert_eq!(
            connections::active_address(&state.connections_path)
                .expect("active")
                .as_deref(),
            Some(address.as_str())
        );

        // A second pass has nothing left to do: the book exists now.
        assert_eq!(adopt_local_server(&state).expect("again"), None);
    }

    #[test]
    fn an_address_book_that_exists_is_the_users_and_is_left_alone() {
        let dir = scratch_dir("adopt-existing");
        let upstream = stub_zem_info();
        let mut state = state_in(&dir);
        state.detect.port = upstream;
        // The CLI's spelling, and no `focused`: the CLI's default is `local`.
        std::fs::write(
            state.connections_path.clone(),
            format!(r#"{{"servers":[{{"name":"local","address":"127.0.0.1:{upstream}"}}]}}"#),
        )
        .expect("connections");

        // Nothing is written — the entry already resolves.
        assert_eq!(adopt_local_server(&state).expect("adopt"), None);
        assert_eq!(
            connections::active_address(&state.connections_path)
                .expect("active")
                .as_deref(),
            Some(format!("http://127.0.0.1:{upstream}").as_str())
        );
        assert_eq!(
            connections::read_focused(&state.connections_path).expect("focused"),
            None
        );
    }

    #[test]
    fn a_book_whose_focus_is_gone_points_at_nothing() {
        let dir = scratch_dir("adopt-declined");
        let upstream = stub_zem_info();
        let mut state = state_in(&dir);
        state.detect.port = upstream;
        // Removing the local server leaves the book and its focus behind, and
        // that is the record: the host must not invent the entry again.
        std::fs::write(
            state.connections_path.clone(),
            r#"{"focused":"local","servers":[]}"#,
        )
        .expect("connections");

        assert_eq!(adopt_local_server(&state).expect("adopt"), None);
        assert_eq!(
            connections::active_address(&state.connections_path).expect("active"),
            None
        );
    }

    #[test]
    fn nothing_is_adopted_when_no_server_is_running() {
        let dir = scratch_dir("adopt-none");
        // A closed port: nothing to connect to.
        let state = state_in(&dir);

        assert_eq!(adopt_local_server(&state).expect("adopt"), None);
        // No book is written, so a server started later is still picked up.
        assert!(connections::is_virgin(&state.connections_path));
    }

    #[test]
    fn the_list_route_connects_to_a_server_that_started_later() {
        let dir = scratch_dir("adopt-route");
        let upstream = stub_zem_info();
        let mut state = state_in(&dir);
        state.detect.port = upstream;
        let port = serve(state);

        let listed = request(port, "GET", "/host/connections", &[], "");
        assert!(status(&listed).contains("200"), "{}", status(&listed));
        assert!(
            body(&listed).contains(&format!("http://127.0.0.1:{upstream}")),
            "{}",
            body(&listed)
        );
        assert!(body(&listed).contains("\"active\":true"), "{}", body(&listed));
    }

    #[test]
    fn a_foreign_origin_may_not_mutate() {
        let dir = scratch_dir("origin");
        let port = serve(state_in(&dir));

        let response = request(
            port,
            "PUT",
            "/host/config",
            &[("Origin", "https://evil.example")],
            r#"{"a":1}"#,
        );
        assert!(status(&response).contains("403"), "{}", status(&response));

        let allowed = request(
            port,
            "PUT",
            "/host/config",
            &[("Origin", "http://localhost:1420")],
            r#"{"a":1}"#,
        );
        assert!(status(&allowed).contains("200"), "{}", status(&allowed));
    }

    #[test]
    fn a_preflight_from_an_origin_this_host_allows_is_answered() {
        let dir = scratch_dir("preflight");
        let port = serve(state_in(&dir));

        for origin in [format!("http://127.0.0.1:{port}"), "http://127.0.0.1:1420".to_string()] {
            // Nothing is connected, so the request this precedes would answer
            // 503 — the preflight still has to let the browser send it.
            let response = request(
                port,
                "OPTIONS",
                "/api/client/focus",
                &[
                    ("Origin", origin.as_str()),
                    ("Access-Control-Request-Method", "PUT"),
                    ("Access-Control-Request-Headers", "content-type"),
                ],
                "",
            );
            assert!(status(&response).contains("204"), "{}", status(&response));
            assert_eq!(
                header(&response, "access-control-allow-origin").as_deref(),
                Some(origin.as_str())
            );
            assert!(header(&response, "access-control-allow-methods")
                .unwrap_or_default()
                .contains("PUT"));
            assert!(header(&response, "access-control-allow-headers")
                .unwrap_or_default()
                .contains("content-type"));
        }
    }

    #[test]
    fn a_preflight_from_another_site_or_an_opaque_origin_is_refused() {
        let dir = scratch_dir("preflight-foreign");
        let port = serve(state_in(&dir));

        for origin in ["https://evil.example", "null"] {
            let response = request(
                port,
                "OPTIONS",
                "/api/client/focus",
                &[("Origin", origin), ("Access-Control-Request-Method", "PUT")],
                "",
            );
            assert!(status(&response).contains("403"), "{origin}: {}", status(&response));
            assert!(header(&response, "access-control-allow-origin").is_none());
        }
    }

    #[test]
    fn a_response_to_an_allowed_origin_names_it() {
        let dir = scratch_dir("allow-origin");
        let port = serve(state_in(&dir));

        let response = request(
            port,
            "GET",
            "/host/connections",
            &[("Origin", "http://127.0.0.1:1420")],
            "",
        );
        assert!(status(&response).contains("200"), "{}", status(&response));
        assert_eq!(
            header(&response, "access-control-allow-origin").as_deref(),
            Some("http://127.0.0.1:1420")
        );

        let foreign = request(port, "GET", "/host/connections", &[("Origin", "https://evil.example")], "");
        assert!(header(&foreign, "access-control-allow-origin").is_none());
    }

    #[test]
    fn server_control_refuses_when_nothing_is_installed() {
        let dir = scratch_dir("lifecycle");
        let port = serve(state_in(&dir));

        for path in ["/host/server/start", "/host/server/stop", "/host/server/restart"] {
            let response = request(port, "POST", path, &[], "");
            assert!(status(&response).contains("409"), "{path}: {}", status(&response));
        }
    }

    #[test]
    fn a_pane_bundle_is_served_and_cannot_escape_its_directory() {
        let dir = scratch_dir("bundle");
        let bundle = dir.join("extensions").join("sh.zem.base").join("assets");
        std::fs::create_dir_all(&bundle).expect("bundle dir");
        std::fs::write(dir.join("extensions").join("sh.zem.base").join("index.js"), "export const a = 1;")
            .expect("bundle");
        std::fs::write(bundle.join("terminal.wasm"), [0u8, 1, 2]).expect("wasm");
        std::fs::write(dir.join("secret.txt"), "do not serve me").expect("secret");
        let port = serve(state_in(&dir));

        let script = request(port, "GET", "/host/extensions/sh.zem.base/index.js", &[], "");
        assert!(status(&script).contains("200"), "{}", status(&script));
        assert_eq!(header(&script, "content-type").as_deref(), Some("text/javascript"));

        let wasm = request(port, "GET", "/host/extensions/sh.zem.base/assets/terminal.wasm", &[], "");
        assert_eq!(header(&wasm, "content-type").as_deref(), Some("application/wasm"));

        for path in [
            "/host/extensions/../secret.txt",
            "/host/extensions/sh.zem.base/../../secret.txt",
            "/host/extensions/%2e%2e/secret.txt",
        ] {
            let response = request(port, "GET", path, &[], "");
            assert!(status(&response).contains("404"), "{path}: {}", status(&response));
            assert!(!body(&response).contains("do not serve me"), "{path} leaked");
        }
    }

    // ── Dev proxy ────────────────────────────────────────────────────────

    /// Read one whole request: the head, then as many bytes as it announces.
    /// A stub that answers before the body arrives makes the client fail.
    fn read_request(stream: &mut TcpStream) -> Vec<u8> {
        let mut received = Vec::new();
        let mut chunk = [0u8; 1024];
        let head_end = loop {
            if let Some(position) = received
                .windows(4)
                .position(|window| window == b"\r\n\r\n")
            {
                break position + 4;
            }
            match stream.read(&mut chunk) {
                Ok(0) | Err(_) => return received,
                Ok(count) => received.extend_from_slice(&chunk[..count]),
            }
        };

        let head = String::from_utf8_lossy(&received[..head_end]).to_ascii_lowercase();
        let length: usize = head
            .lines()
            .find_map(|line| line.strip_prefix("content-length:"))
            .and_then(|value| value.trim().parse().ok())
            .unwrap_or(0);
        while received.len() < head_end + length {
            match stream.read(&mut chunk) {
                Ok(0) | Err(_) => break,
                Ok(count) => received.extend_from_slice(&chunk[..count]),
            }
        }
        received
    }

    /// Answer one request with `body`.
    fn answer(stream: &mut TcpStream, content_type: &str, body: &str) {
        let response = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
            body.len()
        );
        let _ = stream.write_all(response.as_bytes());
    }

    /// A one-shot upstream that answers a single request with `body`.
    fn stub_upstream(body: &'static str) -> u16 {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind");
        let port = listener.local_addr().expect("addr").port();
        std::thread::spawn(move || {
            let Ok((mut stream, _)) = listener.accept() else {
                return;
            };
            let _ = read_request(&mut stream);
            answer(&mut stream, "text/plain", body);
        });
        port
    }

    /// A one-shot upstream that answers with the request it was sent, so a test
    /// can assert on what this host forwarded.
    fn stub_echo() -> u16 {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind");
        let port = listener.local_addr().expect("addr").port();
        std::thread::spawn(move || {
            let Ok((mut stream, _)) = listener.accept() else {
                return;
            };
            let received = read_request(&mut stream);
            let body = String::from_utf8_lossy(&received).to_string();
            answer(&mut stream, "text/plain", &body);
        });
        port
    }

    /// A one-shot upstream that answers a pairing call, and keeps what it was
    /// sent so a test can assert on it.
    fn stub_pairing(token: &'static str) -> (u16, Arc<Mutex<String>>) {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind");
        let port = listener.local_addr().expect("addr").port();
        let seen = Arc::new(Mutex::new(String::new()));
        let recorded = seen.clone();
        std::thread::spawn(move || {
            let Ok((mut stream, _)) = listener.accept() else {
                return;
            };
            let received = read_request(&mut stream);
            *recorded.lock().expect("lock") = String::from_utf8_lossy(&received).to_string();
            let body = format!(
                r#"{{"data":{{"token":"{token}","user_uuid":"u-1","username":"owner","role":"owner","server_version":"9.9.9"}}}}"#
            );
            answer(&mut stream, "application/json", &body);
        });
        (port, seen)
    }

    fn dev_state(dir: &Path, upstream: u16) -> ServeState {
        ServeState {
            dev_proxy: Some(Proxy {
                base: format!("http://127.0.0.1:{upstream}"),
                client: reqwest::Client::new(),
            }),
            ..state_in(dir)
        }
    }

    fn api_state(dir: &Path, upstream: u16) -> ServeState {
        ServeState {
            api_proxy: Some(Proxy {
                base: format!("http://127.0.0.1:{upstream}"),
                client: reqwest::Client::new(),
            }),
            ..state_in(dir)
        }
    }

    /// A state connected to `address`, with no flag naming an upstream: the
    /// connection is what decides where the API goes.
    fn connected_state(dir: &Path, address: &str, tokens: Arc<MemoryTokens>) -> ServeState {
        std::fs::write(
            dir.join("connections.json"),
            format!(r#"{{"focused":"local","servers":[{{"name":"local","address":"{address}"}}]}}"#),
        )
        .expect("connections");
        ServeState {
            tokens,
            ..state_in(dir)
        }
    }

    #[test]
    fn a_dev_proxy_forwards_what_the_host_does_not_own() {
        let dir = scratch_dir("dev-proxy");
        // A web root that would answer if the built app were still served.
        std::fs::create_dir_all(dir.join("web")).expect("web root");
        std::fs::write(dir.join("web").join("index.html"), "the built app").expect("index");
        let port = serve(dev_state(&dir, stub_upstream("from the dev server")));

        let response = request(port, "GET", "/src/main.tsx", &[], "");
        assert!(status(&response).contains("200"), "{}", status(&response));
        assert_eq!(body(&response), "from the dev server");
    }

    #[test]
    fn a_dev_proxy_answers_the_host_surface_itself() {
        let dir = scratch_dir("dev-proxy-host");
        // Nothing upstream: a forwarded /host/detect could not answer at all.
        let port = serve(dev_state(&dir, closed_port()));

        let response = request(port, "GET", "/host/detect", &[], "");
        assert!(status(&response).contains("200"), "{}", status(&response));
        assert!(body(&response).contains("\"state\""), "{}", body(&response));
    }

    #[test]
    fn a_dev_proxy_still_serves_pane_bundles_from_disk() {
        let dir = scratch_dir("dev-proxy-bundle");
        std::fs::create_dir_all(dir.join("extensions").join("sh.zem.base")).expect("bundle dir");
        std::fs::write(
            dir.join("extensions").join("sh.zem.base").join("index.js"),
            "from disk",
        )
        .expect("bundle");
        let port = serve(dev_state(&dir, stub_upstream("from the dev server")));

        let response = request(port, "GET", "/host/extensions/sh.zem.base/index.js", &[], "");
        assert!(status(&response).contains("200"), "{}", status(&response));
        // A bundle is a built artifact, and the app resolves the shared runtime
        // through the import map in its HTML — so serving it raw keeps one React
        // and opening a pane is a single file instead of a dev-server transform.
        assert_eq!(body(&response), "from disk");
    }

    #[test]
    fn a_dev_proxy_keeps_the_rest_of_the_host_surface_closed() {
        let dir = scratch_dir("dev-proxy-closed");
        let port = serve(dev_state(&dir, stub_upstream("from the dev server")));

        let response = request(port, "GET", "/host/nope", &[], "");
        assert!(status(&response).contains("404"), "{}", status(&response));
        assert!(!body(&response).contains("from the dev server"));
    }

    #[test]
    fn an_api_proxy_forwards_the_server_api() {
        let dir = scratch_dir("api-proxy");
        let port = serve(api_state(&dir, stub_upstream("from the server")));

        let response = request(port, "GET", "/api/info", &[], "");
        assert!(status(&response).contains("200"), "{}", status(&response));
        assert_eq!(body(&response), "from the server");
    }

    #[test]
    fn the_api_answers_nothing_until_this_host_is_connected_to_a_server() {
        let dir = scratch_dir("api-unconnected");
        let port = serve(state_in(&dir));

        let response = request(port, "GET", "/api/info", &[], "");
        assert!(status(&response).contains("503"), "{}", status(&response));
        assert!(body(&response).contains("not connected"), "{}", body(&response));
    }

    #[test]
    fn the_page_never_reaches_the_server_as_a_page() {
        let dir = scratch_dir("api-credential");
        let upstream = stub_echo();
        let address = format!("http://127.0.0.1:{upstream}");
        let tokens = Arc::new(MemoryTokens::default());
        tokens.put(&address, "host-token").expect("put");
        let port = serve(connected_state(&dir, &address, tokens));

        let response = request(
            port,
            "POST",
            "/api/sessions",
            &[
                ("Content-Type", "application/json"),
                ("Origin", "http://127.0.0.1:50052"),
                ("Authorization", "Bearer browser-token"),
            ],
            "{}",
        );
        assert!(status(&response).contains("200"), "{}", status(&response));

        let sent = body(&response);
        let sent_lower = sent.to_ascii_lowercase();
        // The browser cannot choose a credential, and the server vets a client it
        // paired with rather than a page it has never seen.
        assert!(!sent.contains("browser-token"), "{sent}");
        assert!(!sent_lower.contains("origin:"), "{sent}");
        // A server on this machine needs none, so none is sent.
        assert!(!sent_lower.contains("authorization:"), "{sent}");
        // The call is still the browser's: its path and body go through.
        assert!(sent.starts_with("POST /api/sessions "), "{sent}");
        assert!(sent.ends_with("{}"), "{sent}");
    }

    #[test]
    fn a_server_off_this_machine_is_called_with_the_token_this_host_holds() {
        let dir = scratch_dir("credential-unit");
        let tokens = Arc::new(MemoryTokens::default());
        tokens
            .put("https://host.tailnet.ts.net", "host-token")
            .expect("put");
        let state = ServeState {
            tokens,
            ..state_in(&dir)
        };
        let remote = Proxy {
            base: "https://host.tailnet.ts.net".to_string(),
            client: reqwest::Client::new(),
        };
        let local = Proxy {
            base: "http://127.0.0.1:50051".to_string(),
            client: reqwest::Client::new(),
        };

        let runtime = tokio::runtime::Runtime::new().expect("runtime");
        assert_eq!(
            runtime
                .block_on(credential_for(&state, &remote))
                .expect("remote")
                .as_deref(),
            Some("host-token")
        );
        // A local server is asked for nothing, so no keychain is consulted for it.
        assert_eq!(
            runtime.block_on(credential_for(&state, &local)).expect("local"),
            None
        );
    }

    #[test]
    fn a_dev_server_still_sees_the_page_itself() {
        let dir = scratch_dir("dev-identity");
        let upstream = stub_echo();
        let port = serve(dev_state(&dir, upstream));

        let response = request(
            port,
            "GET",
            "/src/main.tsx",
            &[("Origin", "http://127.0.0.1:50052")],
            "",
        );
        assert!(status(&response).contains("200"), "{}", status(&response));
        // Only the server's API hides the page; the dev server is the page's own.
        assert!(body(&response).to_ascii_lowercase().contains("origin:"));
    }

    #[test]
    fn the_api_and_the_dev_server_each_get_their_own_requests() {
        let dir = scratch_dir("both-proxies");
        let port = serve(ServeState {
            api_proxy: Some(Proxy {
                base: format!("http://127.0.0.1:{}", stub_upstream("from the server")),
                client: reqwest::Client::new(),
            }),
            dev_proxy: Some(Proxy {
                base: format!("http://127.0.0.1:{}", stub_upstream("from the dev server")),
                client: reqwest::Client::new(),
            }),
            ..state_in(&dir)
        });

        let api = request(port, "GET", "/api/info", &[], "");
        assert_eq!(body(&api), "from the server");

        let app = request(port, "GET", "/src/main.tsx", &[], "");
        assert_eq!(body(&app), "from the dev server");

        // The host surface is still this server's own.
        let detected = request(port, "GET", "/host/detect", &[], "");
        assert!(body(&detected).contains("\"state\""), "{}", body(&detected));
    }

    /// A one-shot upstream that completes an upgrade and then sends `payload`.
    fn stub_upgrade(payload: &'static str) -> u16 {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind");
        let port = listener.local_addr().expect("addr").port();
        std::thread::spawn(move || {
            let Ok((mut stream, _)) = listener.accept() else {
                return;
            };
            let mut received = [0u8; 2048];
            let _ = stream.read(&mut received);
            let head = "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n";
            let _ = stream.write_all(head.as_bytes());
            let _ = stream.write_all(payload.as_bytes());
        });
        port
    }

    /// A raw upgrade request, read until `needle` arrives or the read times out.
    /// An HTTP client would not hand an upgrade back verbatim, and waiting for
    /// EOF would wait on a socket the tunnel keeps open.
    fn upgrade_request(port: u16, path: &str, needle: &str) -> String {
        let raw = format!(
            "GET {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n"
        );
        let mut stream = TcpStream::connect(("127.0.0.1", port)).expect("connect");
        stream
            .set_read_timeout(Some(Duration::from_secs(2)))
            .expect("read timeout");
        stream.write_all(raw.as_bytes()).expect("write");

        let mut response = String::new();
        let mut chunk = [0u8; 1024];
        while !response.contains(needle) {
            match stream.read(&mut chunk) {
                Ok(0) => break,
                Ok(count) => response.push_str(&String::from_utf8_lossy(&chunk[..count])),
                // The timeout ends the wait; the assertion reports what came.
                Err(_) => break,
            }
        }
        response
    }

    #[test]
    fn an_upgrade_is_tunnelled_to_the_upstream() {
        let dir = scratch_dir("tunnel");
        let port = serve(api_state(&dir, stub_upgrade("tunnelled bytes")));

        let response = upgrade_request(port, "/ws/terminal", "tunnelled bytes");
        assert!(status(&response).contains("101"), "{}", status(&response));
        // What followed the handshake came through the tunnel, not the proxy.
        assert!(body(&response).contains("tunnelled bytes"), "{response:?}");
    }

    #[test]
    fn an_upgrade_the_upstream_refuses_is_reported() {
        let dir = scratch_dir("tunnel-refused");
        let port = serve(api_state(&dir, stub_upstream("not an upgrade")));

        let response = upgrade_request(port, "/ws/terminal", "refused");
        assert!(status(&response).contains("502"), "{}", status(&response));
        assert!(body(&response).contains("refused"), "{}", body(&response));
    }
}
