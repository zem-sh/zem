//! Desktop-shell settings for the in-app Settings dialog.
//!
//! This is the UI counterpart of the tray menu: both drive the same
//! `autostart` and `tray` modules, so the two surfaces stay in sync. Settings
//! that are not owned by the OS or the server (tray visibility) are persisted
//! in `~/.config/zem/desktop.json`.
//!
//! The server itself is not here: starting, stopping and detecting it belong to
//! the host the window is served by, which answers `/host/server/*` and
//! `/host/detect`. Only the two OS shell-outs stay native.

use std::path::PathBuf;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

use crate::{autostart, tray};

const DESKTOP_CONFIG_FILE: &str = "desktop.json";
const SERVER_LOG_FILE: &str = "server.log";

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
        // Hiding/showing a standard window button makes AppKit re-lay the
        // titlebar out with its default button positions, discarding the
        // configured `trafficLightPosition` (wry applies that inset only when
        // the window is built and on the webview parent's draw, which a
        // titlebar layout change does not trigger). Put the buttons and titlebar
        // container back where the config asks for them.
        if let Some(position) = app
            .config()
            .app
            .windows
            .first()
            .and_then(|window| window.traffic_light_position.as_ref())
        {
            unsafe { inset_traffic_lights(ns_window, position.x, position.y) };
        }
    }
    #[cfg(not(target_os = "macos"))]
    let _ = (app, visible);
}

/// Re-apply the configured macOS traffic-light inset. Mirrors wry's
/// `inset_traffic_lights`, which is otherwise only run at window creation and
/// from the webview parent view's `drawRect:`.
#[cfg(target_os = "macos")]
unsafe fn inset_traffic_lights(ns_window: &objc2_app_kit::NSWindow, x: f64, y: f64) {
    use objc2_app_kit::{NSView, NSWindowButton};

    let Some(close) = ns_window.standardWindowButton(NSWindowButton::CloseButton) else {
        return;
    };
    let Some(miniaturize) = ns_window.standardWindowButton(NSWindowButton::MiniaturizeButton) else {
        return;
    };
    let zoom = ns_window.standardWindowButton(NSWindowButton::ZoomButton);
    let Some(title_bar_container_view) = close.superview().and_then(|view| view.superview()) else {
        return;
    };

    let close_rect = NSView::frame(&close);
    let title_bar_frame_height = close_rect.size.height + y;
    let mut title_bar_rect = NSView::frame(&title_bar_container_view);
    title_bar_rect.size.height = title_bar_frame_height;
    title_bar_rect.origin.y = ns_window.frame().size.height - title_bar_frame_height;
    title_bar_container_view.setFrame(title_bar_rect);

    let space_between = NSView::frame(&miniaturize).origin.x - close_rect.origin.x;
    let mut buttons = vec![close, miniaturize];
    if let Some(zoom) = zoom {
        buttons.push(zoom);
    }
    for (i, button) in buttons.into_iter().enumerate() {
        let mut rect = NSView::frame(&button);
        rect.origin.x = x + (i as f64 * space_between);
        button.setFrameOrigin(rect.origin);
    }
}

#[derive(Serialize)]
pub struct DesktopState {
    pub autostart: bool,
    pub tray_visible: bool,
    pub traffic_lights_visible: bool,
}

fn state(app: &AppHandle) -> DesktopState {
    let prefs = load_prefs();
    DesktopState {
        autostart: autostart::enabled(app),
        tray_visible: prefs.tray_visible,
        traffic_lights_visible: prefs.traffic_lights_visible,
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

/// Apply or clear the macOS window vibrancy backing.
///
/// The vibrancy view is only useful when the page actually uses a translucent
/// background. Leaving an `NSVisualEffectView` behind an opaque webview forces
/// WebKit to composite the whole window through an extra blur layer, which is
/// measurable on every terminal frame. The web client toggles this together
/// with its transparent-background setting, so the default stays off.
#[tauri::command]
pub fn set_transparent_background(app: AppHandle, enabled: bool) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        let app_for_main = app.clone();
        app.run_on_main_thread(move || {
            let Some(window) = app_for_main.get_webview_window("main") else {
                return;
            };
            use window_vibrancy::{apply_vibrancy, clear_vibrancy, NSVisualEffectMaterial};
            let result = if enabled {
                apply_vibrancy(
                    &window,
                    NSVisualEffectMaterial::FullScreenUI,
                    None,
                    Some(16.0),
                )
            } else {
                clear_vibrancy(&window).map(|_| ())
            };
            if let Err(error) = result {
                eprintln!("[zem] failed to update window vibrancy (enabled={enabled}): {error}");
            }
        })
        .map_err(|error| error.to_string())
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (app, enabled);
        Ok(())
    }
}

/// The shared data directory the server, the CLI and the host use.
fn data_dir() -> PathBuf {
    zem_web::connections::data_dir()
}

#[tauri::command]
pub fn open_server_log() -> Result<(), String> {
    opener::open(data_dir().join(SERVER_LOG_FILE)).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn open_server_dir() -> Result<(), String> {
    opener::open(data_dir()).map_err(|error| error.to_string())
}
