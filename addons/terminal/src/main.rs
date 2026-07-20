mod osc;
mod pty;
mod scrollback;
mod session;


use zem_addon_sdk::AddonContext;
use zem_addon_sdk::{init, Addon, Pane, ConfigField};

use session::SessionManager;

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let db_endpoint = std::env::var("ADDON_DB_ENDPOINT").unwrap_or_default();
    let addon_id = std::env::var("ADDON_ID").unwrap_or_else(|_| "terminal".to_string());

    let ctx = AddonContext::new(&db_endpoint, 0, &addon_id);
    let mgr = SessionManager::new(ctx);
    mgr.load_settings().await;

    let on_create_mgr = mgr.clone();
    let on_destroy_mgr = mgr.clone();
    let on_attach_mgr = mgr.clone();
    let subscribe_mgr = mgr.clone();

    let input_mgr = mgr.clone();

    let addon = Addon::new()
        .id("com.zem.terminal")
        .name("terminal")
        .version("1.0.0")
        .description("Terminal pane with PTY support")
        .author("zem")
        .config(
            ConfigField::new("max_scrollback_size")
                .label("Max Scrollback Size (MB)")
                .field_type("number")
                .default("10")
                .description("Maximum scrollback buffer size in megabytes. Default is 10MB."),
        )
        .config(
            ConfigField::new("pinned")
                .label("Pinned by Default")
                .field_type("boolean")
                .default("false")
                .description("Whether new terminal panes are pinned by default."),
        )
        .pane(
            Pane::new("terminal")
                .collection("agent")
                .on_create(move |pane_id, cwd, extra, _ctx| {
                    let mgr = on_create_mgr.clone();
                    let cwd = cwd.to_string();
                    let command = extra.get("command").and_then(|v| v.as_str()).map(|s| s.to_string());
                    let args: Vec<String> = extra.get("args")
                        .and_then(|v| v.as_array())
                        .map(|arr| arr.iter().filter_map(|v| v.as_str().map(|s| s.to_string())).collect())
                        .unwrap_or_default();
                    async move {
                        mgr.create(pane_id, &cwd, command.as_deref(), &args).await.map_err(|e| e.to_string())?;
                        Ok(serde_json::json!({}))
                    }
                })
                .on_destroy(move |pane_id, reason, _ctx| {
                    let mgr = on_destroy_mgr.clone();
                    let reason = reason.to_string();
                    async move {
                        mgr.destroy(pane_id, &reason).await;
                        Ok(())
                    }
                })
                .on_attach(move |pane_id, _ctx| {
                    let mgr = on_attach_mgr.clone();
                    async move {
                        mgr.attach(pane_id).await;
                        Ok(())
                    }
                })
                .subscribe_output(move |pane_id, _ctx| {
                    let mgr = subscribe_mgr.clone();
                    async move {
                        let rx = mgr.subscribe(pane_id).await.map_err(|e| e.to_string())?;
                        Ok(rx)
                    }
                })
                .command(
                    zem_addon_sdk::Command::new("input", move |_pane, ctx| {
                        let mgr = input_mgr.clone();
                        let pane_id = ctx.pane_id();
                        let payload = ctx.payload.clone();
                        async move {
                            mgr.write_input(pane_id, &payload).await;
                            Ok(serde_json::json!({ "ok": true }))
                        }
                    }).description("Send input to terminal"),
                ),
        );

    init(addon).await
}
