mod battery;
mod cpu;
mod disk;
mod gpu;
mod memory;
mod network;

pub use network::Tracker;

pub struct State {
    pub system: std::sync::Arc<tokio::sync::Mutex<sysinfo::System>>,
    pub net: std::sync::Arc<tokio::sync::Mutex<Tracker>>,
}

impl State {
    pub fn new() -> Self {
        Self {
            system: std::sync::Arc::new(tokio::sync::Mutex::new(sysinfo::System::new_all())),
            net: std::sync::Arc::new(tokio::sync::Mutex::new(Tracker::new())),
        }
    }

    pub async fn get_stats(&self) -> serde_json::Value {
        use serde_json::json;

        let sys = self.system.lock().await;
        let cpu = cpu::stats(&sys).await;
        let mem = memory::stats(&sys);
        drop(sys);

        let net = self.net.lock().await.stats();

        json!({
            "success": true,
            "data": {
                "cpu": cpu,
                "memory": mem,
                "disk": disk::stats(),
                "network": net,
                "gpu": gpu::stats(),
                "battery": battery::stats(),
                "load": cpu::load(),
                "uptime": sysinfo::System::uptime()
            }
        })
    }
}
