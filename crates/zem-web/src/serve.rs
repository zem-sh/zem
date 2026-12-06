//! The HTTP surface: the built SPA, plus the host duties the browser build
//! cannot perform itself.
//!
//! There is no token, no pairing code and no CORS grant here. The page this
//! server serves is same-origin with the host surface, so it needs no
//! cross-origin grant at all — and a browser on another machine can load the
//! app and its pane bundles, but cannot touch this machine's files or server.
//!
//! Two rules, both in [`guard`]:
//!
//! * **Peer address is the credential.** Everything under `/host/` except the
//!   pane bundles is answered for loopback peers only.
//! * **A mutation must come from this server's own page**, a loopback origin,
//!   or something that is not a browser. That is what stops a foreign page from
//!   driving a loopback host with a form post.

use std::net::{IpAddr, SocketAddr};
use std::path::PathBuf;
use std::sync::Arc;

use axum::body::Bytes;
use axum::extract::{ConnectInfo, Path as UrlPath, Request, State};
use axum::http::{header, HeaderMap, HeaderValue, Method, StatusCode};
use axum::middleware::{from_fn_with_state, Next};
use axum::response::Response;
use axum::routing::{get, post};
use axum::Router;

use crate::spa;
use crate::{config, connections, detect, ext_install, lifecycle};

/// Everything the handlers touch. Injectable, so tests never read or write a
/// real home directory.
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
    /// How detection looks at this machine.
    pub detect: detect::DetectOptions,
}

impl ServeState {
    /// This user's paths, with the embedded SPA.
    pub fn from_env() -> Self {
        Self {
            web_root: None,
            config_path: config::config_path(),
            connections_path: connections::connections_path(),
            extensions_dir: connections::data_dir().join("extensions"),
            detect: detect::DetectOptions::from_env(),
        }
    }
}

/// The router: the SPA for everyone, the host surface for this machine.
pub fn router(state: Arc<ServeState>) -> Router {
    Router::new()
        .route("/host/detect", get(detect_route))
        .route("/host/config", get(read_config).put(write_config))
        .route("/host/connections", get(read_connections).put(write_connections))
        .route("/host/extensions/install", post(extension_install))
        .route("/host/extensions/uninstall", post(extension_uninstall))
        .route("/host/extensions/{*path}", get(extension_bundle))
        .route("/host/server/start", post(server_start))
        .route("/host/server/stop", post(server_stop))
        .route("/host/server/restart", post(server_restart))
        .fallback(spa_route)
        .layer(from_fn_with_state(state.clone(), guard))
        .with_state(state)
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
/// files or server.
fn is_open(method: &Method, path: &str) -> bool {
    if !path.starts_with("/host/") {
        return true;
    }
    method == Method::GET && path.starts_with("/host/extensions/")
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
    let host = authority
        .rsplit_once('@')
        .map(|(_, host)| host)
        .unwrap_or(authority);
    let host = if let Some(bracketed) = host.strip_prefix('[') {
        bracketed.split(']').next().unwrap_or(bracketed)
    } else {
        host.split(':').next().unwrap_or(host)
    };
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

    if matches!(method, Method::POST | Method::PUT) {
        let origin = header_string(&request, header::ORIGIN);
        let host = header_string(&request, header::HOST);
        if !mutating_origin_allowed(origin.as_deref(), host.as_deref()) {
            return text(StatusCode::FORBIDDEN, "Origin not allowed");
        }
    }

    let mut response = next.run(request).await;
    response
        .headers_mut()
        .insert(header::X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff"));
    response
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

async fn read_connections(State(state): State<Arc<ServeState>>) -> Response {
    let path = state.connections_path.clone();
    match blocking(move || connections::read(&path)).await {
        Ok(Some(contents)) => raw_json(StatusCode::OK, contents.into_bytes()),
        Ok(None) => text(StatusCode::NOT_FOUND, "No connections have been written yet"),
        Err(error) => {
            eprintln!("zem-web: could not read the connections: {error}");
            text(StatusCode::INTERNAL_SERVER_ERROR, "Could not read the connections")
        }
    }
}

/// Replace the server list. [`connections::write`] enforces the CLI's schema
/// and writes atomically.
async fn write_connections(State(state): State<Arc<ServeState>>, body: Bytes) -> Response {
    let Ok(data) = std::str::from_utf8(&body) else {
        return text(StatusCode::BAD_REQUEST, "Expected a JSON body");
    };
    let data = data.to_string();
    let path = state.connections_path.clone();
    match blocking(move || connections::write(&path, &data)).await {
        Ok(()) => written(),
        Err(error) => text_owned(StatusCode::BAD_REQUEST, error),
    }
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

    /// A state whose every path is inside `dir`, with no binary and no `PATH`.
    fn state_in(dir: &Path) -> ServeState {
        ServeState {
            web_root: Some(dir.join("web")),
            config_path: dir.join("config.json"),
            connections_path: dir.join("connections.json"),
            extensions_dir: dir.join("extensions"),
            detect: detect::DetectOptions {
                data_dir: dir.join("data"),
                host: detect::DEFAULT_HOST.to_string(),
                port: closed_port(),
                timeout: Duration::from_secs(2),
                binary_override: None,
                binary_candidates: Vec::new(),
                path_env: None,
            },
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
        assert!(!is_open(&Method::PUT, "/host/config"));
        // Installing a bundle is not reading one.
        assert!(!is_open(&Method::POST, "/host/extensions/install"));
        assert!(!is_open(&Method::POST, "/host/server/stop"));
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
    fn connections_are_written_only_in_the_cli_schema() {
        let dir = scratch_dir("connections");
        let port = serve(state_in(&dir));

        let rejected = request(
            port,
            "PUT",
            "/host/connections",
            &[],
            r#"{"servers":[{"name":"a"}]}"#,
        );
        assert!(status(&rejected).contains("400"), "{}", status(&rejected));

        let accepted = request(
            port,
            "PUT",
            "/host/connections",
            &[],
            r#"{"focused":"a","servers":[{"name":"a","address":"127.0.0.1:50051"}]}"#,
        );
        assert!(status(&accepted).contains("200"), "{}", status(&accepted));

        let read = request(port, "GET", "/host/connections", &[], "");
        assert!(body(&read).contains("127.0.0.1:50051"));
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
}
