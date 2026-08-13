use std::path::PathBuf;

pub fn config_path() -> PathBuf {
    dirs::home_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join(".config")
        .join("zem")
        .join("config.json")
}

#[tauri::command]
pub fn config_dir() -> Result<String, String> {
    let path = dirs::home_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join(".config")
        .join("zem");
    Ok(path.to_string_lossy().to_string())
}

#[tauri::command]
pub fn read_config() -> Result<String, String> {
    let path = config_path();
    if !path.exists() {
        return Ok(String::new());
    }
    std::fs::read_to_string(&path).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn write_config(data: String) -> Result<(), String> {
    let path = config_path();
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    std::fs::write(&path, &data).map_err(|e| e.to_string())
}

/// Read ~/.zem/connections.json (shared with CLI). Called by Tauri setup()
/// to inject `window.__zemConnections` before the React app mounts, and by
/// the `read_connections` command so the web client can re-sync on demand.
pub fn read_connections_json() -> String {
    let path = dirs::home_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join(".zem")
        .join("connections.json");
    if !path.exists() {
        return String::new();
    }
    std::fs::read_to_string(&path).unwrap_or_default()
}

#[tauri::command]
pub fn read_connections() -> Result<String, String> {
    Ok(read_connections_json())
}
