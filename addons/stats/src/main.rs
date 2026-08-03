use zem_addon_sdk::{init, Addon};

mod pane;
mod process;
mod stats;

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let state = std::sync::Arc::new(stats::State::new());

    let addon = Addon::new()
        .id("com.zem.stats")
        .name("stats")
        .version("1.0.0")
        .description("System stats pane")
        .author("zem")
        .pane(pane::stats_pane(state));

    init(addon).await
}
