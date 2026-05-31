use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::UNIX_EPOCH;
use tauri::Manager;

#[derive(Serialize)]
pub struct FileEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub is_symlink: bool,
    pub size: u64,
    pub modified: u64,
}

// ── Clipboard ──────────────────────────────────────────

#[derive(Clone, Serialize, Deserialize)]
pub struct Clipboard {
    pub paths: Vec<String>,
    pub cut: bool,
}

pub struct ClipboardState(pub Mutex<Option<Clipboard>>);

impl Default for ClipboardState {
    fn default() -> Self {
        Self(Mutex::new(None))
    }
}

// ── Undo ───────────────────────────────────────────────

#[derive(Clone, Serialize, Deserialize)]
pub enum UndoEntry {
    Created { path: String },
    Renamed { from: String, to: String },
    PastedCopy { dests: Vec<String> },
    PastedCut { pairs: Vec<(String, String)> },
    Deleted { pairs: Vec<(String, String)> },
}

pub struct UndoState(pub Mutex<Vec<UndoEntry>>);

impl Default for UndoState {
    fn default() -> Self {
        Self(Mutex::new(Vec::new()))
    }
}

pub struct UndoDir(pub Mutex<String>);

impl Default for UndoDir {
    fn default() -> Self {
        let dir = std::env::temp_dir().join(format!("maal_undo_{}", std::process::id()));
        let _ = fs::create_dir_all(&dir);
        Self(Mutex::new(dir.to_string_lossy().to_string()))
    }
}

// ── Helpers ────────────────────────────────────────────

fn copy_recursive(src: &Path, dst: &Path) -> Result<(), String> {
    if src.is_dir() {
        fs::create_dir_all(dst).map_err(|e| format!("Failed to create dir: {}", e))?;
        for entry in fs::read_dir(src).map_err(|e| format!("Failed to read dir: {}", e))? {
            let entry = entry.map_err(|e| format!("Failed to read entry: {}", e))?;
            let file_type = entry.file_type().map_err(|e| format!("Failed to get type: {}", e))?;
            if file_type.is_dir() {
                copy_recursive(&entry.path(), &dst.join(entry.file_name()))?;
            } else {
                fs::copy(entry.path(), dst.join(entry.file_name()))
                    .map_err(|e| format!("Failed to copy file: {}", e))?;
            }
        }
        Ok(())
    } else {
        fs::copy(src, dst).map_err(|e| format!("Failed to copy file: {}", e))?;
        Ok(())
    }
}

fn unique_copy_name(dst_dir: &Path, name: &str) -> PathBuf {
    let mut dst = dst_dir.join(name);
    if !dst.exists() {
        return dst;
    }
    let stem = Path::new(name).file_stem().unwrap_or_default().to_string_lossy().to_string();
    let ext = Path::new(name).extension().map(|e| format!(".{}", e.to_string_lossy())).unwrap_or_default();
    for i in 1.. {
        dst = dst_dir.join(format!("{}_{}{}", stem, i, ext));
        if !dst.exists() {
            return dst;
        }
    }
    dst
}

// ── Directory listing ──────────────────────────────────

#[tauri::command]
fn list_directory(path: String) -> Result<Vec<FileEntry>, String> {
    let p = Path::new(&path);
    if !p.is_dir() {
        return Err("Not a directory".to_string());
    }

    let mut entries = Vec::new();
    let read_dir = fs::read_dir(p).map_err(|e| format!("Failed to read directory: {}", e))?;

    for entry in read_dir {
        let entry = entry.map_err(|e| format!("Failed to read entry: {}", e))?;
        let metadata = entry.metadata().map_err(|e| format!("Failed to read metadata: {}", e))?;
        let modified = metadata
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_secs())
            .unwrap_or(0);

        let file_name = entry.file_name().to_string_lossy().to_string();

        entries.push(FileEntry {
            name: file_name,
            path: entry.path().to_string_lossy().to_string(),
            is_dir: metadata.is_dir(),
            is_symlink: metadata.is_symlink(),
            size: metadata.len(),
            modified,
        });
    }

    entries.sort_by(|a, b| {
        if a.is_dir != b.is_dir {
            b.is_dir.cmp(&a.is_dir)
        } else {
            a.name.to_lowercase().cmp(&b.name.to_lowercase())
        }
    });

    Ok(entries)
}

#[tauri::command]
fn home_dir() -> Result<String, String> {
    std::env::var("HOME").map_err(|_| "Could not determine home directory".to_string())
}

#[tauri::command]
fn open_path(path: String) -> Result<(), String> {
    opener::open(path).map_err(|e| format!("Failed to open path: {}", e))
}

// ── Clipboard operations ───────────────────────────────

#[tauri::command]
fn copy_to_clipboard(state: tauri::State<'_, ClipboardState>, paths: Vec<String>) -> Result<(), String> {
    let mut clip = state.0.lock().map_err(|e| e.to_string())?;
    *clip = Some(Clipboard { paths, cut: false });
    Ok(())
}

#[tauri::command]
fn cut_to_clipboard(state: tauri::State<'_, ClipboardState>, paths: Vec<String>) -> Result<(), String> {
    let mut clip = state.0.lock().map_err(|e| e.to_string())?;
    *clip = Some(Clipboard { paths, cut: true });
    Ok(())
}

#[tauri::command]
fn paste_clipboard(
    clip_state: tauri::State<'_, ClipboardState>,
    undo_state: tauri::State<'_, UndoState>,
    dest_dir: String,
) -> Result<String, String> {
    let (paths, cut) = {
        let guard = clip_state.0.lock().map_err(|e| e.to_string())?;
        let clip = guard.as_ref().ok_or_else(|| "Clipboard is empty".to_string())?;
        (clip.paths.clone(), clip.cut)
    };

    let dest = Path::new(&dest_dir);
    let mut undo_entry = if cut {
        UndoEntry::PastedCut { pairs: Vec::new() }
    } else {
        UndoEntry::PastedCopy { dests: Vec::new() }
    };

    let mut count = 0u32;
    for src_path in &paths {
        let src = Path::new(src_path);
        let name = src.file_name().ok_or_else(|| "Invalid path".to_string())?.to_string_lossy().to_string();
        let dst = unique_copy_name(dest, &name);

        if cut {
            let dst_str = dst.to_string_lossy().to_string();
            fs::rename(src, &dst).map_err(|e| format!("Failed to move: {}", e))?;
            if let UndoEntry::PastedCut { ref mut pairs } = &mut undo_entry {
                pairs.push((src_path.clone(), dst_str));
            }
        } else {
            copy_recursive(src, &dst)?;
            if let UndoEntry::PastedCopy { ref mut dests } = &mut undo_entry {
                dests.push(dst.to_string_lossy().to_string());
            }
        }
        count += 1;
    }

    let mut stack = undo_state.0.lock().map_err(|e| e.to_string())?;
    stack.push(undo_entry);

    if cut {
        let mut clip = clip_state.0.lock().map_err(|e| e.to_string())?;
        *clip = None;
    }

    let action = if cut { "Moved" } else { "Pasted" };
    let item_label = if count == 1 { "item" } else { "items" };
    Ok(format!("{} {} {}", action, count, item_label))
}

// ── File operations with undo ──────────────────────────

#[tauri::command]
fn create_entry(
    undo_state: tauri::State<'_, UndoState>,
    path: String,
    is_dir: bool,
) -> Result<(), String> {
    let p = Path::new(&path);
    if is_dir {
        fs::create_dir_all(p).map_err(|e| format!("Failed to create directory: {}", e))?;
    } else {
        if let Some(parent) = p.parent() {
            if !parent.exists() {
                fs::create_dir_all(parent).map_err(|e| format!("Failed to create parent: {}", e))?;
            }
        }
        fs::File::create(p).map_err(|e| format!("Failed to create file: {}", e))?;
    }
    let mut stack = undo_state.0.lock().map_err(|e| e.to_string())?;
    stack.push(UndoEntry::Created { path });
    Ok(())
}

#[tauri::command]
fn delete_entry(
    undo_state: tauri::State<'_, UndoState>,
    undo_dir: tauri::State<'_, UndoDir>,
    path: String,
) -> Result<(), String> {
    let p = Path::new(&path);
    if !p.exists() {
        return Err("Path does not exist".to_string());
    }

    let undo_base = Path::new(&*undo_dir.0.lock().map_err(|e| e.to_string())?).to_path_buf();
    let backup_dir = undo_base.join("files");
    fs::create_dir_all(&backup_dir).map_err(|e| format!("Failed to create backup dir: {}", e))?;

    fn backup_path(src: &Path, backup_dir: &Path, counter: &mut u64) -> PathBuf {
        let name = src.file_name().unwrap_or_default();
        let backup = backup_dir.join(format!("{}_{}", *counter, name.to_string_lossy()));
        *counter += 1;
        backup
    }

    let mut counter = 0u64;
    let mut pairs = Vec::new();

    if p.is_dir() {
        let backup = backup_path(p, &backup_dir, &mut counter);
        copy_recursive(p, &backup)?;
        fs::remove_dir_all(p).map_err(|e| format!("Failed to delete directory: {}", e))?;
        pairs.push((path, backup.to_string_lossy().to_string()));
    } else {
        let backup = backup_path(p, &backup_dir, &mut counter);
        fs::copy(p, &backup).map_err(|e| format!("Failed to backup file: {}", e))?;
        fs::remove_file(p).map_err(|e| format!("Failed to delete file: {}", e))?;
        pairs.push((path, backup.to_string_lossy().to_string()));
    }

    let mut stack = undo_state.0.lock().map_err(|e| e.to_string())?;
    stack.push(UndoEntry::Deleted { pairs });
    Ok(())
}

#[tauri::command]
fn rename_entry(
    undo_state: tauri::State<'_, UndoState>,
    old_path: String,
    new_path: String,
) -> Result<(), String> {
    fs::rename(&old_path, &new_path).map_err(|e| format!("Failed to rename: {}", e))?;
    let mut stack = undo_state.0.lock().map_err(|e| e.to_string())?;
    stack.push(UndoEntry::Renamed { from: old_path, to: new_path });
    Ok(())
}

// ── Undo ───────────────────────────────────────────────

#[tauri::command]
fn undo(
    undo_state: tauri::State<'_, UndoState>,
) -> Result<String, String> {
    let mut stack = undo_state.0.lock().map_err(|e| e.to_string())?;
    let entry = stack.pop().ok_or_else(|| "Nothing to undo".to_string())?;
    drop(stack);

    match entry {
        UndoEntry::Created { path } => {
            let p = Path::new(&path);
            if p.is_dir() {
                fs::remove_dir_all(p).map_err(|e| format!("Failed to remove: {}", e))?;
            } else {
                fs::remove_file(p).map_err(|e| format!("Failed to remove: {}", e))?;
            }
            Ok("Undid create".to_string())
        }
        UndoEntry::Renamed { from, to } => {
            fs::rename(&to, &from).map_err(|e| format!("Failed to rename back: {}", e))?;
            Ok("Undid rename".to_string())
        }
        UndoEntry::PastedCopy { dests } => {
            let n = dests.len();
            for d in &dests {
                let p = Path::new(d);
                if p.is_dir() {
                    let _ = fs::remove_dir_all(p);
                } else {
                    let _ = fs::remove_file(p);
                }
            }
            let item_label = if n == 1 { "item" } else { "items" };
            Ok(format!("Undid paste (removed {} {})", n, item_label))
        }
        UndoEntry::PastedCut { pairs } => {
            let n = pairs.len();
            for (src, dst) in &pairs {
                let _ = fs::rename(dst, src);
            }
            let item_label = if n == 1 { "item" } else { "items" };
            Ok(format!("Undid move (restored {} {})", n, item_label))
        }
        UndoEntry::Deleted { pairs } => {
            let n = pairs.len();
            for (original, backup) in &pairs {
                let backup_path = Path::new(backup);
                let orig_path = Path::new(original);
                if let Some(parent) = orig_path.parent() {
                    let _ = fs::create_dir_all(parent);
                }
                let _ = fs::rename(backup_path, orig_path);
            }
            let item_label = if n == 1 { "item" } else { "items" };
            Ok(format!("Undid delete (restored {} {})", n, item_label))
        }
    }
}

// ── Plugin registration ────────────────────────────────

pub fn init<R: tauri::Runtime>() -> tauri::plugin::TauriPlugin<R> {
    tauri::plugin::Builder::new("explorer-pane")
        .invoke_handler(tauri::generate_handler![
            list_directory,
            home_dir,
            open_path,
            copy_to_clipboard,
            cut_to_clipboard,
            paste_clipboard,
            create_entry,
            delete_entry,
            rename_entry,
            undo,
        ])
        .setup(|app, _config| {
            app.manage(ClipboardState::default());
            app.manage(UndoState::default());
            app.manage(UndoDir::default());
            Ok(())
        })
        .build()
}
