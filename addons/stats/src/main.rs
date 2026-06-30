mod process;
mod stats;

use maal_addon_sdk::{init, Addon, Command, Pane};
use serde_json::json;

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let state = std::sync::Arc::new(stats::State::new());

    let addon = Addon::new()
        .id("com.maal.stats")
        .name("stats")
        .version("1.0.0")
        .description("System stats pane")
        .author("maal")
        .pane(
            Pane::new("stats")
                .command(Command::new("get_stats").handler({
                    let state = state.clone();
                    move |_pane, _ctx| {
                        let state = state.clone();
                        async move { Ok(state.get_stats().await) }
                    }
                }))
                .command(Command::new("get_processes").handler({
                    let state = state.clone();
                    move |_pane, _ctx| {
                        let state = state.clone();
                        async move { Ok(process::stats(&state.system).await) }
                    }
                }))
                .command(Command::new("status").handler(|_pane, _ctx| async {
                    Ok(json!({ "success": true, "data": { "status": "ok" } }))
                })),
        );

    init(addon).await
}
