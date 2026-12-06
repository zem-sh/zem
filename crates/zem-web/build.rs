//! Stage the built SPA for embedding.
//!
//! `apps/web/dist` is a build artifact and is gitignored, so it may not exist
//! when this crate is compiled — a clean checkout, or a Rust-only CI job. Rather
//! than fail the build, a placeholder is embedded and the binary says so at
//! startup; `--web-root` serves a real build from disk instead.

use std::fs;
use std::path::{Path, PathBuf};

const PLACEHOLDER: &str = r#"<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Zem</title></head>
<body style="font:16px/1.5 system-ui;max-width:40rem;margin:4rem auto;padding:0 1rem">
<h1>Zem web was built without its front end</h1>
<p>This binary was compiled without <code>apps/web/dist</code>.</p>
<p>Either build the web app and rebuild, or point this binary at a build:</p>
<pre>zem-web --web-root /path/to/apps/web/dist</pre>
</body></html>
"#;

fn main() {
    let manifest = PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").expect("CARGO_MANIFEST_DIR"));
    let out = PathBuf::from(std::env::var("OUT_DIR").expect("OUT_DIR"));
    let dist = manifest.join("../../apps/web/dist");
    println!("cargo:rerun-if-changed={}", dist.display());

    let real = dist.join("index.html").is_file();
    println!("cargo:rustc-check-cfg=cfg(embedded_spa)");
    if real {
        println!("cargo:rustc-cfg=embedded_spa");
    }

    let mut assets: Vec<(String, PathBuf)> = Vec::new();
    if real {
        collect(&dist, &dist, &mut assets);
    } else {
        let placeholder = out.join("placeholder-index.html");
        fs::write(&placeholder, PLACEHOLDER).expect("write the placeholder page");
        assets.push(("index.html".to_string(), placeholder));
    }
    assets.sort();

    let mut generated = String::from("pub static EMBEDDED: &[EmbeddedAsset] = &[\n");
    for (path, file) in &assets {
        let bytes = fs::read(file).expect("read an asset");
        let mime = mime_for(path);
        let etag = etag_for(&bytes);
        let file = file.to_string_lossy().to_string();
        generated.push_str(&format!(
            "    EmbeddedAsset {{ path: {path:?}, mime: {mime:?}, etag: {etag:?}, bytes: include_bytes!({file:?}) }},\n"
        ));
    }
    generated.push_str("];\n");
    fs::write(out.join("assets.rs"), generated).expect("write assets.rs");
}

/// Every file under `dir`, as a `/`-separated path relative to `root`.
///
/// Dotfiles are skipped: `.DS_Store` and friends are not part of the app.
fn collect(root: &Path, dir: &Path, out: &mut Vec<(String, PathBuf)>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let Some(name) = path.file_name().and_then(|name| name.to_str()) else {
            continue;
        };
        if name.starts_with('.') {
            continue;
        }
        if path.is_dir() {
            collect(root, &path, out);
        } else if path.is_file() {
            let relative = path.strip_prefix(root).expect("path is under root");
            out.push((relative.to_string_lossy().replace('\\', "/"), path));
        }
    }
}

/// Content type for a webview to load the file as what it is.
fn mime_for(path: &str) -> &'static str {
    match path.rsplit_once('.').map(|(_, extension)| extension) {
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

/// FNV-1a over the bytes plus the length: enough to revalidate an asset whose
/// content cannot change without a rebuild.
fn etag_for(bytes: &[u8]) -> String {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for byte in bytes {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    format!("\"{hash:x}-{:x}\"", bytes.len())
}
