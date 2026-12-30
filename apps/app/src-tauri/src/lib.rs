//! The desktop shell: a window, a tray, and the OS capabilities a webview
//! cannot reach.
//!
//! Everything a client needs from this machine — the app itself, the pane
//! bundles, config, connections, server control, extension install — is served
//! by the in-process `zem-web` host (see [`host`]), and the webview loads from
//! there. The commands below are the native remainder: window chrome, the
//! tray, file dialogs, the clipboard and drag.

mod addons;
mod autostart;
mod desktop;
mod drag;
mod edit_commands;
mod extension_install;
mod file_ops;
mod host;
mod native_pane;
mod tray;

use file_ops::*;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        .invoke_handler(tauri::generate_handler![
            desktop::desktop_settings,
            desktop::set_autostart,
            desktop::set_tray_visible,
            desktop::set_traffic_lights_visible,
            desktop::set_transparent_background,
            desktop::open_server_log,
            desktop::open_server_dir,
            browser_open_external,
            native_pane::browser_open_native,
            native_pane::browser_move_native,
            native_pane::browser_close_native,
            home_dir,
            read_text_file,
            list_directory,
            open_path,
            copy_to_clipboard,
            set_clipboard_text,
            save_file,
            cut_to_clipboard,
            paste_clipboard,
            delete_entry,
            rename_entry,
            create_entry,
            copy_files_to_directory,
            drag::capture_drag,
        ])
        .setup(|app| {
            // The host has to be listening before the window exists: the window
            // loads its address, and an origin that is not there yet would show
            // the webview's error page instead of the app.
            let address = host::start()?;
            let url: tauri::Url = address.parse()?;

            // The window is a template in tauri.conf.json with `create: false`,
            // so all of its styling stays in configuration while the address —
            // an ephemeral port — is only known here.
            let mut config = app
                .config()
                .app
                .windows
                .first()
                .cloned()
                .ok_or("tauri.conf.json has no window to build")?;
            config.url = tauri::WebviewUrl::External(url);
            let _window = tauri::WebviewWindowBuilder::from_config(app.handle(), &config)?.build()?;

            // Restore the macOS Edit shortcuts (Cmd+C/V/X/A) in the webviews:
            // tauri's `unstable` feature puts them on wry's child-webview path,
            // where tao's view swallows WebKit's edit-command probe.
            edit_commands::install();

            // Make sure the core pane extension (bundle + fonts) is present in
            // ~/.zem/extensions, the host-owned directory the app loads panes
            // from. Best-effort: the app starts without it.
            extension_install::ensure_core_extension_installed();

            // The system tray owns the server controls (start/stop/restart,
            // logs, config, addon status) and keeps the app reachable once the
            // window is closed.
            tray::setup(app.handle())?;
            desktop::apply_saved(app.handle());
            drag::install(app.handle());

            // Vibrancy is only applied once the web client reports that its
            // transparent-background setting is on (see
            // `desktop::set_transparent_background`). An opaque page does not
            // need an NSVisualEffectView behind it, and keeping one forces an
            // unnecessary full-window compositing pass in WKWebView.

            Ok(())
        })
        .on_window_event(|window, event| {
            // Closing the window keeps the tray alive instead of quitting; the
            // tray's "Quit Zem" item exits the app. With the tray icon hidden
            // there is no way back to a hidden window, so close for real.
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if desktop::tray_visible() {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    app.run(|app, event| {
        // Reopening the app (Dock icon) reveals the hidden main window.
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Reopen { .. } = event {
            tray::show_window(app);
        }
    });
}
