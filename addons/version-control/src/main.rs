mod git;
mod handlers;
mod status;
mod types;

use serde_json::json;
use zem_addon_sdk::{init, Addon, Command, Event, Pane, Action};

use handlers::*;
use status::{set_idle_status, setup_git_watcher, update_status_bar};

macro_rules! cmd {
    ($name:expr, $handler:ident) => {
        Command::mutation($name, |payload, _ctx| {
            let payload = payload.map(|s| s.to_string());
            async move { $handler(payload.as_deref()).await }
        })
    };
    ($name:expr, $handler:ident, ctx) => {
        Command::mutation($name, |payload, ctx| {
            let payload = payload.map(|s| s.to_string());
            let mut ctx = ctx.clone();
            async move { $handler(payload.as_deref(), &mut ctx).await }
        })
    };
}

macro_rules! cmd_query {
    ($name:expr, $handler:ident) => {
        Command::query($name, |payload, _ctx| {
            let payload = payload.map(|s| s.to_string());
            async move { $handler(payload.as_deref()).await }
        })
    };
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let addon = Addon::new()
        .id("com.zem.version-control")
        .name("version-control")
        .version("1.0.0")
        .description("Git integration")
        .min_zem_version("0.1.0")
        .author("zem")
        .action(Action::new("git_branch").title("Git Branch").icon("nerd:code-branch").description("Current git branch name"))
        .action(Action::new("git_changes").title("Git Changes").icon("nerd:pencil").description("Number of uncommitted changes"))
        .action(Action::new("git_remote_status").title("Remote Status").icon("nerd:cloud-upload-alt").description("Ahead/behind vs upstream branch"))
        .action(
            Action::new("open_version_control_pane")
                .title("Version Control")
                .icon("nerd:code-branch")
                .description("Open the version control pane")
                .on_execute(|_, _| async { Ok(serde_json::json!({"success": true})) }),
        )
        .action(
            Action::new("checkout_branch_from_status")
                .title("Switch Branch")
                .icon("nerd:code-branch")
                .description("Checkout a different branch")
                .on_execute(|payload, ctx| {
                    let payload = payload.map(|s| s.to_string());
                    let mut ctx = ctx.clone();
                    async move { handle_checkout_branch_from_status(payload.as_deref(), &mut ctx).await }
                }),
        )
        .action(
            Action::new("refresh_status")
                .title("Refresh Status")
                .icon("nerd:sync")
                .description("Refresh git status display")
                .on_execute(|payload, ctx| {
                    let payload = payload.map(|s| s.to_string());
                    let mut ctx = ctx.clone();
                    async move { handle_refresh_status(payload.as_deref(), &mut ctx).await }
                }),
        )
        .event(Event::on("cwd_changed", |payload: serde_json::Value, ctx| {
            let ctx = ctx.clone();
            async move {
                if let Some(cwd) = payload.get("cwd").and_then(|v| v.as_str()) {
                    if !cwd.is_empty() {
                        update_status_bar(&ctx, cwd).await;
                        setup_git_watcher(cwd, &ctx);
                    } else {
                        set_idle_status(&ctx).await;
                    }
                }
                Ok(())
            }
        }))
        .on_startup(|_payload, ctx| {
            let ctx = ctx.clone();
            async move {
                set_idle_status(&ctx).await;
                Ok(())
            }
        })
        .pane(
            Pane::new("version-control")
                .command(cmd_query!("get_status", handle_get_status))
                .command(cmd!("stage_file", handle_stage_file))
                .command(cmd!("unstage_file", handle_unstage_file))
                .command(cmd!("stage_all", handle_stage_all))
                .command(cmd!("unstage_all", handle_unstage_all))
                .command(cmd!("discard_file", handle_discard_file))
                .command(cmd!("commit", handle_commit))
                .command(cmd_query!("get_log", handle_get_log))
                .command(cmd_query!("get_diff", handle_get_diff))
                .command(cmd_query!("get_diff_stats", handle_get_diff_stats))
                .command(cmd!("create_branch", handle_create_branch))
                .command(cmd!("checkout_branch", handle_checkout_branch))
                .command(cmd!("delete_branch", handle_delete_branch))
                .command(cmd_query!("list_branches", handle_list_branches))
                .command(cmd!("push", handle_push))
                .command(cmd!("pull", handle_pull))
                .command(cmd!("fetch", handle_fetch))
                .command(cmd_query!("get_stashes", handle_get_stashes))
                .command(cmd!("create_stash", handle_create_stash))
                .command(cmd!("pop_stash", handle_pop_stash))
                .command(cmd!("drop_stash", handle_drop_stash))
                .on_create(|_pane_id, cwd, _extra, ctx| {
                    let ctx = ctx.clone();
                    let cwd = cwd.to_string();
                    async move {
                        let _ = ctx.set_extra(&json!({"cwd": cwd})).await;
                        update_status_bar(&ctx, &cwd).await;
                        Ok(json!({"success": true}))
                    }
                })
                .on_attach(|_pane_id, ctx| {
                    let ctx = ctx.clone();
                    async move {
                        let extra = ctx.get_extra_json().await.unwrap_or(json!({}));
                        let cwd = extra
                            .get("cwd")
                            .and_then(|v| v.as_str())
                            .unwrap_or("")
                            .to_string();
                        if !cwd.is_empty() {
                            update_status_bar(&ctx, &cwd).await;
                        }
                        Ok(())
                    }
                }),
        );

    init(addon).await
}
