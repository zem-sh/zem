//! Login autostart, delegated to Tauri's autostart plugin.

use tauri::{AppHandle, Wry};
use tauri_plugin_autostart::ManagerExt;

pub fn enabled(app: &AppHandle<Wry>) -> bool {
    app.autolaunch().is_enabled().unwrap_or(false)
}

pub fn set(app: &AppHandle<Wry>, enabled: bool) {
    let autolaunch = app.autolaunch();
    let result = if enabled {
        autolaunch.enable()
    } else {
        autolaunch.disable()
    };
    if let Err(error) = result {
        eprintln!("Failed to update launch at login: {error}");
    }
}
