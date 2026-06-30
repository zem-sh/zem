use maal_addon_sdk::{init, Addon, Command, Event, Pane};
use serde::Deserialize;
use serde_json::json;

#[derive(Deserialize)]
struct WorkspaceCreated {
    workspace_id: i32,
    name: String,
}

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
            .pane(Pane::new("general").command(Command::new("is_ok", |_pane, _ctx| async {
                Ok(json!({ "success": true, "data": { "status": "ok" } }))
            })))
            .event(Event::on("server_started", |_payload: serde_json::Value, _ctx| async {
                tracing::info!("Server started!");
                Ok(())
            }))
            .event(Event::on("workspace_created", |payload: WorkspaceCreated, _ctx| async move {
                tracing::info!("Workspace created: {} (id: {})", payload.name, payload.workspace_id);
                Ok(())
            }));

    init(addon).await
}
