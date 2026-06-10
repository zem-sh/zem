#[tauri::command]
pub async fn run_maal_cli(args: Vec<String>) -> Result<String, String> {
    // let grpc_addr =
    //     std::env::var("MAAL_SERVER_ADDR").unwrap_or_else(|_| "http://127.0.0.1:50051".to_string());

    // Find maal-cli binary - check multiple locations
    let maal_bin = find_maal_cli().unwrap_or_else(|| "maal-cli".into());

    let output = tokio::task::spawn_blocking(move || {
        std::process::Command::new(&maal_bin)
            .arg("--json")
            .args(&args)
            .output()
    })
    .await
    .map_err(|e| format!("Task failed: {e}"))?
    .map_err(|e| format!("Failed to spawn maal-cli: {e}"))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let stdout = String::from_utf8_lossy(&output.stdout);
        if !stdout.is_empty() {
            return Err(stdout.to_string());
        }
        return Err(format!("maal-cli failed: {stderr}"));
    }

    Ok(String::from_utf8_lossy(&output.stdout).to_string())
}

fn find_maal_cli() -> Option<String> {
    // Check current exe's parent directory first (for development)
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            let candidate = dir.join("maal-cli");
            if candidate.exists() {
                return Some(candidate.to_string_lossy().to_string());
            }
        }
    }
    
    // Check workspace target directory
    if let Ok(exe) = std::env::current_exe() {
        // From apps/maal/src-tauri/target/debug/maal -> ../../../../../target/debug/maal-cli
        if let Some(dir) = exe.parent() {
            if let Some(target_dir) = dir.ancestors().nth(4) {
                let candidate = target_dir.join("target/debug/maal-cli");
                if candidate.exists() {
                    return Some(candidate.to_string_lossy().to_string());
                }
            }
        }
    }
    
    // Check PATH
    if let Ok(output) = std::process::Command::new("which").arg("maal-cli").output() {
        if output.status.success() {
            let path = String::from_utf8_lossy(&output.stdout).trim().to_string();
            if !path.is_empty() {
                return Some(path);
            }
        }
    }
    
    None
}
