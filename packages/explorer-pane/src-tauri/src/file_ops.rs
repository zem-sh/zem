use std::path::Path;

fn unique_dest(dest: &Path) -> std::path::PathBuf {
    if !dest.exists() {
        return dest.to_path_buf();
    }
    let parent = dest.parent().unwrap_or(Path::new("."));
    let stem = dest
        .file_stem()
        .unwrap_or_default()
        .to_string_lossy()
        .to_string();
    let ext = dest
        .extension()
        .map(|e| format!(".{}", e.to_string_lossy()))
        .unwrap_or_default();
    for i in 1.. {
        let candidate = parent.join(format!("{} ({}{}){}", stem, i, "", ext));
        if !candidate.exists() {
            return candidate;
        }
    }
    dest.to_path_buf()
}

fn copy_dir_recursive(src: &Path, dest: &Path) -> Result<(), String> {
    std::fs::create_dir_all(dest).map_err(|e| format!("Failed to create dir: {e}"))?;
    for entry in
        std::fs::read_dir(src).map_err(|e| format!("Failed to read dir {}: {e}", src.display()))?
    {
        let entry = entry.map_err(|e| format!("Failed to read entry: {e}"))?;
        let file_type = entry
            .file_type()
            .map_err(|e| format!("Failed to get type: {e}"))?;
        let dest_path = dest.join(entry.file_name());
        if file_type.is_dir() {
            copy_dir_recursive(&entry.path(), &dest_path)?;
        } else {
            let target = unique_dest(&dest_path);
            std::fs::copy(entry.path(), target)
                .map_err(|e| format!("Failed to copy {}: {e}", entry.path().display()))?;
        }
    }
    Ok(())
}

#[tauri::command]
pub fn copy_files_to_directory(
    sources: Vec<String>,
    destination: String,
) -> Result<(), String> {
    let dest = Path::new(&destination);
    if !dest.is_dir() {
        std::fs::create_dir_all(dest)
            .map_err(|e| format!("Failed to create destination: {e}"))?;
    }
    for src_str in &sources {
        let src = Path::new(src_str);
        if !src.exists() {
            continue;
        }
        let file_name = src
            .file_name()
            .ok_or_else(|| format!("Invalid source path: {}", src_str))?;
        let target = dest.join(file_name);
        if src.is_dir() {
            let target = unique_dest(&target);
            copy_dir_recursive(src, &target)?;
        } else {
            let target = unique_dest(&target);
            std::fs::copy(src, &target)
                .map_err(|e| format!("Failed to copy {}: {e}", src.display()))?;
        }
    }
    Ok(())
}


