pub mod ffi;

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::Instant;
use sysinfo::{Disks, Networks, ProcessesToUpdate, System};

use maal_common::pane_addon::{CommandDef, CommandResult, PaneAddon, PaneHandle};

#[derive(Serialize, Deserialize, Clone)]
pub struct ProcessInfo {
    pub pid: u32,
    pub name: String,
    pub cpu_usage: f32,
    pub memory_kb: u64,
    pub status: String,
    pub exe: String,
}

struct NetSnapshot {
    bytes_sent: u64,
    bytes_recv: u64,
    timestamp: Instant,
}

pub struct StatsAddon {
    sys: Mutex<System>,
    prev_net: Mutex<NetSnapshot>,
}

impl StatsAddon {
    pub fn new() -> Self {
        Self {
            sys: Mutex::new(System::new()),
            prev_net: Mutex::new(NetSnapshot {
                bytes_sent: 0,
                bytes_recv: 0,
                timestamp: Instant::now(),
            }),
        }
    }
}

impl Default for StatsAddon {
    fn default() -> Self {
        Self::new()
    }
}

fn get_gpu_stats() -> serde_json::Value {
    let output = match std::process::Command::new("system_profiler")
        .args(["SPDisplaysDataType", "-json"])
        .output()
    {
        Ok(o) => String::from_utf8_lossy(&o.stdout).to_string(),
        Err(_) => {
            return serde_json::json!({ "model": "Unknown", "vram": "Unknown", "utilization": null })
        }
    };

    let parsed: serde_json::Value = serde_json::from_str(&output).unwrap_or(serde_json::json!({}));

    let mut model = "Unknown GPU".to_string();
    let mut vram = "Unknown".to_string();

    if let Some(displays) = parsed["SPDisplaysDataType"].as_array() {
        if let Some(gpu) = displays.first() {
            model = gpu["sppci_model"]
                .as_str()
                .or_else(|| gpu["_name"].as_str())
                .unwrap_or("Unknown GPU")
                .to_string();
            vram = gpu["spdisplays_vram"]
                .as_str()
                .unwrap_or("Unknown")
                .to_string();
        }
    }

    let utilization = get_gpu_utilization();

    serde_json::json!({
        "model": model,
        "vram": vram,
        "utilization": utilization
    })
}

fn get_gpu_utilization() -> Option<f64> {
    let output = std::process::Command::new("ioreg")
        .args(["-l", "-w", "0"])
        .output()
        .map(|o| String::from_utf8_lossy(&o.stdout).to_string())
        .unwrap_or_default();

    for line in output.lines() {
        if line.contains("PerformanceStatistics") && line.contains("Device Utilization %") {
            if let Some(pos) = line.find("\"Device Utilization %\"=") {
                let rest = &line[pos + "\"Device Utilization %\"=".len()..];
                let val_str: String = rest.chars().take_while(|c| c.is_ascii_digit()).collect();
                if let Ok(val) = val_str.parse::<f64>() {
                    return Some(val);
                }
            }
        }
    }
    None
}

fn get_processes(sys: &Mutex<System>) -> Vec<ProcessInfo> {
    let mut sys = sys.lock().unwrap();

    sys.refresh_processes(ProcessesToUpdate::All, true);

    sys.processes()
        .iter()
        .map(|(pid, process)| ProcessInfo {
            pid: pid.as_u32(),
            name: process.name().to_string_lossy().to_string(),
            cpu_usage: process.cpu_usage(),
            memory_kb: process.memory() / 1024,
            status: format!("{:?}", process.status()),
            exe: process
                .exe()
                .map(|p| p.to_string_lossy().to_string())
                .unwrap_or_default(),
        })
        .collect()
}

fn get_all_stats(sys: &Mutex<System>, prev_net: &Mutex<NetSnapshot>) -> serde_json::Value {
    let mut sys = sys.lock().unwrap();

    sys.refresh_cpu_all();
    sys.refresh_memory();
    let cpu_usage = sys.global_cpu_usage();
    let cores = sys.cpus().len() as u32;
    let per_core: Vec<f32> = sys.cpus().iter().map(|cpu| cpu.cpu_usage()).collect();

    let total_memory = sys.total_memory();
    let used_memory = sys.used_memory();
    let memory_usage = if total_memory > 0 {
        (used_memory as f64 / total_memory as f64) * 100.0
    } else {
        0.0
    };

    let disks = Disks::new_with_refreshed_list();
    let disk_info = if let Some(disk) = disks.first() {
        let total = disk.total_space();
        let available = disk.available_space();
        let used = total - available;
        let usage = if total > 0 {
            (used as f64 / total as f64) * 100.0
        } else {
            0.0
        };
        serde_json::json!({
            "total": total,
            "used": used,
            "free": available,
            "usage": usage,
            "mount": disk.name().to_string_lossy()
        })
    } else {
        serde_json::json!({})
    };

    let networks = Networks::new_with_refreshed_list();
    let (mut total_sent, mut total_recv) = (0u64, 0u64);
    for (_name, data) in &networks {
        total_sent += data.total_transmitted();
        total_recv += data.total_received();
    }

    let now = Instant::now();
    let mut prev = prev_net.lock().unwrap();

    let (upload, download) = {
        let elapsed = now.duration_since(prev.timestamp).as_secs_f64();
        if elapsed > 0.0 {
            let upload_speed =
                ((total_sent.saturating_sub(prev.bytes_sent)) as f64 / elapsed) as u64;
            let download_speed =
                ((total_recv.saturating_sub(prev.bytes_recv)) as f64 / elapsed) as u64;
            (upload_speed, download_speed)
        } else {
            (0, 0)
        }
    };

    *prev = NetSnapshot {
        bytes_sent: total_sent,
        bytes_recv: total_recv,
        timestamp: now,
    };

    let load_one = System::load_average().one;
    let load_five = System::load_average().five;
    let load_fifteen = System::load_average().fifteen;

    let gpu = get_gpu_stats();

    let battery = {
        use starship_battery::units::{
            ratio::percent, thermodynamic_temperature::degree_celsius, time::second,
        };

        let mut result = serde_json::json!({ "has_battery": false });

        if let Ok(manager) = starship_battery::Manager::new() {
            if let Ok(batteries) = manager.batteries() {
                for maybe_battery in batteries {
                    if let Ok(batt) = maybe_battery {
                        let state = match batt.state() {
                            starship_battery::State::Charging => "Charging",
                            starship_battery::State::Discharging => "Discharging",
                            starship_battery::State::Empty => "Empty",
                            starship_battery::State::Full => "Full",
                            _ => "Unknown",
                        };
                        let time_to_full = batt
                            .time_to_full()
                            .map(|t| t.get::<second>() as u64)
                            .unwrap_or(0);
                        let time_to_empty = batt
                            .time_to_empty()
                            .map(|t| t.get::<second>() as u64)
                            .unwrap_or(0);

                        result = serde_json::json!({
                            "has_battery": true,
                            "percent": batt.state_of_charge().get::<percent>(),
                            "state": state,
                            "vendor": batt.vendor().unwrap_or("Unknown"),
                            "model": batt.model().unwrap_or("Unknown"),
                            "time_to_full": time_to_full,
                            "time_to_empty": time_to_empty,
                            "cycle_count": batt.cycle_count(),
                            "temperature": batt.temperature().map(|t| t.get::<degree_celsius>() as f64),
                        });
                        break;
                    }
                }
            }
        }

        result
    };

    let temp: Option<f64> = None;

    serde_json::json!({
        "cpu": {
            "usage": cpu_usage,
            "cores": cores,
            "per_core": per_core,
            "temp": temp
        },
        "memory": {
            "total": total_memory,
            "used": used_memory,
            "free": total_memory - used_memory,
            "usage": memory_usage
        },
        "disk": disk_info,
        "network": {
            "bytes_sent": upload,
            "bytes_recv": download
        },
        "uptime": System::uptime(),
        "load": {
            "one": load_one,
            "five": load_five,
            "fifteen": load_fifteen
        },
        "gpu": gpu,
        "battery": battery
    })
}

#[async_trait::async_trait]
impl PaneAddon for StatsAddon {
    fn name(&self) -> &str {
        "stats"
    }

    fn kind(&self) -> &str {
        "pane"
    }

    fn pane_kinds(&self) -> Vec<String> {
        vec!["stats".to_string()]
    }

    fn commands(&self) -> Vec<CommandDef> {
        vec![
            CommandDef {
                name: "get_stats".to_string(),
                description: "Get all system stats".to_string(),
            },
            CommandDef {
                name: "get_processes".to_string(),
                description: "Get all running processes".to_string(),
            },
            CommandDef {
                name: "status".to_string(),
                description: "Get pane status".to_string(),
            },
            CommandDef {
                name: "get-initial-data".to_string(),
                description: "Get initial data on attach".to_string(),
            },
        ]
    }

    async fn execute_command(
        &self,
        command: &str,
        _params: serde_json::Value,
        pane_id: Option<i32>,
    ) -> CommandResult {
        match command {
            "get_stats" => CommandResult::ok(get_all_stats(&self.sys, &self.prev_net)),
            "get_processes" => CommandResult::ok(serde_json::json!(get_processes(&self.sys))),
            "status" => CommandResult::ok(serde_json::json!({
                "pane": pane_id.unwrap_or(0),
                "status": "idle",
                "type": "stats"
            })),
            "get-initial-data" => CommandResult::ok(serde_json::Value::Null),
            _ => CommandResult::err(format!("unknown command: {}", command)),
        }
    }

    async fn spawn_pane(
        &self,
        pane_id: i32,
        _cwd: Option<&str>,
        _cols: u16,
        _rows: u16,
        _env_vars: &HashMap<String, String>,
    ) -> Result<PaneHandle, String> {
        let (tx, _rx) = tokio::sync::broadcast::channel(1);
        Ok(PaneHandle { output_rx: None,
            pane_id,
            output_tx: tx,
        })
    }

    async fn attach_pane(&self, _session_id: i32, pane_id: i32) -> Result<PaneHandle, String> {
        let (tx, _rx) = tokio::sync::broadcast::channel(1);
        Ok(PaneHandle { output_rx: None,
            pane_id,
            output_tx: tx,
        })
    }

    async fn kill_pane(&self, _session_id: i32, _pane_id: i32) {}

    async fn resize_pane(
        &self,
        _session_id: i32,
        _pane_id: i32,
        _cols: u16,
        _rows: u16,
        _width_px: u16,
        _height_px: u16,
    ) -> Result<(), String> {
        Ok(())
    }

    async fn write_input(&self, _pane_id: i32, _data: &[u8]) -> Result<(), String> {
        Ok(())
    }

    async fn has_pane(&self, _session_id: i32, _pane_id: i32) -> bool {
        false
    }

    async fn detach_pane(&self, _session_id: i32, _pane_id: i32) {}
}
