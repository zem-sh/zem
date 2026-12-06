mod addons;
mod autostart;
mod config;
mod desktop;
mod drag;
mod extension_install;
mod extensions;
mod file_ops;
mod server;
mod secrets;
mod tray;

use config::*;
use file_ops::*;
use tauri::Manager;

/// Reinstall the core pane extension from GitHub (invoked by the UI).
#[tauri::command(async)]
fn install_core_extension() -> Result<extension_install::InstalledExtension, String> {
    extension_install::install_core()
}

/// Install (or update) an extension from a GitHub release, `owner/repo` with an
/// optional explicit tag. The extension id comes from the release's
/// `extension-manifest.toml`.
#[tauri::command(async)]
fn install_extension(
    source: String,
    tag: Option<String>,
) -> Result<extension_install::InstalledExtension, String> {
    extension_install::install_source(&source, tag.as_deref())
}

/// Remove an installed extension from `~/.zem/extensions`.
#[tauri::command(async)]
fn uninstall_extension(extension_id: String) -> Result<(), String> {
    extension_install::uninstall(&extension_id)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        // Extensions are served by the host, not the zem server (addons only).
        .register_asynchronous_uri_scheme_protocol("zem-ext", |_ctx, request, responder| {
            extensions::serve(request, responder);
        })
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        .invoke_handler(tauri::generate_handler![
            config_dir,
            read_config,
            write_config,
            read_connections,
            write_connections,
            secrets::secure_get,
            secrets::secure_put,
            secrets::secure_delete,
            desktop::desktop_settings,
            desktop::set_autostart,
            desktop::set_tray_visible,
            desktop::set_traffic_lights_visible,
            desktop::server_start,
            desktop::server_stop,
            desktop::server_restart,
            desktop::open_server_log,
            desktop::open_server_dir,
            desktop::detect_local_server,
            install_core_extension,
            install_extension,
            uninstall_extension,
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
            // Inject connections from ~/.zem/connections.json so the web app
            // (and CLI) share the same server list. The web app reads
            // `window.__zemConnections` on mount.
            let window = app.get_webview_window("main").unwrap();
            let connections_json = read_connections_json();
            if !connections_json.is_empty() {
                let escaped = connections_json.replace('\\', "\\\\").replace('\'', "\\'");
                let _ = window.eval(format!(
                    "window.__zemConnections = JSON.parse('{}');",
                    escaped
                ));
            }

            // Tell the web app where the host serves extension bundles from. In
            // dev the webview loads from the Vite dev server, whose extensions
            // gateway injects its own base URL, so only inject in release builds.
            if !cfg!(dev) {
                let _ = window.eval(format!(
                    "window.__zemExtensions = {{ baseUrl: '{}' }};",
                    extensions::base_url()
                ));
            }

            // Make sure the core pane extension (bundle + fonts) is present in
            // ~/.zem/extensions, the host-owned directory the web client loads
            // panes from. Best-effort: the app starts without it.
            extension_install::ensure_core_extension_installed();

            // The system tray owns the server controls (start/stop/restart,
            // logs, config, addon status) and keeps the app reachable once the
            // window is closed.
            tray::setup(app.handle())?;
            desktop::apply_saved(app.handle());
            drag::install(app.handle());

            #[cfg(target_os = "macos")]
            {
                use window_vibrancy::{apply_vibrancy, NSVisualEffectMaterial};
                apply_vibrancy(
                    &window,
                    NSVisualEffectMaterial::FullScreenUI,
                    None,
                    Some(16.0),
                )
                .expect("Failed to apply vibrancy");
            }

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
