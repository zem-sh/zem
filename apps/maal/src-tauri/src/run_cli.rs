#[tauri::command]
pub async fn run_maal_cli(args: Vec<String>) -> Result<String, String> {
    // let grpc_addr =
    //     std::env::var("MAAL_SERVER_ADDR").unwrap_or_else(|_| "http://127.0.0.1:50051".to_string());

    let maal_bin = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|d| d.join("maal-cli")))
        .unwrap_or_else(|| "maal-cli".into());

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
