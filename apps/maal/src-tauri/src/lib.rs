mod config;
mod git_commands;
mod run_cli;

use config::*;
use run_cli::run_maal_cli;
use tauri::Manager;

// Clipboard state for copy/cut/paste
// #[derive(Default)]
// struct ClipboardState {
//     paths: Vec<PathBuf>,
//     cut: bool,
// }

// #[tauri::command]
// fn home_dir() -> Result<String, String> {
//     dirs::home_dir()
//         .map(|p| p.to_string_lossy().to_string())
//         .ok_or_else(|| "Could not determine home directory".to_string())
// }

// #[tauri::command]
// fn list_directory(path: String) -> Result<Vec<serde_json::Value>, String> {
//     let dir = Path::new(&path);
//     if !dir.is_dir() {
//         return Err(format!("Not a directory: {}", path));
//     }
//
//     let mut entries = Vec::new();
//     for entry in std::fs::read_dir(dir).map_err(|e| e.to_string())? {
//         let entry = entry.map_err(|e| e.to_string())?;
//         let metadata = entry.metadata().map_err(|e| e.to_string())?;
//         let name = entry.file_name().to_string_lossy().to_string();
//
//         #[cfg(unix)]
//         let permissions = {
//             use std::os::unix::fs::PermissionsExt;
//             let mode = metadata.permissions().mode();
//             let file_type = if metadata.is_dir() {
//                 'd'
//             } else if metadata.file_type().is_symlink() {
//                 'l'
//             } else {
//                 '-'
//             };
//             let perms = [
//                 if mode & 0o400 != 0 { 'r' } else { '-' },
//                 if mode & 0o200 != 0 { 'w' } else { '-' },
//                 if mode & 0o100 != 0 { 'x' } else { '-' },
//                 if mode & 0o040 != 0 { 'r' } else { '-' },
//                 if mode & 0o020 != 0 { 'w' } else { '-' },
//                 if mode & 0o010 != 0 { 'x' } else { '-' },
//                 if mode & 0o004 != 0 { 'r' } else { '-' },
//                 if mode & 0o002 != 0 { 'w' } else { '-' },
//                 if mode & 0o001 != 0 { 'x' } else { '-' },
//             ];
//             format!("{}{}", file_type, perms.iter().collect::<String>())
//         };
//
//         #[cfg(not(unix))]
//         let permissions = String::new();
//
//         entries.push(serde_json::json!({
//             "name": name,
//             "path": entry.path().to_string_lossy(),
//             "is_dir": metadata.is_dir(),
//             "is_symlink": metadata.file_type().is_symlink(),
//             "size": metadata.len(),
//             "modified": metadata.modified()
//                 .ok()
//                 .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
//                 .map(|d| d.as_secs())
//                 .unwrap_or(0),
//             "permissions": permissions,
//         }));
//     }
//
//     Ok(entries)
// }

// #[tauri::command]
// fn open_path(path: String) -> Result<(), String> {
//     opener::open(&path).map_err(|e| e.to_string())
// }
//
// #[tauri::command]
// fn delete_entry(path: String) -> Result<(), String> {
//     let p = Path::new(&path);
//     if !p.exists() {
//         return Ok(());
//     }
//     if p.is_dir() {
//         std::fs::remove_dir_all(p).map_err(|e| e.to_string())
//     } else {
//         std::fs::remove_file(p).map_err(|e| e.to_string())
//     }
// }

// #[tauri::command]
// fn create_entry(path: String, is_dir: bool) -> Result<(), String> {
//     let p = Path::new(&path);
//     if is_dir {
//         std::fs::create_dir_all(p).map_err(|e| e.to_string())
//     } else {
//         if let Some(parent) = p.parent() {
//             std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
//         }
//         std::fs::write(p, "").map_err(|e| e.to_string())
//     }
// }

// #[tauri::command]
// fn rename_entry(old_path: String, new_path: String) -> Result<(), String> {
//     let old = Path::new(&old_path);
//     let new = Path::new(&new_path);
//     if !old.exists() {
//         return Err(format!("Source does not exist: {}", old_path));
//     }
//     if let Some(parent) = new.parent() {
//         std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
//     }
//     std::fs::rename(old, new).map_err(|e| e.to_string())
// }

// #[tauri::command]
// fn copy_to_clipboard(
//     paths: Vec<String>,
//     state: tauri::State<'_, std::sync::Mutex<ClipboardState>>,
// ) -> Result<(), String> {
//     let mut clip = state.lock().map_err(|e| e.to_string())?;
//     clip.paths = paths.into_iter().map(PathBuf::from).collect();
//     clip.cut = false;
//     Ok(())
// }

// #[tauri::command]
// fn cut_to_clipboard(
//     paths: Vec<String>,
//     state: tauri::State<'_, std::sync::Mutex<ClipboardState>>,
// ) -> Result<(), String> {
//     let mut clip = state.lock().map_err(|e| e.to_string())?;
//     clip.paths = paths.into_iter().map(PathBuf::from).collect();
//     clip.cut = true;
//     Ok(())
// }
//
// #[tauri::command]
// fn paste_clipboard(
//     dest_dir: String,
//     state: tauri::State<'_, std::sync::Mutex<ClipboardState>>,
// ) -> Result<String, String> {
//     let clip = state.lock().map_err(|e| e.to_string())?;
//     if clip.paths.is_empty() {
//         return Ok("Nothing to paste".to_string());
//     }
//
//     let dest = Path::new(&dest_dir);
//     let mut count = 0;
//     let mut errors = Vec::new();
//
//     for src in &clip.paths {
//         let file_name = src.file_name().unwrap_or_default();
//         let target = dest.join(file_name);
//
//         let result = if clip.cut {
//             if let Some(parent) = target.parent() {
//                 std::fs::create_dir_all(parent).ok();
//             }
//             std::fs::rename(src, &target)
//         } else {
//             if src.is_dir() {
//                 copy_dir_recursive(src, &target)
//             } else {
//                 if let Some(parent) = target.parent() {
//                     std::fs::create_dir_all(parent).ok();
//                 }
//                 std::fs::copy(src, &target).map(|_| ())
//             }
//         };
//
//         match result {
//             Ok(()) => count += 1,
//             Err(e) => errors.push(format!("{}: {}", src.display(), e)),
//         }
//     }
//
//     let msg = if errors.is_empty() {
//         format!(
//             "Pasted {} {}",
//             count,
//             if count == 1 { "item" } else { "items" }
//         )
//     } else {
//         format!(
//             "Pasted {} {}, {} failed",
//             count,
//             if count == 1 { "item" } else { "items" },
//             errors.len()
//         )
//     };
//
//     Ok(msg)
// }
//
// fn copy_dir_recursive(src: &Path, dest: &Path) -> std::io::Result<()> {
//     std::fs::create_dir_all(dest)?;
//     for entry in std::fs::read_dir(src)? {
//         let entry = entry?;
//         let src_path = entry.path();
//         let dest_path = dest.join(entry.file_name());
//         if src_path.is_dir() {
//             copy_dir_recursive(&src_path, &dest_path)?;
//         } else {
//             std::fs::copy(&src_path, &dest_path)?;
//         }
//     }
//     Ok(())
// }
//
// #[tauri::command]
// fn undo() -> Result<String, String> {
//     Ok("Undo not yet implemented".to_string())
// }

// struct PtyProxyState {
//     port: Option<u16>,
// }

// #[tauri::command]
// async fn start_pty_proxy(
//     state: tauri::State<'_, std::sync::Mutex<PtyProxyState>>,
// ) -> Result<u16, String> {
//     // Return existing port if already running
//     {
//         let s = state.lock().map_err(|e| e.to_string())?;
//         if let Some(port) = s.port {
//             return Ok(port);
//         }
//     }
//
//     let grpc_addr = std::env::var("MAAL_SERVER_ADDR")
//         .unwrap_or_else(|_| "http://127.0.0.1:50051".to_string());
//
//     let maal_bin = std::env::current_exe()
//         .ok()
//         .and_then(|p| p.parent().map(|d| d.join("maal-cli")))
//         .unwrap_or_else(|| "maal-cli".into());
//
//     // Spawn the process and read its stdout in a blocking task to avoid starving tokio
//     let port = tokio::task::spawn_blocking(move || -> Result<u16, String> {
//         let mut child = std::process::Command::new(&maal_bin)
//             .args(["serve-ws", "--server-addr", &grpc_addr, "--addr", "127.0.0.1:0"])
//             .stdout(std::process::Stdio::piped())
//             .stderr(std::process::Stdio::piped())
//             .spawn()
//             .map_err(|e| format!("Failed to spawn maal: {e}"))?;
//
//         let stdout = child.stdout.take().unwrap();
//         use std::io::{BufRead, BufReader};
//         let reader = BufReader::new(stdout);
//         let mut port = None;
//         for line in reader.lines() {
//             let line = line.map_err(|e| e.to_string())?;
//             if line.contains("listening on ws://") {
//                 if let Some(addr_start) = line.find("ws://") {
//                     let addr = &line[addr_start + 5..];
//                     if let Some(colon_pos) = addr.rfind(':') {
//                         port = addr[colon_pos + 1..].split_whitespace().next()
//                             .and_then(|p| p.parse::<u16>().ok());
//                     }
//                 }
//                 break;
//             }
//         }
//
//         let port = port.ok_or_else(|| "Failed to parse WebSocket port".to_string())?;
//         Ok(port)
//     })
//     .await
//     .map_err(|e| format!("Task failed: {e}"))??;
//
//     {
//         let mut s = state.lock().map_err(|e| e.to_string())?;
//         s.port = Some(port);
//     }
//
//     Ok(port)
// }

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_terminal_pane::init())
        .plugin(tauri_plugin_explorer_pane::init())
        // .manage(std::sync::Mutex::new(ClipboardState::default()))
        // .manage(std::sync::Mutex::new(PtyProxyState { port: None }))
        .invoke_handler(tauri::generate_handler![
            // git_commands::git_status,
            // git_commands::git_branch,
            // git_commands::git_root,
            // git_commands::git_init,
            // git_commands::git_commit,
            config_dir,
            read_config,
            write_config,
            // list_directory,
            // open_path,
            // delete_entry,
            // create_entry,
            // rename_entry,
            // copy_to_clipboard,
            // cut_to_clipboard,
            // paste_clipboard,
            // undo,
            run_maal_cli,
            // start_pty_proxy,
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

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
