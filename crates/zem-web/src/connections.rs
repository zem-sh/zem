//! `~/.zem/connections.json` — the server list shared with the CLI.
//!
//! The CLI owns the schema: an object whose `servers`, when present, is an
//! array of objects with string `name` and `address`. A write that does not
//! match is refused rather than normalised, so a client can never leave the
//! CLI with a file it cannot read.

use std::path::{Path, PathBuf};

use crate::home;

/// Directory under `$HOME` holding the server's data.
pub const DATA_DIR: &str = ".zem";
/// The server list inside [`DATA_DIR`].
pub const CONNECTIONS_FILE: &str = "connections.json";

/// `~/.zem`.
pub fn data_dir() -> PathBuf {
    home().join(DATA_DIR)
}

/// `~/.zem/connections.json`.
pub fn connections_path() -> PathBuf {
    data_dir().join(CONNECTIONS_FILE)
}

/// Read the server list. `Ok(None)` means no file has been written yet, which
/// is the normal state on a machine that has never run a server.
pub fn read(path: &Path) -> Result<Option<String>, String> {
    match std::fs::read_to_string(path) {
        Ok(contents) => Ok(Some(contents)),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error.to_string()),
    }
}

/// Replace the server list after checking it against the CLI's schema. The
/// write is atomic: a reader never sees a half-written file.
pub fn write(path: &Path, data: &str) -> Result<(), String> {
    let value: serde_json::Value =
        serde_json::from_str(data).map_err(|e| format!("not valid JSON: {e}"))?;
    if !value.is_object() {
        return Err("connections must be a JSON object".to_string());
    }
    if let Some(servers) = value.get("servers") {
        let Some(servers) = servers.as_array() else {
            return Err("servers must be an array".to_string());
        };
        for entry in servers {
            if !entry.is_object()
                || entry.get("name").and_then(|v| v.as_str()).is_none()
                || entry.get("address").and_then(|v| v.as_str()).is_none()
            {
                return Err("every server needs a string name and address".to_string());
            }
        }
    }

    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let temp = path.with_extension("json.tmp");
    std::fs::write(&temp, data).map_err(|e| e.to_string())?;
    std::fs::rename(&temp, path).map_err(|e| e.to_string())
}
