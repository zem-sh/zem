mod config;
mod file_ops;

use config::*;
use file_ops::*;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            config_dir,
            read_config,
            write_config,
            read_connections,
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
                let _ = window.eval(&format!(
                    "window.__zemConnections = JSON.parse('{}');",
                    escaped
                ));
            }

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
