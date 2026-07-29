mod git;
mod github;
mod handlers;
mod status;
mod types;

use serde_json::json;
use zem_addon_sdk::{init, Addon, Command, ConfigField, Event, Pane, Action};

use handlers::*;
use status::{set_idle_status, setup_git_watcher, update_status_bar};

macro_rules! cmd {
    ($name:expr, $handler:ident) => {
        Command::new($name, |payload, _ctx| {
            let payload = payload.map(|s| s.to_string());
            async move { $handler(payload.as_deref()).await }
        })
    };
    ($name:expr, $handler:ident, ctx) => {
        Command::new($name, |payload, ctx| {
            let payload = payload.map(|s| s.to_string());
            let mut ctx = ctx.clone();
            async move { $handler(payload.as_deref(), &mut ctx).await }
        })
    };
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let addon = Addon::new()
        .id("com.zem.version-control")
        .name("version-control")
        .version("1.0.0")
        .description("Git and GitHub integration")
        .min_zem_version("0.1.0")
        .author("zem")
        .action(Action::new("git_branch").title("Git Branch").icon("nerd:code-branch").description("Current git branch name"))
        .action(Action::new("git_changes").title("Git Changes").icon("nerd:pencil").description("Number of uncommitted changes"))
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
        .config(
            ConfigField::new("github_token")
                .label("GitHub Token")
                .field_type("string")
                .default("")
                .description("GitHub personal access token for API access"),
        )
        .command(cmd!("get_status", handle_get_status).title("Get Status").icon("📊"))
        .command(cmd!("stage_file", handle_stage_file).title("Stage File").icon("➕"))
        .command(cmd!("unstage_file", handle_unstage_file).title("Unstage File").icon("➖"))
        .command(cmd!("stage_all", handle_stage_all).title("Stage All").icon("➕➕"))
        .command(cmd!("unstage_all", handle_unstage_all).title("Unstage All").icon("➖➖"))
        .command(cmd!("discard_file", handle_discard_file).title("Discard Changes").icon("🗑️"))
        .command(cmd!("commit", handle_commit).title("Commit").icon("✅"))
        .command(cmd!("get_log", handle_get_log).title("Get Log").icon("📜"))
        .command(cmd!("get_diff", handle_get_diff).title("Get Diff").icon("📝"))
        .command(cmd!("get_diff_stats", handle_get_diff_stats).title("Get Diff Stats").icon("📈"))
        .command(cmd!("create_branch", handle_create_branch).title("Create Branch").icon("🌿"))
        .command(cmd!("checkout_branch", handle_checkout_branch).title("Checkout Branch").icon("🔀"))
        .command(cmd!("delete_branch", handle_delete_branch).title("Delete Branch").icon("🗑️"))
        .command(cmd!("list_branches", handle_list_branches).title("List Branches").icon("📋"))
        .command(cmd!("push", handle_push).title("Push").icon("⬆️"))
        .command(cmd!("pull", handle_pull).title("Pull").icon("⬇️"))
        .command(cmd!("fetch", handle_fetch).title("Fetch").icon("🔄"))
        .command(cmd!("get_stashes", handle_get_stashes).title("Get Stashes").icon("📦"))
        .command(cmd!("create_stash", handle_create_stash).title("Create Stash").icon("📦"))
        .command(cmd!("pop_stash", handle_pop_stash).title("Pop Stash").icon("📦"))
        .command(cmd!("drop_stash", handle_drop_stash).title("Drop Stash").icon("🗑️"))
        .command(cmd!("refresh_status", handle_refresh_status, ctx).title("Refresh Status").icon("🔄"))
        .command(cmd!("checkout_branch_from_status", handle_checkout_branch_from_status, ctx).title("Checkout Branch").icon("🔀"))
        .command(cmd!("open_version_control_pane", handle_open_vc_pane).title("Version Control").icon("🔀"))
        .command(cmd!("github_check_auth", handle_github_check_auth, ctx).title("Check GitHub Auth").icon("🔑"))
        .command(cmd!("github_list_prs", handle_github_list_prs, ctx).title("List PRs").icon("📋"))
        .command(cmd!("github_get_pr_details", handle_github_get_pr_details, ctx).title("Get PR Details").icon("📋"))
        .command(cmd!("github_create_pr", handle_github_create_pr, ctx).title("Create PR").icon("🆕"))
        .command(cmd!("github_merge_pr", handle_github_merge_pr, ctx).title("Merge PR").icon("🔀"))
        .command(cmd!("github_close_pr", handle_github_close_pr, ctx).title("Close PR").icon("❌"))
        .command(cmd!("github_add_pr_comment", handle_github_add_pr_comment, ctx).title("Comment on PR").icon("💬"))
        .command(cmd!("github_list_issues", handle_github_list_issues, ctx).title("List Issues").icon("🐛"))
        .command(cmd!("github_list_workflows", handle_github_list_workflows, ctx).title("List Workflows").icon("⚙️"))
        .command(cmd!("github_list_workflow_runs", handle_github_list_workflow_runs, ctx).title("List Workflow Runs").icon("⚙️"))
        .pane(
            Pane::new("version-control")
                .command(cmd!("get_status", handle_get_status))
                .command(cmd!("stage_file", handle_stage_file))
                .command(cmd!("unstage_file", handle_unstage_file))
                .command(cmd!("stage_all", handle_stage_all))
                .command(cmd!("unstage_all", handle_unstage_all))
                .command(cmd!("commit", handle_commit))
                .command(cmd!("get_diff", handle_get_diff))
                .command(cmd!("get_diff_stats", handle_get_diff_stats))
                .command(cmd!("checkout_branch", handle_checkout_branch))
                .command(cmd!("create_branch", handle_create_branch))
                .command(cmd!("push", handle_push))
                .command(cmd!("pull", handle_pull))
                .command(cmd!("fetch", handle_fetch))
                .command(cmd!("get_log", handle_get_log))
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
