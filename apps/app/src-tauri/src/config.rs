//! Tauri commands over the shared config and connections files. The paths and
//! the file primitives live in `zem_web::config` / `zem_web::connections`, so
//! the desktop shell and the CLI read and write exactly the same files the same
//! way.

#[tauri::command]
pub fn config_dir() -> Result<String, String> {
    Ok(zem_web::config::config_dir().to_string_lossy().to_string())
}

#[tauri::command]
pub fn read_config() -> Result<String, String> {
    match zem_web::config::read(&zem_web::config::config_path()) {
        Ok(Some(contents)) => Ok(contents),
        // Never written yet: an empty config is the normal first-run answer.
        Ok(None) => Ok(String::new()),
        Err(error) => Err(error),
    }
}

#[tauri::command]
pub fn write_config(data: String) -> Result<(), String> {
    zem_web::config::write(&zem_web::config::config_path(), &data)
}

/// Read ~/.zem/connections.json (shared with CLI). Called by Tauri setup()
/// to inject `window.__zemConnections` before the React app mounts, and by
/// the `read_connections` command so the web client can re-sync on demand.
///
/// Deliberately lenient: this feeds a page-load injection, so a missing or
/// unreadable file is an empty list rather than a failed boot.
pub fn read_connections_json() -> String {
    zem_web::connections::read(&zem_web::connections::connections_path())
        .ok()
        .flatten()
        .unwrap_or_default()
}

#[tauri::command]
pub fn read_connections() -> Result<String, String> {
    Ok(read_connections_json())
}

/// Replace ~/.zem/connections.json with the web client's list. The body must
/// be the CLI's own schema — an object whose `servers` (when present) is an
/// array of objects with string `name` and `address` — so the CLI and the
/// server keep reading the same file. The write is atomic: readers never see
/// a half-written file.
#[tauri::command]
pub fn write_connections(data: String) -> Result<(), String> {
    zem_web::connections::write(&zem_web::connections::connections_path(), &data)
}
