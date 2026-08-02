mod git;
mod github;
mod handlers;
mod status;
mod types;

use serde_json::json;
use zem_addon_sdk::{init, Action, Addon, Event, Pane};

use handlers::*;
use status::{set_idle_status, setup_git_watcher, update_status_bar};

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let addon =
        Addon::new()
            .id("com.zem.version-control")
            .name("version-control")
            .version("1.0.0")
            .description("Git integration")
            .min_zem_version("0.1.0")
            .author("zem")
            .action(
                Action::new("git_branch")
                    .title("Git Branch")
                    .icon("nerd:code-branch")
                    .description("Current git branch name")
                    .on_execute(|payload, ctx| {
                        let payload = payload.map(|s| s.to_string());
                        let mut ctx = ctx.clone();
                        async move {
                            handle_checkout_branch_from_status(payload.as_deref(), &mut ctx).await
                        }
                    }),
            )
            .action(
                Action::new("git_changes")
                    .title("Git Changes")
                    .icon("nerd:pencil")
                    .description("Number of uncommitted changes")
                    .on_execute(|_, _| async {
                        Ok(serde_json::json!({"open_pane": "version-control"}))
                    }),
            )
            .action(
                Action::new("git_remote_status")
                    .title("Remote Status")
                    .icon("nerd:cloud-upload-alt")
                    .description("Ahead/behind vs upstream branch"),
            )
            .event(Event::on(
                "cwd_changed",
                |payload: serde_json::Value, ctx| {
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
                },
            ))
            .on_startup(|_payload, ctx| {
                let ctx = ctx.clone();
                async move {
                    set_idle_status(&ctx).await;
                    Ok(())
                }
            })
            .pane(
                Pane::new("version-control")
                    .query("get_status", |payload, ctx| {
                        let payload = payload.map(|s| s.to_string());
                        let ctx = ctx.clone();
                        async move { handle_get_status(payload.as_deref(), &ctx).await }
                    })
                    .mutation("stage_file", |payload, ctx| {
                        let payload = payload.map(|s| s.to_string());
                        let ctx = ctx.clone();
                        async move { handle_stage_file(payload.as_deref(), &ctx).await }
                    })
                    .mutation("unstage_file", |payload, ctx| {
                        let payload = payload.map(|s| s.to_string());
                        let ctx = ctx.clone();
                        async move { handle_unstage_file(payload.as_deref(), &ctx).await }
                    })
                    .mutation("stage_all", |payload, ctx| {
                        let payload = payload.map(|s| s.to_string());
                        let ctx = ctx.clone();
                        async move { handle_stage_all(payload.as_deref(), &ctx).await }
                    })
                    .mutation("unstage_all", |payload, ctx| {
                        let payload = payload.map(|s| s.to_string());
                        let ctx = ctx.clone();
                        async move { handle_unstage_all(payload.as_deref(), &ctx).await }
                    })
                    .mutation("discard_file", |payload, ctx| {
                        let payload = payload.map(|s| s.to_string());
                        let ctx = ctx.clone();
                        async move { handle_discard_file(payload.as_deref(), &ctx).await }
                    })
                    .mutation("commit", |payload, ctx| {
                        let payload = payload.map(|s| s.to_string());
                        let ctx = ctx.clone();
                        async move { handle_commit(payload.as_deref(), &ctx).await }
                    })
                    .query("get_log", |payload, ctx| {
                        let payload = payload.map(|s| s.to_string());
                        let ctx = ctx.clone();
                        async move { handle_get_log(payload.as_deref(), &ctx).await }
                    })
                    .query("get_diff", |payload, ctx| {
                        let payload = payload.map(|s| s.to_string());
                        let ctx = ctx.clone();
                        async move { handle_get_diff(payload.as_deref(), &ctx).await }
                    })
                    .query("get_diff_stats", |payload, ctx| {
                        let payload = payload.map(|s| s.to_string());
                        let ctx = ctx.clone();
                        async move { handle_get_diff_stats(payload.as_deref(), &ctx).await }
                    })
                    .query("get_file_contents", |payload, ctx| {
                        let payload = payload.map(|s| s.to_string());
                        let ctx = ctx.clone();
                        async move { handle_get_file_contents(payload.as_deref(), &ctx).await }
                    })
                    .query("get_conflict_file", |payload, ctx| {
                        let payload = payload.map(|s| s.to_string());
                        let ctx = ctx.clone();
                        async move { handle_get_conflict_file(payload.as_deref(), &ctx).await }
                    })
                    .mutation("resolve_conflict", |payload, ctx| {
                        let payload = payload.map(|s| s.to_string());
                        let ctx = ctx.clone();
                        async move { handle_resolve_conflict(payload.as_deref(), &ctx).await }
                    })
                    .mutation("create_branch", |payload, ctx| {
                        let payload = payload.map(|s| s.to_string());
                        let ctx = ctx.clone();
                        async move { handle_create_branch(payload.as_deref(), &ctx).await }
                    })
                    .mutation("checkout_branch", |payload, ctx| {
                        let payload = payload.map(|s| s.to_string());
                        let ctx = ctx.clone();
                        async move { handle_checkout_branch(payload.as_deref(), &ctx).await }
                    })
                    .mutation("delete_branch", |payload, ctx| {
                        let payload = payload.map(|s| s.to_string());
                        let ctx = ctx.clone();
                        async move { handle_delete_branch(payload.as_deref(), &ctx).await }
                    })
                    .query("list_branches", |payload, ctx| {
                        let payload = payload.map(|s| s.to_string());
                        let ctx = ctx.clone();
                        async move { handle_list_branches(payload.as_deref(), &ctx).await }
                    })
                    .mutation("push", |payload, ctx| {
                        let payload = payload.map(|s| s.to_string());
                        let ctx = ctx.clone();
                        async move { handle_push(payload.as_deref(), &ctx).await }
                    })
                    .mutation("pull", |payload, ctx| {
                        let payload = payload.map(|s| s.to_string());
                        let ctx = ctx.clone();
                        async move { handle_pull(payload.as_deref(), &ctx).await }
                    })
                    .mutation("fetch", |payload, ctx| {
                        let payload = payload.map(|s| s.to_string());
                        let ctx = ctx.clone();
                        async move { handle_fetch(payload.as_deref(), &ctx).await }
                    })
                    .query("get_stashes", |payload, ctx| {
                        let payload = payload.map(|s| s.to_string());
                        let ctx = ctx.clone();
                        async move { handle_get_stashes(payload.as_deref(), &ctx).await }
                    })
                    .mutation("create_stash", |payload, ctx| {
                        let payload = payload.map(|s| s.to_string());
                        let ctx = ctx.clone();
                        async move { handle_create_stash(payload.as_deref(), &ctx).await }
                    })
                    .mutation("pop_stash", |payload, ctx| {
                        let payload = payload.map(|s| s.to_string());
                        let ctx = ctx.clone();
                        async move { handle_pop_stash(payload.as_deref(), &ctx).await }
                    })
                    .mutation("drop_stash", |payload, ctx| {
                        let payload = payload.map(|s| s.to_string());
                        let ctx = ctx.clone();
                        async move { handle_drop_stash(payload.as_deref(), &ctx).await }
                    })
                    .query("github_status", |payload, ctx| {
                        let payload = payload.map(|s| s.to_string());
                        let ctx = ctx.clone();
                        async move { handle_github_status(payload.as_deref(), &ctx).await }
                    })
                    .query("github_pulls", |payload, ctx| {
                        let payload = payload.map(|s| s.to_string());
                        let ctx = ctx.clone();
                        async move { handle_github_pulls(payload.as_deref(), &ctx).await }
                    })
                    .query("github_issues", |payload, ctx| {
                        let payload = payload.map(|s| s.to_string());
                        let ctx = ctx.clone();
                        async move { handle_github_issues(payload.as_deref(), &ctx).await }
                    })
                    .query("github_pull_details", |payload, ctx| {
                        let payload = payload.map(|s| s.to_string());
                        let ctx = ctx.clone();
                        async move { handle_github_pull_details(payload.as_deref(), &ctx).await }
                    })
                    .mutation("github_create_pr", |payload, ctx| {
                        let payload = payload.map(|s| s.to_string());
                        let ctx = ctx.clone();
                        async move { handle_github_create_pr(payload.as_deref(), &ctx).await }
                    })
                    .mutation("github_update_pr", |payload, ctx| {
                        let payload = payload.map(|s| s.to_string());
                        let ctx = ctx.clone();
                        async move { handle_github_update_pr(payload.as_deref(), &ctx).await }
                    })
                    .mutation("github_merge_pr", |payload, ctx| {
                        let payload = payload.map(|s| s.to_string());
                        let ctx = ctx.clone();
                        async move { handle_github_merge_pr(payload.as_deref(), &ctx).await }
                    })
                    .mutation("github_checkout_pr", |payload, ctx| {
                        let payload = payload.map(|s| s.to_string());
                        let ctx = ctx.clone();
                        async move { handle_github_checkout_pr(payload.as_deref(), &ctx).await }
                    })
                    .mutation("github_set_token", |payload, ctx| {
                        let payload = payload.map(|s| s.to_string());
                        let ctx = ctx.clone();
                        async move { handle_github_set_token(payload.as_deref(), &ctx).await }
                    })
                    .mutation("github_clear_token", |payload, ctx| {
                        let payload = payload.map(|s| s.to_string());
                        let ctx = ctx.clone();
                        async move { handle_github_clear_token(payload.as_deref(), &ctx).await }
                    })
                    .on_create(|_pane_id, cwd, _extra, ctx| {
                        let ctx = ctx.clone();
                        let cwd = if cwd.is_empty() {
                            ctx.cwd().to_string()
                        } else {
                            cwd.to_string()
                        };
                        async move {
                            let _ = ctx.set_extra(&json!({"cwd": cwd})).await;
                            if !cwd.is_empty() {
                                update_status_bar(&ctx, &cwd).await;
                                setup_git_watcher(&cwd, &ctx);
                            }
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
                                .unwrap_or(ctx.cwd())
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
