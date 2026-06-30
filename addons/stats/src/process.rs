use serde_json::{json, Value};
use sysinfo::System;

pub async fn stats(system: &tokio::sync::Mutex<System>) -> Value {
    let mut sys = system.lock().await;
    sys.refresh_processes(sysinfo::ProcessesToUpdate::All, true);

    let mut processes: Vec<Value> = sys.processes()
        .iter()
        .map(|(pid, p)| {
            json!({
                "pid": pid.as_u32(),
                "name": p.name().to_string_lossy(),
                "cpu_usage": p.cpu_usage(),
                "memory_kb": p.memory() / 1024,
                "status": format!("{:?}", p.status()),
                "exe": p.exe().map(|e| e.to_string_lossy().to_string()).unwrap_or_default(),
            })
        })
        .collect();

    processes.sort_by(|a, b| {
        let cpu_a = a["cpu_usage"].as_f64().unwrap_or(0.0);
        let cpu_b = b["cpu_usage"].as_f64().unwrap_or(0.0);
        cpu_b.partial_cmp(&cpu_a).unwrap_or(std::cmp::Ordering::Equal)
    });

    json!({ "success": true, "data": processes })
}
