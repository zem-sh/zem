mod config;
mod extension_install;
mod extensions;
mod file_ops;

use config::*;
use file_ops::*;
use tauri::Manager;

/// Reinstall the core pane extension from GitHub (invoked by the UI).
#[tauri::command(async)]
fn install_core_extension() -> Result<(), String> {
    extension_install::install()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Extensions are served by the host, not the zem server (addons only).
        .register_asynchronous_uri_scheme_protocol("zem-ext", |_ctx, request, responder| {
            extensions::serve(request, responder);
        })
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            config_dir,
            read_config,
            write_config,
            read_connections,
            install_core_extension,
            home_dir,
            list_directory,
            open_path,
            copy_to_clipboard,
            cut_to_clipboard,
            paste_clipboard,
            delete_entry,
            rename_entry,
            create_entry,
            copy_files_to_directory,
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
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
