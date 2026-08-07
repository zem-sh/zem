use std::path::Path;

use base64::Engine;
use serde_json::Value;
use zem_addon_sdk::{init, Addon, AddonContext, AddonError, Pane};

const MAX_FILE_SIZE: u64 = 64 * 1024 * 1024;

fn extension(path: &Path) -> String {
    path.extension()
        .and_then(|value| value.to_str())
        .unwrap_or("")
        .to_ascii_lowercase()
}

fn media_kind_and_mime(path: &Path) -> (&'static str, &'static str) {
    match extension(path).as_str() {
        "png" => ("image", "image/png"),
        "jpg" | "jpeg" => ("image", "image/jpeg"),
        "gif" => ("image", "image/gif"),
        "webp" => ("image", "image/webp"),
        "svg" => ("image", "image/svg+xml"),
        "bmp" => ("image", "image/bmp"),
        "avif" => ("image", "image/avif"),
        "mp3" => ("audio", "audio/mpeg"),
        "wav" => ("audio", "audio/wav"),
        "ogg" | "oga" => ("audio", "audio/ogg"),
        "m4a" => ("audio", "audio/mp4"),
        "aac" => ("audio", "audio/aac"),
        "flac" => ("audio", "audio/flac"),
        "webm" => ("audio", "audio/webm"),
        _ => ("code", "text/plain"),
    }
}

fn language(path: &Path) -> &'static str {
    match extension(path).as_str() {
        "ts" | "tsx" => "typescript",
        "js" | "jsx" | "mjs" | "cjs" => "javascript",
        "json" | "jsonc" => "json",
        "rs" => "rust",
        "py" => "python",
        "go" => "go",
        "java" => "java",
        "kt" => "kotlin",
        "c" | "h" => "c",
        "cpp" | "hpp" => "cpp",
        "cs" => "csharp",
        "css" | "scss" => "css",
        "html" | "htm" => "html",
        "xml" => "xml",
        "md" | "markdown" => "markdown",
        "toml" => "toml",
        "yaml" | "yml" => "yaml",
        "sh" | "bash" | "zsh" => "shell",
        "sql" => "sql",
        _ => "text",
    }
}

async fn open_file(payload: Value, cwd: String, ctx: AddonContext) -> Result<Value, AddonError> {
    let requested = payload
        .get("path")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|path| !path.is_empty())
        .ok_or_else(|| AddonError::invalid_payload("path is required"))?;

    let requested_path = Path::new(requested);
    let candidate = if requested_path.is_absolute() {
        requested_path.to_path_buf()
    } else if cwd.is_empty() {
        return Err(AddonError::invalid_payload(
            "relative paths require a pane working directory",
        ));
    } else {
        Path::new(&cwd).join(requested_path)
    };
    let path = std::fs::canonicalize(&candidate).map_err(|error| {
        AddonError::invalid_payload(format!("cannot resolve {}: {}", candidate.display(), error))
    })?;

    let user_uuid = payload
        .get("user_uuid")
        .and_then(Value::as_str)
        .unwrap_or("");
    ctx.validate_path_access(&path.to_string_lossy(), user_uuid)
        .await
        .map_err(|error| AddonError::permission_denied(error.to_string()))?;

    let metadata = std::fs::metadata(&path).map_err(|error| {
        AddonError::invalid_payload(format!("cannot stat {}: {}", path.display(), error))
    })?;
    if !metadata.is_file() {
        return Err(AddonError::invalid_payload(format!(
            "not a file: {}",
            path.display()
        )));
    }
    if metadata.len() > MAX_FILE_SIZE {
        return Err(AddonError::invalid_payload(format!(
            "file is too large to display (maximum {} MiB)",
            MAX_FILE_SIZE / (1024 * 1024)
        )));
    }

    let bytes = std::fs::read(&path).map_err(|error| {
        AddonError::internal(format!("cannot read {}: {}", path.display(), error))
    })?;
    let (kind, mime_type) = media_kind_and_mime(&path);
    let filename = path
        .file_name()
        .and_then(|value| value.to_str())
        .unwrap_or("Untitled")
        .to_string();

    if kind == "image" || kind == "audio" {
        return Ok(serde_json::json!({
            "kind": kind,
            "data": base64::engine::general_purpose::STANDARD.encode(bytes),
            "encoding": "base64",
            "mimeType": mime_type,
            "filename": filename,
            "language": language(&path),
            "title": filename,
            "source": path.to_string_lossy(),
            "editable": false,
        }));
    }

    let content = String::from_utf8(bytes).map_err(|_| {
        AddonError::invalid_payload(format!("unsupported binary file type: {}", path.display()))
    })?;
    Ok(serde_json::json!({
        "kind": "code",
        "data": content,
        "encoding": "utf8",
        "mimeType": mime_type,
        "filename": filename,
        "language": language(&path),
        "title": filename,
        "source": path.to_string_lossy(),
        "editable": true,
    }))
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let addon = Addon::new()
        .id("com.zem.viewer")
        .name("viewer")
        .version("1.0.0")
        .description("Frontend-rendered image, audio, raw data, and code viewer pane")
        .author("zem")
        .pane(
            Pane::new("viewer")
                .icon("nerd:file")
                .query("open_file", |request, context| {
                    let payload = request.payload.clone();
                    let cwd = request.cwd.to_string();
                    let context = context.clone();
                    async move { open_file(payload, cwd, context).await }
                }),
        );

    init(addon).await
}
