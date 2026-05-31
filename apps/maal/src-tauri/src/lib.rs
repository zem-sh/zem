mod git_commands;

#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hello, {}! You've been greeted from Rust!", name)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_explorer_pane::init())
        .plugin(tauri_plugin_terminal_pane::init())
        .invoke_handler(tauri::generate_handler![
            greet,
            git_commands::git_status,
            git_commands::git_branch,
            git_commands::git_root,
            git_commands::git_init,
            git_commands::git_commit
        ])
        .setup(|_app| {
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
