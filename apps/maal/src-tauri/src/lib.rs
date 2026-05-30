use std::sync::Mutex;
use tauri::Manager;
#[cfg(target_os = "macos")]
use window_vibrancy::{apply_vibrancy, NSVisualEffectMaterial};

mod fs_commands;
mod git_commands;
mod pty_server;

struct PtyPort(u16);

#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hello, {}! You've been greeted from Rust!", name)
}

#[tauri::command]
fn get_pty_port(state: tauri::State<'_, Mutex<PtyPort>>) -> u16 {
    state.lock().unwrap().0
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(Mutex::new(PtyPort(0)))
        .manage(fs_commands::ClipboardState::default())
        .manage(fs_commands::UndoState::default())
        .manage(fs_commands::UndoDir::default())
        .invoke_handler(tauri::generate_handler![
            greet,
            get_pty_port,
            fs_commands::list_directory,
            fs_commands::home_dir,
            fs_commands::create_entry,
            fs_commands::delete_entry,
            fs_commands::rename_entry,
            fs_commands::copy_to_clipboard,
            fs_commands::cut_to_clipboard,
            fs_commands::paste_clipboard,
            fs_commands::undo,
            git_commands::git_status,
            git_commands::git_branch,
            git_commands::git_root,
            git_commands::git_init,
            git_commands::git_commit
        ])
        .setup(|app| {
            let handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                match pty_server::start_pty_server().await {
                    Ok(port) => {
                        let state = handle.state::<Mutex<PtyPort>>();
                        *state.lock().unwrap() = PtyPort(port);
                        println!("PTY server started on port {}", port);
                    }
                    Err(e) => {
                        eprintln!("Failed to start PTY server: {}", e);
                    }
                }
            });
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
