mod git_commands;

use std::path::PathBuf;
use tauri::Manager;

fn sessions_dir(app: &tauri::AppHandle) -> PathBuf {
    app.path()
        .app_data_dir()
        .unwrap_or_else(|_| PathBuf::from("."))
        .join("sessions")
}

#[tauri::command]
fn write_session_file(app: tauri::AppHandle, name: String, data: String) -> Result<(), String> {
    let dir = sessions_dir(&app);
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    std::fs::write(dir.join(format!("{}.json", name)), &data).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn read_session_file(app: tauri::AppHandle, name: String) -> Result<String, String> {
    let dir = sessions_dir(&app);
    let path = dir.join(format!("{}.json", name));
    std::fs::read_to_string(&path).map_err(|e| e.to_string())
}

#[tauri::command]
fn list_session_files(app: tauri::AppHandle) -> Result<Vec<String>, String> {
    let dir = sessions_dir(&app);
    if !dir.exists() {
        return Ok(Vec::new());
    }
    let mut names = Vec::new();
    for entry in std::fs::read_dir(&dir).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        if entry.path().extension().map_or(false, |ext| ext == "json") {
            if let Some(name) = entry.path().file_stem() {
                names.push(name.to_string_lossy().to_string());
            }
        }
    }
    Ok(names)
}

#[tauri::command]
fn delete_session_file(app: tauri::AppHandle, name: String) -> Result<(), String> {
    let dir = sessions_dir(&app);
    let path = dir.join(format!("{}.json", name));
    if path.exists() {
        std::fs::remove_file(&path).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_terminal_pane::init())
        .invoke_handler(tauri::generate_handler![
            git_commands::git_status,
            git_commands::git_branch,
            git_commands::git_root,
            git_commands::git_init,
            git_commands::git_commit,
            write_session_file,
            read_session_file,
            list_session_files,
            delete_session_file
        ])
        .setup(|_app| Ok(()))
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
