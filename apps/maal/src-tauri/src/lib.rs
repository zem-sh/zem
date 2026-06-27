mod config;
mod pty_stream;
mod run_cli;

use config::*;
use pty_stream::*;
use run_cli::run_maal_cli;
use tauri::Emitter;
use tauri::Manager;

#[tauri::command]
async fn run_shell_command(command: String) -> Result<String, String> {
    let output = tokio::task::spawn_blocking(move || {
        std::process::Command::new("sh")
            .arg("-c")
            .arg(&command)
            .output()
    })
    .await
    .map_err(|e| format!("Task failed: {e}"))?
    .map_err(|e| format!("Failed to spawn shell: {e}"))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("Command failed: {stderr}"));
    }

    Ok(String::from_utf8_lossy(&output.stdout).to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_terminal_pane::init())
        .plugin(tauri_plugin_explorer_pane::init())
        .manage(PtyStreamState {
            streams: std::sync::Arc::new(tokio::sync::Mutex::new(std::collections::HashMap::new())),
        })
        .invoke_handler(tauri::generate_handler![
            config_dir,
            read_config,
            write_config,
            run_maal_cli,
            run_shell_command,
            stream_pty_init,
            stream_pty_input,
            stream_pty_resize,
            stream_pty_close,
        ])
        .setup(|app| {
            #[cfg(target_os = "macos")]
            {
                use window_vibrancy::{apply_vibrancy, NSVisualEffectMaterial};
                let window = app.get_webview_window("main").unwrap();
                apply_vibrancy(
                    &window,
                    NSVisualEffectMaterial::FullScreenUI,
                    None,
                    Some(16.0),
                )
                .expect("Failed to apply vibrancy");
            }

            let app_handle = app.handle().clone();
            if let Some(window) = app.get_webview_window("main") {
                let handle = app_handle.clone();
                window.on_window_event(move |event| {
                    if let tauri::WindowEvent::CloseRequested { .. } = event {
                        let state = handle.state::<PtyStreamState>();
                        let streams = state.streams.clone();
                        let handle_clone = handle.clone();
                        tokio::spawn(async move {
                            let mut s = streams.lock().await;
                            for (pane_id, _handle) in s.drain() {
                                let _ = handle_clone.emit(
                                    "pty-closed",
                                    serde_json::json!({
                                        "pane_id": pane_id,
                                    }),
                                );
                            }
                        });
                    }
                });
            }

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
