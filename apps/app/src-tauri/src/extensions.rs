//! Extension gateway — serve `~/.zem/extensions` to the webview.
//!
//! The zem server handles addons only; pane extensions are the web app's
//! concern. The desktop shell installs them into `~/.zem/extensions` and exposes
//! that directory over a custom protocol so the web app can load extension
//! bundles (and their relative font assets) without a server API.
//!
//! Tauri assigns custom protocols a platform-specific origin: on macOS, iOS and
//! Linux it is `zem-ext://localhost/<path>`, and on Windows and Android it is
//! `http://zem-ext.localhost/<path>`. [`base_url`] mirrors that so the shell can
//! inject the matching base URL.

use std::borrow::Cow;
use std::path::{Component, Path, PathBuf};

use tauri::http::{header, Request, Response, StatusCode};
use tauri::UriSchemeResponder;

/// Base URL the webview loads extension files from.
pub fn base_url() -> &'static str {
    if cfg!(any(windows, target_os = "android")) {
        "http://zem-ext.localhost/"
    } else {
        "zem-ext://localhost/"
    }
}

/// Shared extension directory, also used by the installer.
pub(crate) fn extensions_dir() -> PathBuf {
    dirs::home_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join(".zem")
        .join("extensions")
}

/// Map a file extension to the MIME type the webview needs (module scripts,
/// fonts and stylesheets must be typed correctly to load cross-origin).
fn content_type(path: &Path) -> &'static str {
    match path.extension().and_then(|ext| ext.to_str()).unwrap_or("") {
        "js" | "mjs" => "text/javascript",
        "css" => "text/css",
        "json" | "map" => "application/json",
        "ttf" => "font/ttf",
        "otf" => "font/otf",
        "woff" => "font/woff",
        "woff2" => "font/woff2",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "wasm" => "application/wasm",
        _ => "application/octet-stream",
    }
}

/// Read a file from `~/.zem/extensions` in a worker thread and respond.
/// Module scripts are fetched cross-origin, so every response is CORS-open.
pub fn serve(request: Request<Vec<u8>>, responder: UriSchemeResponder) {
    std::thread::spawn(move || responder.respond(read_extension(&request)));
}

fn read_extension(request: &Request<Vec<u8>>) -> Response<Cow<'static, [u8]>> {
    let mut target = extensions_dir();
    for component in Path::new(request.uri().path()).components() {
        match component {
            // Ignore the leading `/`; reject `..` and absolute segments.
            Component::RootDir => {}
            Component::Normal(part) => target.push(part),
            _ => return error(StatusCode::FORBIDDEN, "Forbidden"),
        }
    }

    match std::fs::read(&target) {
        Ok(bytes) => Response::builder()
            .status(StatusCode::OK)
            .header(header::CONTENT_TYPE, content_type(&target))
            .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
            .header(header::CACHE_CONTROL, "no-cache")
            .body(Cow::Owned(bytes))
            .expect("valid response"),
        Err(_) => error(StatusCode::NOT_FOUND, "Not found"),
    }
}

fn error(status: StatusCode, message: &'static str) -> Response<Cow<'static, [u8]>> {
    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, "text/plain")
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .body(Cow::Borrowed(message.as_bytes()))
        .expect("valid response")
}
