use serde_json::{json, Value};

pub async fn stats() -> Value {
    tokio::task::spawn_blocking(|| {
        let output = std::process::Command::new("system_profiler")
            .args(["SPDisplaysDataType", "-json"])
            .output()
            .map(|o| String::from_utf8_lossy(&o.stdout).to_string())
            .unwrap_or_default();

        let parsed: Value = serde_json::from_str(&output).unwrap_or(json!({}));

        let gpu = parsed["SPDisplaysDataType"]
            .as_array()
            .and_then(|a| a.first());

        let model = gpu
            .and_then(|g| g["sppci_model"].as_str().or_else(|| g["_name"].as_str()))
            .unwrap_or("Unknown GPU")
            .to_string();

        let vram = gpu
            .and_then(|g| g["spdisplays_vram"].as_str())
            .unwrap_or("Unknown")
            .to_string();

        let temp = gpu.and_then(|g| g["spdisplays_temperature"].as_f64());

        json!({
            "model": model,
            "vram": vram,
            "utilization": utilization(),
            "temperature": temp
        })
    })
    .await
    .unwrap_or(json!(null))
}

fn utilization() -> Option<f64> {
    let output = std::process::Command::new("ioreg")
        .args(["-l", "-w", "0"])
        .output()
        .map(|o| String::from_utf8_lossy(&o.stdout).to_string())
        .unwrap_or_default();

    output.lines().find_map(|line| {
        if !line.contains("PerformanceStatistics") || !line.contains("Device Utilization %") {
            return None;
        }
        let pos = line.find("\"Device Utilization %\"=")?;
        let rest = &line[pos + "\"Device Utilization %\"=".len()..];
        let val: String = rest.chars().take_while(|c| c.is_ascii_digit()).collect();
        val.parse::<f64>().ok()
    })
}
