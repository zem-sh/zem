mod osc;
mod pty;
mod scrollback;
mod session;


use zem_addon_sdk::AddonContext;
use zem_addon_sdk::{init, Addon, Pane, ConfigField, Event};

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
    let kill_mgr = mgr.clone();
    let stop_mgr = mgr.clone();
    let resize_mgr = mgr.clone();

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
            ConfigField::new("autosave_interval_seconds")
                .label("Scrollback Autosave Interval (s)")
                .field_type("number")
                .default("10")
                .description("How often to save terminal scrollback to disk. Default is 10 seconds."),
        )
        .pane(
            Pane::new("terminal")
                .collection("agent")
                .on_create(move |pane_id, cwd, extra, _ctx| {
                    let mgr = on_create_mgr.clone();
                    let cwd = cwd.to_string();
                    let extra = extra.clone();
                    async move {
                        mgr.create_or_attach(pane_id, &cwd, &extra).await.map_err(|e| e.to_string())?;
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
                .on_resize(move |pane_id, cols, rows, width_px, height_px, _ctx| {
                    let mgr = resize_mgr.clone();
                    async move {
                        mgr.resize(pane_id, cols, rows, width_px, height_px).await;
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
                    zem_addon_sdk::Command::mutation("kill", move |_pane, ctx| {
                        let mgr = kill_mgr.clone();
                        let pane_id = ctx.pane_id();
                        let payload = ctx.payload.clone();
                        async move {
                            let payload_str = String::from_utf8_lossy(&payload);
                            let parsed: serde_json::Value = serde_json::from_str(&payload_str).unwrap_or_default();
                            let id = parsed.get("id").and_then(|v| v.as_i64()).unwrap_or(pane_id as i64) as i32;
                            mgr.destroy(id, "disconnected").await;
                            Ok(serde_json::json!({ "ok": true }))
                        }
                    }),
                )
                .command(
                    zem_addon_sdk::Command::mutation("spawn", move |_pane, _ctx| {
                        async move {
                            // Session creation is handled by on_create with the correct CWD.
                            // This command just signals the frontend that the pane is ready.
                            Ok(serde_json::json!({ "ok": true }))
                        }
                    }),
                )
                .command(
                    zem_addon_sdk::Command::mutation("input", move |_pane, ctx| {
                        let mgr = input_mgr.clone();
                        let pane_id = ctx.pane_id();
                        let payload = ctx.payload.clone();
                        async move {
                            mgr.write_input(pane_id, &payload).await;
                            Ok(serde_json::json!({ "ok": true }))
                        }
                    }),
                ),
        )
        .event(Event::on::<serde_json::Value, _, _>("server_stopped", move |_payload, _ctx| {
            let mgr = stop_mgr.clone();
            async move {
                mgr.save_all_scrollback().await;
                Ok(())
            }
        }));

    init(addon).await
}
