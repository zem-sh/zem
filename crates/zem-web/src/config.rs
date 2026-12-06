//! `~/.config/zem/config.json` — the settings file every client surface shares.
//!
//! The desktop shell and the CLI read and write the same file, so the path and
//! the two file primitives live here rather than in either host.

use std::path::{Path, PathBuf};

use crate::home;

/// `~/.config/zem`.
pub fn config_dir() -> PathBuf {
    home().join(".config").join("zem")
}

/// `~/.config/zem/config.json`.
pub fn config_path() -> PathBuf {
    config_dir().join("config.json")
}

/// Read a settings file. `Ok(None)` means it has not been written yet, which
/// is a normal state rather than a failure; anything else is an error.
pub fn read(path: &Path) -> Result<Option<String>, String> {
    match std::fs::read_to_string(path) {
        Ok(contents) => Ok(Some(contents)),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error.to_string()),
    }
}

/// Replace a settings file, creating its directory when needed.
pub fn write(path: &Path, data: &str) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    }
    std::fs::write(path, data).map_err(|error| error.to_string())
}
