mod process;
mod stats;

use serde_json::json;
use zem_addon_sdk::{init, Addon, Command, Pane};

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
                .command(Command::query("get_stats", {
                    let state = state.clone();
                    move |_pane, _ctx| {
                        let state = state.clone();
                        async move { Ok(state.get_stats().await) }
                    }
                }))
                .command(Command::query("get_processes", {
                    let state = state.clone();
                    move |_pane, _ctx| {
                        let state = state.clone();
                        async move { Ok(process::stats(state.system.clone()).await) }
                    }
                }))
                .command(Command::query("status", |_pane, _ctx| async {
                    Ok(json!({ "success": true, "data": { "status": "ok" } }))
                })),
        );

    init(addon).await
}
