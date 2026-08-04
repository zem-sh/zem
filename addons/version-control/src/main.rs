mod actions;
mod git;
mod github;
mod handlers;
mod pane;
mod status;
mod types;
mod wrap;

use zem_addon_sdk::{init, Addon, Event};

use status::{set_idle_status, setup_git_watcher, update_status_bar};

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let addon = Addon::new()
        .id("com.zem.version-control")
        .name("version-control")
        .version("1.0.0")
        .description("Git integration")
        .min_zem_version("0.1.0")
        .author("zem")
        .action(actions::git_branch())
        .action(actions::git_changes())
        .action(actions::git_remote_status())
        .event(Event::on(
            "cwd_changed",
            |payload: serde_json::Value, ctx| {
                let ctx = ctx.clone();
                async move {
                    if let Some(cwd) = payload.get("cwd").and_then(|v| v.as_str()) {
                        let workspace_id = payload.get("workspace_id").and_then(|v| v.as_i64()).unwrap_or(0) as i32;
                        if !cwd.is_empty() {
                            update_status_bar(&ctx, cwd, workspace_id).await;
                            setup_git_watcher(cwd, &ctx, workspace_id);
                        } else {
                            set_idle_status(&ctx, workspace_id).await;
                        }
                    }
                    Ok(())
                }
            },
        ))
        .on_startup(|ctx| {
            let ctx = ctx.clone();
            async move {
                set_idle_status(&ctx, 0).await;
                Ok(())
            }
        })
        .pane(pane::version_control_pane());

    init(addon).await
}
