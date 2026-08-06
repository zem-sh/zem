mod actions;
mod config;
mod constants;
mod pane;
mod settings;
mod status;

use zem_addon_sdk::{init, Addon, AddonContext, Event};

/// Extract `cwd` + `workspace_id` from either `cwd_changed` or
/// `project_cwd_changed` payloads and re-render the current directory item.
async fn update_cwd_from_event(payload: &serde_json::Value, ctx: &AddonContext) {
    let cwd = payload.get("cwd").and_then(|v| v.as_str()).unwrap_or("");
    let workspace_id = payload
        .get("workspace_id")
        .and_then(|v| v.as_i64())
        .unwrap_or(0) as i32;
    status::update_cwd(ctx, cwd, workspace_id).await;
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let addon = Addon::new()
        .id("com.zem.general")
        .name("general")
        .version("1.0.0")
        .description("General purpose addon with time, date, and working directory status items")
        .min_zem_version("0.0.1")
        .author("zem")
        .action(actions::server_time())
        .action(actions::server_date())
        .action(actions::current_dir())
        // On project focus: show the newly focused project's working directory.
        .event(Event::on(
            "cwd_changed",
            |payload: serde_json::Value, ctx| {
                let ctx = ctx.clone();
                async move {
                    update_cwd_from_event(&payload, &ctx).await;
                    Ok(())
                }
            },
        ))
        // On a project's working directory being changed in settings: update
        // the display live (dedicated event, separate from project_updated).
        .event(Event::on(
            "project_cwd_changed",
            |payload: serde_json::Value, ctx| {
                let ctx = ctx.clone();
                async move {
                    update_cwd_from_event(&payload, &ctx).await;
                    Ok(())
                }
            },
        ))
        .pane(pane::general_pane())
        .on_startup(|ctx| {
            let ctx = ctx.clone();
            async move {
                status::update_cwd(&ctx, "", 0).await;
                status::refresh_all(&ctx).await;
                status::spawn_refresh_task(ctx);
                Ok(())
            }
        })
        .config(config::time_format_field())
        .config(config::date_format_field());

    init(addon).await
}
