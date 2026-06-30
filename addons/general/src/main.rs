use maal_addon_sdk::{init, Addon, Command, Pane};
use serde_json::json;

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let addon =
        Addon::new()
            .id("com.maal.general")
            .name("general")
            .version("1.0.0")
            .description("General purpose pane")
            .min_maal_version("0.0.1")
            .author("maal")
            .pane(Pane::new("general").command(Command::new("is_ok").handler(
                |_pane, _ctx| async { Ok(json!({ "success": true, "data": { "status": "ok" } })) },
            )));

    init(addon).await
}
