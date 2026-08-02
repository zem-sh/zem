mod process;
mod stats;

use serde_json::json;
use zem_addon_sdk::{init, Addon, Pane};

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let state = std::sync::Arc::new(stats::State::new());

    let addon = Addon::new()
        .id("com.zem.stats")
        .name("stats")
        .version("1.0.0")
        .description("System stats pane")
        .author("zem")
        .pane(
            Pane::new("stats")
                .query("get_stats", {
                    let state = state.clone();
                    move |_pane, _ctx| {
                        let state = state.clone();
                        async move { Ok(state.get_stats().await) }
                    }
                })
                .query("get_processes", {
                    let state = state.clone();
                    move |_pane, _ctx| {
                        let state = state.clone();
                        async move { Ok(process::stats(state.system.clone()).await) }
                    }
                })
                .query("status", |_pane, _ctx| async {
                    Ok(json!({ "success": true, "data": { "status": "ok" } }))
                })
                .mutation("kill_process", move |payload, _ctx| {
                    let params: serde_json::Value = serde_json::from_str(payload.unwrap_or("{}")).unwrap_or_default();
                    let pid = params["pid"].as_u64().unwrap_or(0) as u32;
                    async move {
                        if pid == 0 {
                            return Ok(json!({ "success": false, "error": "pid is required" }));
                        }
                        Ok(process::kill_process(pid, false).await)
                    }
                })
                .mutation("force_kill_process", move |payload, _ctx| {
                    let params: serde_json::Value = serde_json::from_str(payload.unwrap_or("{}")).unwrap_or_default();
                    let pid = params["pid"].as_u64().unwrap_or(0) as u32;
                    async move {
                        if pid == 0 {
                            return Ok(json!({ "success": false, "error": "pid is required" }));
                        }
                        Ok(process::kill_process(pid, true).await)
                    }
                })
                .mutation("process_details", {
                    let state = state.clone();
                    move |payload, _ctx| {
                        let params: serde_json::Value = serde_json::from_str(payload.unwrap_or("{}")).unwrap_or_default();
                        let pid = params["pid"].as_u64().unwrap_or(0) as u32;
                        let state = state.clone();
                        async move {
                            if pid == 0 {
                                return Ok(json!({ "success": false, "error": "pid is required" }));
                            }
                            Ok(process::process_details(pid, state.system.clone()).await)
                        }
                    }
                }),
        );

    init(addon).await
}
