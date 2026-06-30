use std::sync::OnceLock;

static MAAL_CLI_PATH: OnceLock<String> = OnceLock::new();

#[tauri::command]
pub async fn run_maal_cli(args: Vec<String>) -> Result<String, String> {
    let maal_bin = get_maal_cli_path().unwrap_or_else(|| "maal-cli".into());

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

fn get_maal_cli_path() -> Option<String> {
    Some(MAAL_CLI_PATH.get_or_init(|| find_maal_cli().unwrap_or_else(|| "maal-cli".into())).clone())
}

fn find_maal_cli() -> Option<String> {
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            let candidate = dir.join("maal-cli");
            if candidate.exists() {
                return Some(candidate.to_string_lossy().to_string());
            }
        }
    }

    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            if let Some(target_dir) = dir.ancestors().nth(4) {
                let candidate = target_dir.join("target/debug/maal-cli");
                if candidate.exists() {
                    return Some(candidate.to_string_lossy().to_string());
                }
            }
        }
    }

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
