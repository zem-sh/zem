mod config;
mod file_ops;
mod pty_stream;
mod run_cli;

use config::*;
use file_ops::*;
use pty_stream::*;
use run_cli::run_maal_cli;
use tauri::Emitter;
use tauri::Manager;
use std::sync::atomic::{AtomicBool, Ordering};

use maal_common::client::GrpcClient;

static EVENTS_WATCHING: AtomicBool = AtomicBool::new(false);

#[tauri::command]
async fn watch_events(app: tauri::AppHandle) -> Result<(), String> {
    if EVENTS_WATCHING.swap(true, Ordering::SeqCst) {
        return Ok(());
    }

    let grpc_addr = "http://127.0.0.1:50051".to_string();
    let user_uuid = "00000000-0000-0000-0000-000000000000".to_string();
    let app_handle = app.clone();

    tokio::spawn(async move {
        let mut client = None;

        loop {
            if client.is_none() {
                match GrpcClient::connect(&grpc_addr, &user_uuid).await {
                    Ok(c) => {
                        eprintln!("[events-watcher] connected to gRPC");
                        client = Some(c);
                    }
                    Err(e) => {
                        eprintln!("[events-watcher] connect failed: {e}");
                        tokio::time::sleep(std::time::Duration::from_secs(3)).await;
                        continue;
                    }
                }
            }

            let watch_result = {
                let inner = match client.as_mut().unwrap().inner_mut() {
                    Ok(c) => c,
                    Err(_) => {
                        client = None;
                        continue;
                    }
                };

                inner.watch_events(maal_common::proto::WatchEventsRequest {}).await
            };

            let mut stream = match watch_result {
                Ok(resp) => {
                    eprintln!("[events-watcher] subscribed to events");
                    resp.into_inner()
                }
                Err(e) => {
                    eprintln!("[events-watcher] subscribe failed: {e}");
                    client = None;
                    tokio::time::sleep(std::time::Duration::from_secs(3)).await;
                    continue;
                }
            };

            while let Ok(Some(msg)) = stream.message().await {
                if let Some(event) = msg.event {
                    eprintln!("[events-watcher] emitting: {}", event.event_type);
                    let _ = app_handle.emit(&event.event_type, serde_json::json!({
                        "event_type": event.event_type,
                        "payload": event.payload,
                        "timestamp": event.timestamp,
                    }));
                }
            }

            eprintln!("[events-watcher] stream ended, reconnecting...");
            tokio::time::sleep(std::time::Duration::from_millis(100)).await;
        }
    });

    Ok(())
}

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
        .plugin(tauri_plugin_dialog::init())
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
            watch_events,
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
