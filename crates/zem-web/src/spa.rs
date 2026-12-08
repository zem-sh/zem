//! The front end this host serves: embedded at compile time, or read from a
//! directory named by `--web-root`.
//!
//! Both sources answer the same way — content type, `ETag`, `no-cache` and a
//! `304` for a matching `If-None-Match` — so switching between them changes
//! nothing a browser can observe.

use std::path::{Component, Path};

use axum::http::{header, HeaderMap, HeaderValue, StatusCode};
use axum::response::Response;

/// One asset baked into the binary by `build.rs`.
pub struct EmbeddedAsset {
    pub path: &'static str,
    pub mime: &'static str,
    pub etag: &'static str,
    pub bytes: &'static [u8],
}

include!(concat!(env!("OUT_DIR"), "/assets.rs"));

/// Whether the embedded SPA is a real build. False means `apps/web/dist` was
/// missing when this crate was compiled and only the placeholder is embedded.
pub const SPA_EMBEDDED: bool = cfg!(embedded_spa);

/// A served file, from either source.
pub enum Asset {
    Embedded(&'static EmbeddedAsset),
    Disk { bytes: Vec<u8>, mime: &'static str, etag: String },
}

impl Asset {
    fn mime(&self) -> &'static str {
        match self {
            Asset::Embedded(asset) => asset.mime,
            Asset::Disk { mime, .. } => mime,
        }
    }

    fn etag(&self) -> &str {
        match self {
            Asset::Embedded(asset) => asset.etag,
            Asset::Disk { etag, .. } => etag,
        }
    }

    fn bytes(&self) -> &[u8] {
        match self {
            Asset::Embedded(asset) => asset.bytes,
            Asset::Disk { bytes, .. } => bytes,
        }
    }
}

/// The asset at `path`, or `None` when there is no such file.
///
/// A `--web-root` is read from disk and a `..` segment is refused rather than
/// normalised away, so a request can never escape the directory it was given.
pub fn asset(web_root: Option<&Path>, path: &str) -> Option<Asset> {
    let path = path.trim_start_matches('/');
    if path.is_empty() {
        return None;
    }
    match web_root {
        None => EMBEDDED.iter().find(|asset| asset.path == path).map(Asset::Embedded),
        Some(root) => {
            let mut target = root.to_path_buf();
            for component in Path::new(path).components() {
                match component {
                    Component::Normal(part) => target.push(part),
                    _ => return None,
                }
            }
            if !target.starts_with(root) {
                return None;
            }
            read_from_disk(&target)
        }
    }
}

/// The SPA entry document.
pub fn index(web_root: Option<&Path>) -> Option<Asset> {
    asset(web_root, "index.html")
}

fn read_from_disk(path: &Path) -> Option<Asset> {
    let metadata = std::fs::metadata(path).ok()?;
    if !metadata.is_file() {
        return None;
    }
    let bytes = std::fs::read(path).ok()?;
    Some(Asset::Disk {
        mime: mime_for(path),
        etag: etag_for(&metadata),
        bytes,
    })
}

/// Build the response for an asset, honouring `If-None-Match`.
pub fn into_response(asset: Asset, headers: &HeaderMap) -> Response {
    let etag = asset.etag().to_string();
    let revalidated = headers
        .get(header::IF_NONE_MATCH)
        .and_then(|value| value.to_str().ok())
        .is_some_and(|value| matches_etag(value, &etag));

    let mut response = if revalidated {
        let mut response = Response::new(axum::body::Body::empty());
        *response.status_mut() = StatusCode::NOT_MODIFIED;
        response
    } else {
        let mut response = Response::new(axum::body::Body::from(asset.bytes().to_vec()));
        if let Ok(value) = HeaderValue::from_str(asset.mime()) {
            response.headers_mut().insert(header::CONTENT_TYPE, value);
        }
        response
    };

    let out = response.headers_mut();
    if let Ok(value) = HeaderValue::from_str(&etag) {
        out.insert(header::ETAG, value);
    }
    // Always revalidate: the entry document must never go stale, and nothing
    // here is content-hashed in a way a browser could be trusted to keep.
    out.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-cache"));
    response
}

fn matches_etag(header_value: &str, etag: &str) -> bool {
    header_value
        .split(',')
        .any(|candidate| matches!(candidate.trim(), value if value == etag || value == "*"))
}

/// Modification time plus size: enough to revalidate a file served from disk.
fn etag_for(metadata: &std::fs::Metadata) -> String {
    use std::time::UNIX_EPOCH;
    let modified = metadata
        .modified()
        .ok()
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .map(|duration| duration.as_nanos())
        .unwrap_or(0);
    format!("\"{modified:x}-{:x}\"", metadata.len())
}

fn mime_for(path: &Path) -> &'static str {
    match path.extension().and_then(|extension| extension.to_str()) {
        Some("html") => "text/html; charset=utf-8",
        Some("js" | "mjs") => "text/javascript",
        Some("css") => "text/css",
        Some("json" | "map" | "webmanifest") => "application/json",
        Some("wasm") => "application/wasm",
        Some("svg") => "image/svg+xml",
        Some("png") => "image/png",
        Some("jpg" | "jpeg") => "image/jpeg",
        Some("ico") => "image/x-icon",
        Some("ttf") => "font/ttf",
        Some("otf") => "font/otf",
        Some("woff") => "font/woff",
        Some("woff2") => "font/woff2",
        Some("txt") => "text/plain; charset=utf-8",
        _ => "application/octet-stream",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_embedded_table_always_has_an_entry_document() {
        assert!(index(None).is_some(), "build.rs must always embed index.html");
    }

    #[test]
    fn an_embedded_asset_is_served_with_a_mime_type_and_an_etag() {
        let Some(asset) = index(None) else {
            panic!("no index.html embedded");
        };
        let response = into_response(asset, &HeaderMap::new());
        assert_eq!(response.status(), StatusCode::OK);
        assert!(response.headers().contains_key(header::CONTENT_TYPE));
        assert!(response.headers().contains_key(header::ETAG));
        assert_eq!(
            response.headers().get(header::CACHE_CONTROL).and_then(|v| v.to_str().ok()),
            Some("no-cache")
        );
    }

    #[test]
    fn a_matching_if_none_match_is_not_modified() {
        let Some(asset) = index(None) else {
            panic!("no index.html embedded");
        };
        let etag = asset.etag().to_string();
        let mut headers = HeaderMap::new();
        headers.insert(header::IF_NONE_MATCH, HeaderValue::from_str(&etag).expect("etag"));

        let response = into_response(asset, &headers);
        assert_eq!(response.status(), StatusCode::NOT_MODIFIED);
    }

    #[test]
    fn a_web_root_refuses_to_escape_its_directory() {
        let root = std::env::temp_dir().join(format!("zem-web-spa-{}", std::process::id()));
        std::fs::create_dir_all(root.join("assets")).expect("scratch dir");
        std::fs::write(root.join("index.html"), "<!doctype html>").expect("index");
        std::fs::write(root.join("secret.txt"), "do not serve me").expect("secret");

        assert!(asset(Some(&root), "/index.html").is_some());
        assert!(asset(Some(&root), "/assets").is_none(), "a directory is not an asset");
        for escape in ["/../secret.txt", "/assets/../../secret.txt", "/./secret.txt"] {
            assert!(asset(Some(&root), escape).is_none(), "{escape} must not resolve");
        }

        let _ = std::fs::remove_dir_all(&root);
    }
}
