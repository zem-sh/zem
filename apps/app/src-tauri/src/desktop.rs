//! Desktop-shell settings and server controls for the in-app Settings dialog.
//!
//! This is the UI counterpart of the tray menu: both drive the same
//! `autostart`, `server` and `tray` modules, so the two surfaces stay in sync.
//! Settings that are not owned by the OS or the server (tray visibility) are
//! persisted in `~/.config/zem/desktop.json`.

use std::path::PathBuf;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

use crate::{autostart, server, tray};

const DESKTOP_CONFIG_FILE: &str = "desktop.json";

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(default)]
pub struct DesktopPrefs {
    pub tray_visible: bool,
    pub traffic_lights_visible: bool,
}

impl Default for DesktopPrefs {
    fn default() -> Self {
        Self {
            tray_visible: true,
            traffic_lights_visible: true,
        }
    }
}

fn prefs_path() -> PathBuf {
    dirs::config_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join("zem")
        .join(DESKTOP_CONFIG_FILE)
}

fn load_prefs() -> DesktopPrefs {
    std::fs::read_to_string(prefs_path())
        .ok()
        .and_then(|raw| serde_json::from_str(&raw).ok())
        .unwrap_or_default()
}

fn save_prefs(prefs: &DesktopPrefs) -> Result<(), String> {
    let path = prefs_path();
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    }
    let data = serde_json::to_string_pretty(prefs).map_err(|error| error.to_string())?;
    std::fs::write(path, data).map_err(|error| error.to_string())
}

/// Whether the tray icon should be shown. The persisted preference is the
/// authority: the tray icon itself has no readable visibility on all platforms.
pub fn tray_visible() -> bool {
    load_prefs().tray_visible
}

/// Restore desktop-only preferences when the app starts.
pub fn apply_saved(app: &AppHandle) {
    let prefs = load_prefs();
    tray::set_visible(app, prefs.tray_visible);
    set_traffic_lights(app, prefs.traffic_lights_visible);
}

fn set_traffic_lights(app: &AppHandle, visible: bool) {
    #[cfg(target_os = "macos")]
    if let Some(window) = app.get_webview_window("main") {
        use objc2_app_kit::{NSWindow, NSWindowButton};
        let Ok(raw_window) = window.ns_window() else {
            return;
        };
        // Tauri owns this NSWindow and keeps it alive for the WebviewWindow's lifetime.
        let ns_window = unsafe { &*raw_window.cast::<NSWindow>() };
        for button in [
            NSWindowButton::CloseButton,
            NSWindowButton::MiniaturizeButton,
            NSWindowButton::ZoomButton,
        ] {
            if let Some(button) = ns_window.standardWindowButton(button) {
                button.setHidden(!visible);
            }
        }
    }
    #[cfg(not(target_os = "macos"))]
    let _ = (app, visible);
}

#[derive(Serialize)]
pub struct ServerState {
    pub running: bool,
    pub pid: Option<u32>,
    pub host: String,
    pub port: u16,
}

#[derive(Serialize)]
pub struct DesktopState {
    pub autostart: bool,
    pub tray_visible: bool,
    pub traffic_lights_visible: bool,
    pub server: ServerState,
}

fn server_state() -> ServerState {
    match server::status() {
        Some(status) => ServerState {
            running: true,
            pid: Some(status.pid),
            host: status.host,
            port: status.port,
        },
        None => ServerState {
            running: false,
            pid: None,
            host: server::DEFAULT_HOST.to_string(),
            port: server::DEFAULT_PORT,
        },
    }
}

fn state(app: &AppHandle) -> DesktopState {
    let prefs = load_prefs();
    DesktopState {
        autostart: autostart::enabled(app),
        tray_visible: prefs.tray_visible,
        traffic_lights_visible: prefs.traffic_lights_visible,
        server: server_state(),
    }
}

#[tauri::command]
pub fn desktop_settings(app: AppHandle) -> DesktopState {
    state(&app)
}

#[tauri::command]
pub fn set_autostart(app: AppHandle, enabled: bool) -> DesktopState {
    autostart::set(&app, enabled);
    tray::set_autostart_checked(&app, enabled);
    state(&app)
}

#[tauri::command]
pub fn set_tray_visible(app: AppHandle, visible: bool) -> Result<DesktopState, String> {
    tray::set_visible(&app, visible);
    let mut prefs = load_prefs();
    prefs.tray_visible = visible;
    save_prefs(&prefs)?;
    Ok(state(&app))
}

#[tauri::command]
pub fn set_traffic_lights_visible(app: AppHandle, visible: bool) -> Result<DesktopState, String> {
    let mut prefs = load_prefs();
    prefs.traffic_lights_visible = visible;
    save_prefs(&prefs)?;
    set_traffic_lights(&app, visible);
    Ok(state(&app))
}

// Server control can block (stop waits for a graceful shutdown), so these run
// off the main thread.
#[tauri::command(async)]
pub fn server_start() -> Result<ServerState, String> {
    // Nothing is bundled: without an installed `zem` there is nothing to
    // start, and that is an answer the UI shows, not a silent failure.
    #[cfg(target_os = "windows")]
    {
        let _ = server::start;
        Err("Local server control is not supported on Windows".to_string())
    }
    #[cfg(not(target_os = "windows"))]
    {
        if server_command_missing() {
            return Err("No zem server is installed on this machine".to_string());
        }
        server::start();
        Ok(server_state())
    }
}

/// Whether the `zem` binary can be resolved at all (no HTTP probing).
#[cfg(not(target_os = "windows"))]
fn server_command_missing() -> bool {
    zem_web::detect::resolve_binary(&zem_web::detect::DetectOptions::from_env()).is_none()
}

#[tauri::command(async)]
pub fn server_stop() -> ServerState {
    server::stop();
    server_state()
}

#[tauri::command(async)]
pub fn server_restart() -> ServerState {
    server::restart();
    server_state()
}

#[tauri::command]
pub fn open_server_log() -> Result<(), String> {
    opener::open(server::log_file()).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn open_server_dir() -> Result<(), String> {
    opener::open(server::data_dir()).map_err(|error| error.to_string())
}

/// What is on this machine (running / installed-but-stopped / absent). The
/// probe can block for up to two timeouts, so this runs off the main thread.
#[tauri::command(async)]
pub fn detect_local_server() -> zem_web::detect::LocalServer {
    zem_web::detect(&zem_web::detect::DetectOptions::from_env())
}
