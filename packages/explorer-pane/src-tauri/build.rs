fn main() {
    let cargo_manifest_dir = std::path::PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").unwrap());

    let mut permission_files: Vec<std::path::PathBuf> = Vec::new();
    let permissions_dir = cargo_manifest_dir.join("permissions");
    if permissions_dir.exists() {
        for entry in walkdir::WalkDir::new(&permissions_dir)
            .into_iter()
            .filter_map(|e| e.ok())
        {
            let path = entry.path();
            if path.extension().map_or(true, |e| e != "toml" && e != "json") {
                continue;
            }
            if path.parent().and_then(|p| p.file_name()).map_or(false, |n| n == "schemas") {
                continue;
            }
            permission_files.push(path.to_path_buf());
        }
    }

    let out_dir = std::path::PathBuf::from(std::env::var("OUT_DIR").unwrap());
    let permission_files_path = out_dir.join("permission-files");
    let permission_files_json = serde_json::to_string(&permission_files).unwrap();
    std::fs::write(&permission_files_path, &permission_files_json).unwrap();

    println!("cargo:PERMISSION_FILES_PATH={}", permission_files_path.display());
}
