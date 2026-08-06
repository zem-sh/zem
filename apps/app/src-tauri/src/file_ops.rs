use std::path::Path;
use tauri::command;

#[command]
pub fn home_dir() -> Result<String, String> {
    dirs::home_dir()
        .map(|p| p.to_string_lossy().to_string())
        .ok_or_else(|| "Could not determine home directory".to_string())
}

#[command]
pub fn list_directory(path: String) -> Result<Vec<serde_json::Value>, String> {
    let dir = Path::new(&path);
    if !dir.is_dir() {
        return Err(format!("Not a directory: {}", path));
    }

    let mut entries = Vec::new();
    for entry in std::fs::read_dir(dir).map_err(|e| format!("Failed to read directory: {e}"))? {
        let entry = entry.map_err(|e| format!("Failed to read entry: {e}"))?;
        let metadata = entry
            .metadata()
            .map_err(|e| format!("Failed to get metadata: {e}"))?;
        let name = entry.file_name().to_string_lossy().to_string();
        let full_path = entry.path().to_string_lossy().to_string();

        entries.push(serde_json::json!({
            "name": name,
            "path": full_path,
            "isDir": metadata.is_dir(),
            "size": metadata.len(),
            "modified": metadata.modified()
                .ok()
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|d| d.as_secs())
                .unwrap_or(0),
        }));
    }

    entries.sort_by(|a, b| {
        let a_dir = a["isDir"].as_bool().unwrap_or(false);
        let b_dir = b["isDir"].as_bool().unwrap_or(false);
        b_dir
            .cmp(&a_dir)
            .then_with(|| a["name"].as_str().cmp(&b["name"].as_str()))
    });

    Ok(entries)
}

#[command]
pub fn open_path(path: String) -> Result<(), String> {
    opener::open(&path).map_err(|e| format!("Failed to open: {e}"))
}

#[command]
pub fn copy_to_clipboard(paths: Vec<String>) -> Result<(), String> {
    let content = paths.join("\n");
    arboard::Clipboard::new()
        .map_err(|e| format!("Clipboard error: {e}"))?
        .set_text(content)
        .map_err(|e| format!("Clipboard error: {e}"))
}

#[command]
pub fn cut_to_clipboard(paths: Vec<String>) -> Result<(), String> {
    let content = paths.join("\n");
    arboard::Clipboard::new()
        .map_err(|e| format!("Clipboard error: {e}"))?
        .set_text(format!("cut:{}", content))
        .map_err(|e| format!("Clipboard error: {e}"))
}

#[command]
pub fn paste_clipboard(dest_dir: String) -> Result<String, String> {
    let text = arboard::Clipboard::new()
        .map_err(|e| format!("Clipboard error: {e}"))?
        .get_text()
        .map_err(|e| format!("Clipboard error: {e}"))?;

    let (is_cut, paths) = if let Some(rest) = text.strip_prefix("cut:") {
        (true, rest)
    } else {
        (false, text.as_str())
    };

    let paths: Vec<&str> = paths.lines().filter(|l| !l.is_empty()).collect();
    if paths.is_empty() {
        return Ok("Nothing to paste".to_string());
    }

    let mut pasted = 0;
    for src_str in &paths {
        let src = Path::new(src_str);
        if !src.exists() {
            continue;
        }
        let file_name = src
            .file_name()
            .ok_or_else(|| format!("Invalid path: {src_str}"))?;
        let target = Path::new(&dest_dir).join(file_name);

        if src.is_dir() {
            copy_dir_recursive(src, &target)?;
        } else {
            std::fs::copy(src, &target).map_err(|e| format!("Copy failed: {e}"))?;
        }

        if is_cut {
            if src.is_dir() {
                std::fs::remove_dir_all(src).ok();
            } else {
                std::fs::remove_file(src).ok();
            }
        }
        pasted += 1;
    }

    Ok(format!("Pasted {pasted} item(s)"))
}

#[command]
pub fn delete_entry(path: String) -> Result<(), String> {
    let p = Path::new(&path);
    if !p.exists() {
        return Err(format!("Path not found: {path}"));
    }
    if p.is_dir() {
        std::fs::remove_dir_all(p).map_err(|e| format!("Failed to delete directory: {e}"))
    } else {
        std::fs::remove_file(p).map_err(|e| format!("Failed to delete file: {e}"))
    }
}

#[command]
pub fn rename_entry(old_path: String, new_path: String) -> Result<(), String> {
    std::fs::rename(&old_path, &new_path).map_err(|e| format!("Failed to rename: {e}"))
}

#[command]
pub fn create_entry(path: String, is_dir: bool) -> Result<(), String> {
    let p = Path::new(&path);
    if is_dir {
        std::fs::create_dir_all(p).map_err(|e| format!("Failed to create directory: {e}"))
    } else {
        if let Some(parent) = p.parent() {
            std::fs::create_dir_all(parent).map_err(|e| format!("Failed to create parent: {e}"))?;
        }
        std::fs::File::create(p).map_err(|e| format!("Failed to create file: {e}"))?;
        Ok(())
    }
}

fn copy_dir_recursive(src: &Path, dest: &Path) -> Result<(), String> {
    std::fs::create_dir_all(dest).map_err(|e| format!("Failed to create dir: {e}"))?;
    for entry in std::fs::read_dir(src).map_err(|e| format!("Failed to read dir: {e}"))? {
        let entry = entry.map_err(|e| format!("Failed to read entry: {e}"))?;
        let file_type = entry
            .file_type()
            .map_err(|e| format!("Failed to get type: {e}"))?;
        let dest_path = dest.join(entry.file_name());
        if file_type.is_dir() {
            copy_dir_recursive(&entry.path(), &dest_path)?;
        } else {
            std::fs::copy(entry.path(), &dest_path).map_err(|e| format!("Failed to copy: {e}"))?;
        }
    }
    Ok(())
}

#[command]
pub fn copy_files_to_directory(sources: Vec<String>, destination: String) -> Result<(), String> {
    let dest = Path::new(&destination);
    if !dest.is_dir() {
        std::fs::create_dir_all(dest).map_err(|e| format!("Failed to create destination: {e}"))?;
    }
    for src_str in &sources {
        let src = Path::new(src_str);
        if !src.exists() {
            continue;
        }
        let file_name = src
            .file_name()
            .ok_or_else(|| format!("Invalid source path: {src_str}"))?;
        let target = dest.join(file_name);
        if src.is_dir() {
            copy_dir_recursive(src, &target)?;
        } else {
            std::fs::copy(src, &target)
                .map_err(|e| format!("Failed to copy {}: {e}", src.display()))?;
        }
    }
    Ok(())
}
