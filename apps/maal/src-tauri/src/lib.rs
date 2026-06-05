mod git_commands;

use notify::{RecommendedWatcher, RecursiveMode, Watcher};
use std::path::{Path, PathBuf};
use std::sync::mpsc;
use tauri::Emitter;
use tauri::Manager;

// Clipboard state for copy/cut/paste
#[derive(Default)]
struct ClipboardState {
    paths: Vec<PathBuf>,
    cut: bool,
}

struct ConfigWatcherState {
    _watcher: RecommendedWatcher,
}

#[tauri::command]
fn home_dir() -> Result<String, String> {
    dirs::home_dir()
        .map(|p| p.to_string_lossy().to_string())
        .ok_or_else(|| "Could not determine home directory".to_string())
}

#[tauri::command]
fn list_directory(path: String) -> Result<Vec<serde_json::Value>, String> {
    let dir = Path::new(&path);
    if !dir.is_dir() {
        return Err(format!("Not a directory: {}", path));
    }

    let mut entries = Vec::new();
    for entry in std::fs::read_dir(dir).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let metadata = entry.metadata().map_err(|e| e.to_string())?;
        let name = entry.file_name().to_string_lossy().to_string();

        #[cfg(unix)]
        let permissions = {
            use std::os::unix::fs::PermissionsExt;
            let mode = metadata.permissions().mode();
            let file_type = if metadata.is_dir() {
                'd'
            } else if metadata.file_type().is_symlink() {
                'l'
            } else {
                '-'
            };
            let perms = [
                if mode & 0o400 != 0 { 'r' } else { '-' },
                if mode & 0o200 != 0 { 'w' } else { '-' },
                if mode & 0o100 != 0 { 'x' } else { '-' },
                if mode & 0o040 != 0 { 'r' } else { '-' },
                if mode & 0o020 != 0 { 'w' } else { '-' },
                if mode & 0o010 != 0 { 'x' } else { '-' },
                if mode & 0o004 != 0 { 'r' } else { '-' },
                if mode & 0o002 != 0 { 'w' } else { '-' },
                if mode & 0o001 != 0 { 'x' } else { '-' },
            ];
            format!("{}{}", file_type, perms.iter().collect::<String>())
        };

        #[cfg(not(unix))]
        let permissions = String::new();

        entries.push(serde_json::json!({
            "name": name,
            "path": entry.path().to_string_lossy(),
            "is_dir": metadata.is_dir(),
            "is_symlink": metadata.file_type().is_symlink(),
            "size": metadata.len(),
            "modified": metadata.modified()
                .ok()
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|d| d.as_secs())
                .unwrap_or(0),
            "permissions": permissions,
        }));
    }

    Ok(entries)
}

#[tauri::command]
fn open_path(path: String) -> Result<(), String> {
    opener::open(&path).map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_entry(path: String) -> Result<(), String> {
    let p = Path::new(&path);
    if !p.exists() {
        return Ok(());
    }
    if p.is_dir() {
        std::fs::remove_dir_all(p).map_err(|e| e.to_string())
    } else {
        std::fs::remove_file(p).map_err(|e| e.to_string())
    }
}

#[tauri::command]
fn create_entry(path: String, is_dir: bool) -> Result<(), String> {
    let p = Path::new(&path);
    if is_dir {
        std::fs::create_dir_all(p).map_err(|e| e.to_string())
    } else {
        if let Some(parent) = p.parent() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        std::fs::write(p, "").map_err(|e| e.to_string())
    }
}

#[tauri::command]
fn rename_entry(old_path: String, new_path: String) -> Result<(), String> {
    let old = Path::new(&old_path);
    let new = Path::new(&new_path);
    if !old.exists() {
        return Err(format!("Source does not exist: {}", old_path));
    }
    if let Some(parent) = new.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    std::fs::rename(old, new).map_err(|e| e.to_string())
}

#[tauri::command]
fn copy_to_clipboard(
    paths: Vec<String>,
    state: tauri::State<'_, std::sync::Mutex<ClipboardState>>,
) -> Result<(), String> {
    let mut clip = state.lock().map_err(|e| e.to_string())?;
    clip.paths = paths.into_iter().map(PathBuf::from).collect();
    clip.cut = false;
    Ok(())
}

#[tauri::command]
fn cut_to_clipboard(
    paths: Vec<String>,
    state: tauri::State<'_, std::sync::Mutex<ClipboardState>>,
) -> Result<(), String> {
    let mut clip = state.lock().map_err(|e| e.to_string())?;
    clip.paths = paths.into_iter().map(PathBuf::from).collect();
    clip.cut = true;
    Ok(())
}

#[tauri::command]
fn paste_clipboard(
    dest_dir: String,
    state: tauri::State<'_, std::sync::Mutex<ClipboardState>>,
) -> Result<String, String> {
    let clip = state.lock().map_err(|e| e.to_string())?;
    if clip.paths.is_empty() {
        return Ok("Nothing to paste".to_string());
    }

    let dest = Path::new(&dest_dir);
    let mut count = 0;
    let mut errors = Vec::new();

    for src in &clip.paths {
        let file_name = src.file_name().unwrap_or_default();
        let target = dest.join(file_name);

        let result = if clip.cut {
            if let Some(parent) = target.parent() {
                std::fs::create_dir_all(parent).ok();
            }
            std::fs::rename(src, &target)
        } else {
            if src.is_dir() {
                copy_dir_recursive(src, &target)
            } else {
                if let Some(parent) = target.parent() {
                    std::fs::create_dir_all(parent).ok();
                }
                std::fs::copy(src, &target).map(|_| ())
            }
        };

        match result {
            Ok(()) => count += 1,
            Err(e) => errors.push(format!("{}: {}", src.display(), e)),
        }
    }

    let msg = if errors.is_empty() {
        format!(
            "Pasted {} {}",
            count,
            if count == 1 { "item" } else { "items" }
        )
    } else {
        format!(
            "Pasted {} {}, {} failed",
            count,
            if count == 1 { "item" } else { "items" },
            errors.len()
        )
    };

    Ok(msg)
}

fn copy_dir_recursive(src: &Path, dest: &Path) -> std::io::Result<()> {
    std::fs::create_dir_all(dest)?;
    for entry in std::fs::read_dir(src)? {
        let entry = entry?;
        let src_path = entry.path();
        let dest_path = dest.join(entry.file_name());
        if src_path.is_dir() {
            copy_dir_recursive(&src_path, &dest_path)?;
        } else {
            std::fs::copy(&src_path, &dest_path)?;
        }
    }
    Ok(())
}

#[tauri::command]
fn undo() -> Result<String, String> {
    // Simple undo - just return a message since we don't have a full undo stack yet
    Ok("Undo not yet implemented".to_string())
}

// ── Config (TOML) ────────────────────────────────────────────────────────────

fn config_path() -> PathBuf {
    dirs::home_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join(".config")
        .join("maal")
        .join("config.toml")
}

#[tauri::command]
fn config_dir() -> Result<String, String> {
    let path = dirs::home_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join(".config")
        .join("maal");
    Ok(path.to_string_lossy().to_string())
}

#[tauri::command]
fn read_config() -> Result<String, String> {
    let path = config_path();
    if !path.exists() {
        return Ok(String::new());
    }
    std::fs::read_to_string(&path).map_err(|e| e.to_string())
}

#[tauri::command]
fn write_config(data: String) -> Result<(), String> {
    let path = config_path();
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    std::fs::write(&path, &data).map_err(|e| e.to_string())
}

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
        .plugin(tauri_plugin_explorer_pane::init())
        .manage(std::sync::Mutex::new(ClipboardState::default()))
        .invoke_handler(tauri::generate_handler![
            git_commands::git_status,
            git_commands::git_branch,
            git_commands::git_root,
            git_commands::git_init,
            git_commands::git_commit,
            write_session_file,
            read_session_file,
            list_session_files,
            delete_session_file,
            config_dir,
            read_config,
            write_config,
            home_dir,
            list_directory,
            open_path,
            delete_entry,
            create_entry,
            rename_entry,
            copy_to_clipboard,
            cut_to_clipboard,
            paste_clipboard,
            undo,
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

            let config_path = config_path();
            let app_handle = app.handle().clone();

            let watch_dir = config_path.parent().unwrap_or(&config_path);
            std::fs::create_dir_all(watch_dir).ok();

            let (tx, rx) = mpsc::channel::<notify::Result<notify::Event>>();
            let mut watcher = RecommendedWatcher::new(tx, notify::Config::default())
                .expect("Failed to create file watcher");

            let _ = watcher.watch(watch_dir, RecursiveMode::NonRecursive);

            std::thread::spawn(move || {
                while rx.recv().is_ok() {
                    let _ = app_handle.emit("config-changed", ());
                }
            });

            app.manage(ConfigWatcherState { _watcher: watcher });

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
