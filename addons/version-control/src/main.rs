mod git;
mod github;

use notify::{Config, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use serde_json::json;
use std::sync::Mutex as StdMutex;
use zem_addon_sdk::{init, Addon, Command, ConfigField, Event, Pane, Status};

static CURRENT_CWD: StdMutex<String> = StdMutex::new(String::new());
static GIT_WATCHER: StdMutex<Option<RecommendedWatcher>> = StdMutex::new(None);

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
        .status(Status::new("git_branch"))
        .status(Status::new("git_changes"))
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
        // Global commands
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
        .command(Command::new("open_version_control_pane", |_payload, _ctx| {
            async move { Ok(json!({"success": true})) }
        }).title("Version Control").icon("🔀"))
        .command(Command::new("checkout_branch_from_status", |payload, ctx| {
            let payload = payload.map(|s| s.to_string());
            let mut ctx = ctx.clone();
            async move { handle_checkout_branch_from_status(payload.as_deref(), &mut ctx).await }
        }).title("Checkout Branch").icon("🔀"))
        // GitHub commands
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
        // Pane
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

fn setup_git_watcher(cwd: &str, ctx: &zem_addon_sdk::AddonContext) {
    let ctx = ctx.clone();
    let cwd = cwd.to_string();

    *GIT_WATCHER.lock().unwrap() = None;

    let git_head = std::path::Path::new(&cwd).join(".git").join("HEAD");
    if !git_head.exists() {
        return;
    }

    let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel();

    let mut watcher = match RecommendedWatcher::new(
        move |res: Result<notify::Event, notify::Error>| {
            if let Ok(event) = res {
                if matches!(event.kind, EventKind::Modify(_) | EventKind::Create(_)) {
                    let _ = tx.send(());
                }
            }
        },
        Config::default(),
    ) {
        Ok(w) => w,
        Err(e) => {
            tracing::warn!("Failed to create git watcher: {}", e);
            return;
        }
    };

    if watcher.watch(&git_head, RecursiveMode::NonRecursive).is_err() {
        return;
    }

    *GIT_WATCHER.lock().unwrap() = Some(watcher);

    tokio::spawn(async move {
        while rx.recv().await.is_some() {
            update_status_bar(&ctx, &cwd).await;
        }
    });
}

async fn set_idle_status(ctx: &zem_addon_sdk::AddonContext) {
    let _ = ctx.set_addon_status("git_branch", &serde_json::json!({
        "view": [
            {"type": "icon", "value": "nerd:code-branch", "color": "#6B7280"},
            {"type": "text", "value": "idle", "color": "#6B7280"}
        ],
        "action": {"type": "click", "command": "open_version_control_pane"}
    })).await;
    let _ = ctx.set_addon_status("git_changes", &serde_json::json!({
        "view": [
            {"type": "text", "value": "", "color": "#6B7280"}
        ],
        "action": {"type": "click", "command": "open_version_control_pane"}
    })).await;
}

async fn update_status_bar(ctx: &zem_addon_sdk::AddonContext, cwd: &str) {
    if cwd.is_empty() {
        return;
    }

    let _ = CURRENT_CWD.lock().map(|mut c| *c = cwd.to_string());

    let branches = git::git_branches(cwd.to_string()).unwrap_or_default();

    match git::git_status(cwd.to_string()) {
        Ok(status) => {
            let staged = status.files.iter().filter(|f| f.staged).count();
            let modified = status
                .files
                .iter()
                .filter(|f| !f.staged && matches!(f.status, git::FileStatus::Modified))
                .count();
            let untracked = status
                .files
                .iter()
                .filter(|f| !f.staged && matches!(f.status, git::FileStatus::Untracked))
                .count();

            let branch_options: Vec<serde_json::Value> = branches.iter().map(|b| json!({
                "value": b,
                "label": b
            })).collect();

            let _ = ctx
                .set_addon_status(
                    "git_branch",
                    &json!({
                        "view": [
                            {"type": "icon", "value": "nerd:code-branch"},
                            {"type": "text", "value": &status.branch}
                        ],
                        "action": {
                            "type": "select",
                            "command": "checkout_branch_from_status",
                            "current_value": &status.branch,
                            "options": branch_options
                        }
                    }),
                )
                .await;

            let mut changes_text = String::new();
            if staged > 0 {
                changes_text.push_str(&format!("●{}", staged));
            }
            if modified > 0 {
                if !changes_text.is_empty() {
                    changes_text.push(' ');
                }
                changes_text.push_str(&format!("○{}", modified));
            }
            if untracked > 0 {
                if !changes_text.is_empty() {
                    changes_text.push(' ');
                }
                changes_text.push_str(&format!("?{}", untracked));
            }
            if changes_text.is_empty() {
                changes_text = "✓ clean".to_string();
            }

            let changes_color = if staged > 0 || modified > 0 {
                "#F59E0B"
            } else {
                "#10B981"
            };

            let _ = ctx
                .set_addon_status(
                    "git_changes",
                    &json!({
                        "view": [
                            {"type": "text", "value": &changes_text, "color": changes_color}
                        ],
                        "action": {"type": "click", "command": "open_version_control_pane"}
                    }),
                )
                .await;
        }
        Err(_) => {
            let _ = ctx
                .set_addon_status(
                    "git_branch",
                    &json!({
                        "view": [
                            {"type": "icon", "value": "nerd:code-branch", "color": "#6B7280"},
                            {"type": "text", "value": "no repo", "color": "#6B7280"}
                        ],
                        "action": {"type": "click", "command": "open_version_control_pane"}
                    }),
                )
                .await;

            let _ = ctx
                .set_addon_status(
                    "git_changes",
                    &json!({
                        "view": [
                            {"type": "text", "value": "", "color": "#6B7280"}
                        ],
                        "action": {"type": "click", "command": "open_version_control_pane"}
                    }),
                )
                .await;
        }
    }
}

// ---------------------------------------------------------------------------
// Payload types
// ---------------------------------------------------------------------------

#[derive(serde::Deserialize)]
struct CwdPayload {
    cwd: String,
}

#[derive(serde::Deserialize)]
struct FilePayload {
    cwd: String,
    file: String,
}

#[derive(serde::Deserialize)]
struct CommitPayload {
    cwd: String,
    message: String,
}

#[derive(serde::Deserialize)]
struct DiffPayload {
    cwd: String,
    file: String,
    #[serde(default)]
    staged: bool,
}

#[derive(serde::Deserialize)]
struct BranchPayload {
    cwd: String,
    branch: String,
}

#[derive(serde::Deserialize)]
struct CreateBranchPayload {
    cwd: String,
    name: String,
    #[serde(default)]
    from: Option<String>,
}

#[derive(serde::Deserialize)]
struct RemotePayload {
    cwd: String,
    #[serde(default)]
    remote: Option<String>,
    #[serde(default)]
    branch: Option<String>,
}

#[derive(serde::Deserialize)]
struct StashPayload {
    cwd: String,
    #[serde(default)]
    message: Option<String>,
    #[serde(default)]
    include_untracked: bool,
    #[serde(default)]
    files: Option<Vec<String>>,
}

#[derive(serde::Deserialize)]
struct StashIndexPayload {
    cwd: String,
    index: usize,
}

#[derive(serde::Deserialize)]
struct LogPayload {
    cwd: String,
    #[serde(default)]
    limit: Option<u32>,
    #[serde(default)]
    skip: Option<u32>,
}

#[derive(serde::Deserialize)]
struct RefreshPayload {
    cwd: String,
}

#[derive(serde::Deserialize)]
struct PrNumberPayload {
    cwd: String,
    pr_number: i64,
}

#[derive(serde::Deserialize)]
struct CreatePrPayload {
    cwd: String,
    title: String,
    #[serde(default)]
    body: Option<String>,
    head: String,
    base: String,
}

#[derive(serde::Deserialize)]
struct MergePrPayload {
    cwd: String,
    pr_number: i64,
    #[serde(default)]
    method: Option<String>,
}

#[derive(serde::Deserialize)]
struct PrCommentPayload {
    cwd: String,
    pr_number: i64,
    body: String,
}

#[derive(serde::Deserialize)]
struct ListPrsPayload {
    cwd: String,
    #[serde(default)]
    filter: Option<String>,
}

#[derive(serde::Deserialize)]
struct ListIssuesPayload {
    cwd: String,
    #[serde(default)]
    state: Option<String>,
}

#[derive(serde::Deserialize)]
struct WorkflowRunsPayload {
    cwd: String,
    #[serde(default)]
    per_page: Option<u32>,
}

// ---------------------------------------------------------------------------
// Git command handlers
// ---------------------------------------------------------------------------

fn parse_payload<T: serde::de::DeserializeOwned>(payload: Option<&str>) -> Result<T, String> {
    serde_json::from_str(payload.unwrap_or("{}")).map_err(|e| format!("invalid payload: {}", e))
}

async fn handle_get_status(payload: Option<&str>) -> Result<serde_json::Value, String> {
    let p: CwdPayload = parse_payload(payload)?;
    let status = git::git_status(p.cwd)?;
    serde_json::to_value(status).map_err(|e| e.to_string())
}

async fn handle_stage_file(payload: Option<&str>) -> Result<serde_json::Value, String> {
    let p: FilePayload = parse_payload(payload)?;
    git::git_add(p.cwd, p.file)?;
    Ok(json!({"success": true}))
}

async fn handle_unstage_file(payload: Option<&str>) -> Result<serde_json::Value, String> {
    let p: FilePayload = parse_payload(payload)?;
    git::git_reset(p.cwd, p.file)?;
    Ok(json!({"success": true}))
}

async fn handle_stage_all(payload: Option<&str>) -> Result<serde_json::Value, String> {
    let p: CwdPayload = parse_payload(payload)?;
    git::git_add_all(p.cwd)?;
    Ok(json!({"success": true}))
}

async fn handle_unstage_all(payload: Option<&str>) -> Result<serde_json::Value, String> {
    let p: CwdPayload = parse_payload(payload)?;
    git::git_reset_all(p.cwd)?;
    Ok(json!({"success": true}))
}

async fn handle_discard_file(payload: Option<&str>) -> Result<serde_json::Value, String> {
    let p: FilePayload = parse_payload(payload)?;
    git::git_discard_file_changes(p.cwd, p.file)?;
    Ok(json!({"success": true}))
}

async fn handle_commit(payload: Option<&str>) -> Result<serde_json::Value, String> {
    let p: CommitPayload = parse_payload(payload)?;
    git::git_commit(p.cwd, p.message)?;
    Ok(json!({"success": true}))
}

async fn handle_get_log(payload: Option<&str>) -> Result<serde_json::Value, String> {
    let p: LogPayload = parse_payload(payload)?;
    let log = git::git_log(p.cwd, p.limit, p.skip)?;
    serde_json::to_value(log).map_err(|e| e.to_string())
}

async fn handle_get_diff(payload: Option<&str>) -> Result<serde_json::Value, String> {
    let p: DiffPayload = parse_payload(payload)?;
    let diff = git::git_diff_file(p.cwd, p.file, p.staged)?;
    serde_json::to_value(diff).map_err(|e| e.to_string())
}

async fn handle_get_diff_stats(payload: Option<&str>) -> Result<serde_json::Value, String> {
    let p: CwdPayload = parse_payload(payload)?;
    let stats = git::git_status_diff_stats(p.cwd)?;
    serde_json::to_value(stats).map_err(|e| e.to_string())
}

async fn handle_create_branch(payload: Option<&str>) -> Result<serde_json::Value, String> {
    let p: CreateBranchPayload = parse_payload(payload)?;
    git::git_create_branch(p.cwd, p.name, p.from)?;
    Ok(json!({"success": true}))
}

async fn handle_checkout_branch(payload: Option<&str>) -> Result<serde_json::Value, String> {
    let p: BranchPayload = parse_payload(payload)?;
    let result = git::git_checkout(p.cwd, p.branch)?;
    serde_json::to_value(result).map_err(|e| e.to_string())
}

async fn handle_checkout_branch_from_status(
    payload: Option<&str>,
    ctx: &mut zem_addon_sdk::AddonContext,
) -> Result<serde_json::Value, String> {
    let p: serde_json::Value = serde_json::from_str(payload.unwrap_or("{}"))
        .map_err(|e| format!("invalid payload: {}", e))?;
    let branch = p.get("format").and_then(|v| v.as_str()).unwrap_or("");
    if branch.is_empty() {
        return Err("branch name is required".to_string());
    }

    let cwd = CURRENT_CWD.lock().map_err(|e| e.to_string())?.clone();
    if cwd.is_empty() {
        return Err("no working directory".to_string());
    }

    let result = git::git_checkout(cwd.clone(), branch.to_string())?;
    update_status_bar(ctx, &cwd).await;
    serde_json::to_value(result).map_err(|e| e.to_string())
}

async fn handle_delete_branch(payload: Option<&str>) -> Result<serde_json::Value, String> {
    let p: BranchPayload = parse_payload(payload)?;
    git::git_delete_branch(p.cwd, p.branch)?;
    Ok(json!({"success": true}))
}

async fn handle_list_branches(payload: Option<&str>) -> Result<serde_json::Value, String> {
    let p: CwdPayload = parse_payload(payload)?;
    let branches = git::git_branches(p.cwd)?;
    serde_json::to_value(branches).map_err(|e| e.to_string())
}

async fn handle_push(payload: Option<&str>) -> Result<serde_json::Value, String> {
    let p: RemotePayload = parse_payload(payload)?;
    let remote = p.remote.unwrap_or_else(|| "origin".to_string());
    git::git_push(p.cwd, p.branch, remote)?;
    Ok(json!({"success": true}))
}

async fn handle_pull(payload: Option<&str>) -> Result<serde_json::Value, String> {
    let p: RemotePayload = parse_payload(payload)?;
    let remote = p.remote.unwrap_or_else(|| "origin".to_string());
    git::git_pull(p.cwd, p.branch, remote)?;
    Ok(json!({"success": true}))
}

async fn handle_fetch(payload: Option<&str>) -> Result<serde_json::Value, String> {
    let p: RemotePayload = parse_payload(payload)?;
    git::git_fetch(p.cwd, p.remote)?;
    Ok(json!({"success": true}))
}

async fn handle_get_stashes(payload: Option<&str>) -> Result<serde_json::Value, String> {
    let p: CwdPayload = parse_payload(payload)?;
    let stashes = git::git_get_stashes(p.cwd)?;
    serde_json::to_value(stashes).map_err(|e| e.to_string())
}

async fn handle_create_stash(payload: Option<&str>) -> Result<serde_json::Value, String> {
    let p: StashPayload = parse_payload(payload)?;
    git::git_create_stash(p.cwd, p.message, p.include_untracked, p.files)?;
    Ok(json!({"success": true}))
}

async fn handle_pop_stash(payload: Option<&str>) -> Result<serde_json::Value, String> {
    let p: StashIndexPayload = parse_payload(payload)?;
    git::git_pop_stash(p.cwd, Some(p.index))?;
    Ok(json!({"success": true}))
}

async fn handle_drop_stash(payload: Option<&str>) -> Result<serde_json::Value, String> {
    let p: StashIndexPayload = parse_payload(payload)?;
    git::git_drop_stash(p.cwd, p.index)?;
    Ok(json!({"success": true}))
}

async fn handle_refresh_status(
    payload: Option<&str>,
    ctx: &mut zem_addon_sdk::AddonContext,
) -> Result<serde_json::Value, String> {
    let p: RefreshPayload = parse_payload(payload)?;
    update_status_bar(ctx, &p.cwd).await;
    Ok(json!({"success": true}))
}

// ---------------------------------------------------------------------------
// GitHub command handlers
// ---------------------------------------------------------------------------

async fn get_github_token(ctx: &zem_addon_sdk::AddonContext) -> Option<String> {
    let settings = ctx.get_settings().await.unwrap_or(json!({}));
    settings
        .get("github_token")
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty())
        .map(String::from)
}

async fn handle_github_check_auth(
    _payload: Option<&str>,
    ctx: &mut zem_addon_sdk::AddonContext,
) -> Result<serde_json::Value, String> {
    let token = get_github_token(ctx).await;
    let status = github::github_check_auth(token)?;
    serde_json::to_value(status).map_err(|e| e.to_string())
}

async fn handle_github_list_prs(
    payload: Option<&str>,
    ctx: &mut zem_addon_sdk::AddonContext,
) -> Result<serde_json::Value, String> {
    let p: ListPrsPayload = parse_payload(payload)?;
    let token = get_github_token(ctx).await;
    let prs = github::github_list_prs(token, p.cwd, p.filter)?;
    serde_json::to_value(prs).map_err(|e| e.to_string())
}

async fn handle_github_get_pr_details(
    payload: Option<&str>,
    ctx: &mut zem_addon_sdk::AddonContext,
) -> Result<serde_json::Value, String> {
    let p: PrNumberPayload = parse_payload(payload)?;
    let token = get_github_token(ctx).await;
    let pr = github::github_get_pr_details(token, p.cwd, p.pr_number)?;
    serde_json::to_value(pr).map_err(|e| e.to_string())
}

async fn handle_github_create_pr(
    payload: Option<&str>,
    ctx: &mut zem_addon_sdk::AddonContext,
) -> Result<serde_json::Value, String> {
    let p: CreatePrPayload = parse_payload(payload)?;
    let token = get_github_token(ctx).await;
    let pr = github::github_create_pull_request(token, p.cwd, p.title, p.body, p.head, p.base)?;
    serde_json::to_value(pr).map_err(|e| e.to_string())
}

async fn handle_github_merge_pr(
    payload: Option<&str>,
    ctx: &mut zem_addon_sdk::AddonContext,
) -> Result<serde_json::Value, String> {
    let p: MergePrPayload = parse_payload(payload)?;
    let token = get_github_token(ctx).await;
    github::github_merge_pull_request(token, p.cwd, p.pr_number, p.method)
}

async fn handle_github_close_pr(
    payload: Option<&str>,
    ctx: &mut zem_addon_sdk::AddonContext,
) -> Result<serde_json::Value, String> {
    let p: PrNumberPayload = parse_payload(payload)?;
    let token = get_github_token(ctx).await;
    github::github_close_pull_request(token, p.cwd, p.pr_number)
}

async fn handle_github_add_pr_comment(
    payload: Option<&str>,
    ctx: &mut zem_addon_sdk::AddonContext,
) -> Result<serde_json::Value, String> {
    let p: PrCommentPayload = parse_payload(payload)?;
    let token = get_github_token(ctx).await;
    github::github_add_pr_comment(token, p.cwd, p.pr_number, p.body)
}

async fn handle_github_list_issues(
    payload: Option<&str>,
    ctx: &mut zem_addon_sdk::AddonContext,
) -> Result<serde_json::Value, String> {
    let p: ListIssuesPayload = parse_payload(payload)?;
    let token = get_github_token(ctx).await;
    let issues = github::github_list_issues(token, p.cwd, p.state)?;
    serde_json::to_value(issues).map_err(|e| e.to_string())
}

async fn handle_github_list_workflows(
    payload: Option<&str>,
    ctx: &mut zem_addon_sdk::AddonContext,
) -> Result<serde_json::Value, String> {
    let p: CwdPayload = parse_payload(payload)?;
    let token = get_github_token(ctx).await;
    let workflows = github::github_list_workflows(token, p.cwd)?;
    serde_json::to_value(workflows).map_err(|e| e.to_string())
}

async fn handle_github_list_workflow_runs(
    payload: Option<&str>,
    ctx: &mut zem_addon_sdk::AddonContext,
) -> Result<serde_json::Value, String> {
    let p: WorkflowRunsPayload = parse_payload(payload)?;
    let token = get_github_token(ctx).await;
    let runs = github::github_list_workflow_runs(token, p.cwd, p.per_page)?;
    serde_json::to_value(runs).map_err(|e| e.to_string())
}
