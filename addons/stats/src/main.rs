use std::collections::HashMap;
use std::pin::Pin;
use std::sync::Arc;

use tokio::sync::mpsc;
use tonic::{Request, Response, Status, Streaming};

use maal_common::proto_addon_lifecycle::{
    addon_lifecycle_server::{AddonLifecycle, AddonLifecycleServer},
    AttachEvent, AttachResponse, BlurEvent, CommandRequest, CommandResponse, CreateEvent,
    CreateResponse, DestroyEvent, FocusEvent, OutputEvent, ResizeEvent, SubscribeRequest,
};

use sysinfo::{Disks, Networks, System};

fn get_gpu_stats() -> serde_json::Value {
    let output = std::process::Command::new("system_profiler")
        .args(["SPDisplaysDataType", "-json"])
        .output()
        .map(|o| String::from_utf8_lossy(&o.stdout).to_string())
        .unwrap_or_default();

    let parsed: serde_json::Value = serde_json::from_str(&output).unwrap_or(serde_json::json!({}));

    let mut model = "Unknown GPU".to_string();
    let mut vram = "Unknown".to_string();
    let mut temp: Option<f64> = None;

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
            // Try to get GPU temperature from spdisplays_temperature
            if let Some(t) = gpu["spdisplays_temperature"].as_f64() {
                temp = Some(t);
            }
        }
    }

    let utilization = get_gpu_utilization();

    serde_json::json!({
        "model": model,
        "vram": vram,
        "utilization": utilization,
        "temperature": temp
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

fn get_battery_stats() -> serde_json::Value {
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
}

struct NetSnapshot {
    bytes_sent: u64,
    bytes_recv: u64,
    timestamp: std::time::Instant,
}

struct StatsAddon {
    panes: Arc<tokio::sync::Mutex<HashMap<i32, ()>>>,
    system: Arc<tokio::sync::Mutex<System>>,
    prev_net: Arc<tokio::sync::Mutex<NetSnapshot>>,
}

impl StatsAddon {
    fn new() -> Self {
        Self {
            panes: Arc::new(tokio::sync::Mutex::new(HashMap::new())),
            system: Arc::new(tokio::sync::Mutex::new(System::new_all())),
            prev_net: Arc::new(tokio::sync::Mutex::new(NetSnapshot {
                bytes_sent: 0,
                bytes_recv: 0,
                timestamp: std::time::Instant::now(),
            })),
        }
    }
}

#[tonic::async_trait]
impl AddonLifecycle for StatsAddon {
    async fn on_create(
        &self,
        request: Request<CreateEvent>,
    ) -> Result<Response<CreateResponse>, Status> {
        let req = request.into_inner();
        tracing::info!("Stats addon: on_create pane {}", req.pane_id);

        let mut panes = self.panes.lock().await;
        panes.insert(req.pane_id, ());

        Ok(Response::new(CreateResponse {
            extra: String::new(),
        }))
    }

    async fn on_attach(
        &self,
        _request: Request<AttachEvent>,
    ) -> Result<Response<AttachResponse>, Status> {
        Ok(Response::new(AttachResponse {
            extra: String::new(),
        }))
    }

    async fn on_destroy(
        &self,
        request: Request<DestroyEvent>,
    ) -> Result<Response<()>, Status> {
        let req = request.into_inner();
        tracing::info!("Stats addon: on_destroy pane {} ({})", req.pane_id, req.reason);

        let mut panes = self.panes.lock().await;
        panes.remove(&req.pane_id);

        Ok(Response::new(()))
    }

    async fn on_resize(
        &self,
        _request: Request<ResizeEvent>,
    ) -> Result<Response<()>, Status> {
        Ok(Response::new(()))
    }

    async fn on_focus(
        &self,
        _request: Request<FocusEvent>,
    ) -> Result<Response<()>, Status> {
        Ok(Response::new(()))
    }

    async fn on_blur(
        &self,
        _request: Request<BlurEvent>,
    ) -> Result<Response<()>, Status> {
        Ok(Response::new(()))
    }

    type ExecuteCommandStream = Pin<Box<dyn tokio_stream::Stream<Item = Result<CommandResponse, Status>> + Send>>;

    async fn execute_command(
        &self,
        request: Request<CommandRequest>,
    ) -> Result<Response<Self::ExecuteCommandStream>, Status> {
        let req = request.into_inner();
        let command = req.command.as_str();

        let result = match command {
            "get_stats" => {
                let mut sys = self.system.lock().await;
                sys.refresh_all();

                let disks = Disks::new_with_refreshed_list();
                let networks = Networks::new_with_refreshed_list();

                // CPU
                let cpu_usage = sys.global_cpu_usage();
                let per_core: Vec<f32> = sys.cpus().iter().map(|cpu| cpu.cpu_usage()).collect();

                // CPU temperature (spawn_blocking because Components isn't Send on macOS)
                let cpu_temp = tokio::task::spawn_blocking(|| {
                    let components = sysinfo::Components::new_with_refreshed_list();
                    components.iter().find_map(|c| {
                        let label = c.label().to_lowercase();
                        if label.contains("cpu") || label.contains("core") || label.contains("temp") {
                            c.temperature().map(|t| t as f64)
                        } else {
                            None
                        }
                    })
                }).await.unwrap_or(None);

                // Memory
                let total_mem = sys.total_memory();
                let used_mem = sys.used_memory();
                let mem_usage = if total_mem > 0 { (used_mem as f64 / total_mem as f64) * 100.0 } else { 0.0 };

                // Load average
                let load_avg = sysinfo::System::load_average();
                let load = serde_json::json!({
                    "one": load_avg.one,
                    "five": load_avg.five,
                    "fifteen": load_avg.fifteen
                });

                // Disk info
                let disk = disks.iter().next().map(|d| {
                    let total = d.total_space();
                    let available = d.available_space();
                    let used = total - available;
                    let usage = if total > 0 { (used as f64 / total as f64) * 100.0 } else { 0.0 };
                    serde_json::json!({
                        "total": total,
                        "used": used,
                        "free": available,
                        "usage": usage,
                        "mount": d.name().to_string_lossy()
                    })
                });

                // Network speed calculation
                let (total_sent, total_recv): (u64, u64) = networks.iter()
                    .map(|(_, n)| (n.total_transmitted(), n.total_received()))
                    .fold((0, 0), |(acc_s, acc_r), (s, r)| (acc_s + s, acc_r + r));

                let now = std::time::Instant::now();
                let mut prev = self.prev_net.lock().await;
                let elapsed = now.duration_since(prev.timestamp).as_secs_f64();
                let (upload_speed, download_speed) = if elapsed > 0.0 {
                    (
                        ((total_sent.saturating_sub(prev.bytes_sent)) as f64 / elapsed) as u64,
                        ((total_recv.saturating_sub(prev.bytes_recv)) as f64 / elapsed) as u64,
                    )
                } else {
                    (0, 0)
                };
                *prev = NetSnapshot {
                    bytes_sent: total_sent,
                    bytes_recv: total_recv,
                    timestamp: now,
                };

                let network = serde_json::json!({
                    "bytes_sent": upload_speed,
                    "bytes_recv": download_speed
                });

                // GPU info
                let gpu = get_gpu_stats();

                // Battery info
                let battery = get_battery_stats();

                serde_json::json!({
                    "success": true,
                    "data": {
                        "cpu": {
                            "usage": cpu_usage,
                            "cores": sys.cpus().len(),
                            "per_core": per_core,
                            "temp": cpu_temp.map(|t| t as f64)
                        },
                        "memory": {
                            "total": total_mem,
                            "used": used_mem,
                            "free": sys.available_memory(),
                            "usage": mem_usage
                        },
                        "disk": disk,
                        "network": network,
                        "gpu": gpu,
                        "battery": battery,
                        "load": load,
                        "uptime": sysinfo::System::uptime()
                    }
                })
            }
            "get_processes" => {
                let mut sys = self.system.lock().await;
                sys.refresh_processes(sysinfo::ProcessesToUpdate::All, true);

                let mut processes: Vec<serde_json::Value> = sys.processes()
                    .iter()
                    .map(|(pid, proc_info)| {
                        serde_json::json!({
                            "pid": pid.as_u32(),
                            "name": proc_info.name().to_string_lossy(),
                            "cpu_usage": proc_info.cpu_usage(),
                            "memory_kb": proc_info.memory() / 1024,
                            "status": format!("{:?}", proc_info.status()),
                            "exe": proc_info.exe().map(|p| p.to_string_lossy().to_string()).unwrap_or_default(),
                        })
                    })
                    .collect();

                processes.sort_by(|a, b| {
                    let cpu_a = a["cpu_usage"].as_f64().unwrap_or(0.0);
                    let cpu_b = b["cpu_usage"].as_f64().unwrap_or(0.0);
                    cpu_b.partial_cmp(&cpu_a).unwrap_or(std::cmp::Ordering::Equal)
                });

                serde_json::json!({
                    "success": true,
                    "data": processes
                })
            }
            "status" => {
                serde_json::json!({
                    "success": true,
                    "data": { "status": "ok" }
                })
            }
            _ => {
                return Err(Status::invalid_argument(format!(
                    "unknown command: {}",
                    command
                )));
            }
        };

        let response = CommandResponse {
            is_final: true,
            payload: serde_json::to_vec(&result).unwrap_or_default(),
            error: String::new(),
        };

        let (tx, rx) = mpsc::channel(1);
        let _ = tx.send(Ok(response)).await;

        let stream = tokio_stream::wrappers::ReceiverStream::new(rx);
        Ok(Response::new(Box::pin(stream)))
    }

    type SubscribeOutputStream = Pin<Box<dyn tokio_stream::Stream<Item = Result<OutputEvent, Status>> + Send>>;

    async fn subscribe_output(
        &self,
        _request: Request<SubscribeRequest>,
    ) -> Result<Response<Self::SubscribeOutputStream>, Status> {
        // Stats addon has no PTY, return an empty stream
        let (_tx, rx) = mpsc::channel(1);
        drop(_tx);

        let stream = tokio_stream::wrappers::ReceiverStream::new(rx);
        Ok(Response::new(Box::pin(stream)))
    }
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| tracing_subscriber::EnvFilter::new("info")),
        )
        .init();

    let socket_path = std::env::var("ADDON_SOCKET").expect("ADDON_SOCKET not set");

    let addon = StatsAddon::new();
    let svc = AddonLifecycleServer::new(addon);

    let listener = tokio::net::UnixListener::bind(&socket_path)?;
    let stream = tokio_stream::wrappers::UnixListenerStream::new(listener);

    tracing::info!("Stats addon listening on {}", socket_path);

    tonic::transport::Server::builder()
        .add_service(svc)
        .serve_with_incoming(stream)
        .await?;

    Ok(())
}
