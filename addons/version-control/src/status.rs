use notify::{Config, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use serde_json::json;
use std::path::Path;
use std::sync::Mutex as StdMutex;
use std::time::Duration;

use crate::git;

static CURRENT_CWD: StdMutex<String> = StdMutex::new(String::new());
static GIT_WATCHER: StdMutex<Option<RecommendedWatcher>> = StdMutex::new(None);

pub fn get_cwd() -> Result<String, String> {
    CURRENT_CWD.lock().map(|c| c.clone()).map_err(|e| e.to_string())
}

pub fn set_cwd(cwd: &str) {
    let _ = CURRENT_CWD.lock().map(|mut c| *c = cwd.to_string());
}

pub fn setup_git_watcher(cwd: &str, ctx: &zem_addon_sdk::AddonContext) {
    let ctx = ctx.clone();
    let cwd = cwd.to_string();

    *GIT_WATCHER.lock().unwrap() = None;

    if !Path::new(&cwd).join(".git").exists() {
        return;
    }

    let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel();

    let mut watcher = match RecommendedWatcher::new(
        move |res: Result<notify::Event, notify::Error>| {
            if let Ok(event) = res {
                if matches!(event.kind, EventKind::Modify(_) | EventKind::Create(_) | EventKind::Remove(_)) {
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

    if watcher.watch(Path::new(&cwd), RecursiveMode::Recursive).is_err() {
        tracing::warn!("Failed to watch project directory: {} (may be too large)", cwd);
        return;
    }

    *GIT_WATCHER.lock().unwrap() = Some(watcher);

    tokio::spawn(async move {
        while rx.recv().await.is_some() {
            tokio::time::sleep(Duration::from_millis(300)).await;
            while rx.try_recv().is_ok() {}
            update_status_bar(&ctx, &cwd).await;
        }
    });
}

async fn set_action_simple(ctx: &zem_addon_sdk::AddonContext, id: &str, view: &[serde_json::Value]) {
    let _ = ctx.set_action(id, &json!({"view": view})).await;
}

async fn set_action_clickable(ctx: &zem_addon_sdk::AddonContext, id: &str, view: &[serde_json::Value]) {
    let _ = ctx.set_action(id, &json!({
        "view": view,
        "action": {"type": "click", "command": "open_version_control_pane"}
    })).await;
}

pub async fn set_idle_status(ctx: &zem_addon_sdk::AddonContext) {
    set_status_placeholder(ctx, "idle", "").await;
}

async fn set_status_placeholder(ctx: &zem_addon_sdk::AddonContext, branch_text: &str, remote_text: &str) {
    set_action_clickable(ctx, "git_branch", &[
        json!({"type": "icon", "value": "nerd:code-branch", "color": "#6B7280"}),
        json!({"type": "text", "value": branch_text, "color": "#6B7280"}),
    ]).await;
    set_action_clickable(ctx, "git_changes", &[
        json!({"type": "text", "value": "", "color": "#6B7280"}),
    ]).await;
    if remote_text.is_empty() {
        set_action_simple(ctx, "git_remote_status", &[
            json!({"type": "text", "value": "", "color": "#6B7280"}),
        ]).await;
    } else {
        set_action_simple(ctx, "git_remote_status", &[
            json!({"type": "icon", "value": "nerd:cloud", "color": "#6B7280"}),
            json!({"type": "text", "value": remote_text, "color": "#6B7280"}),
        ]).await;
    }
}

pub async fn update_status_bar(ctx: &zem_addon_sdk::AddonContext, cwd: &str) {
    if cwd.is_empty() {
        return;
    }

    set_cwd(cwd);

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

            let _ = ctx.set_action("git_branch", &json!({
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
            })).await;

            let mut changes_view: Vec<serde_json::Value> = Vec::new();
            if staged > 0 {
                changes_view.push(json!({"type": "icon", "value": "nerd:plus", "color": "#10B981"}));
                changes_view.push(json!({"type": "text", "value": staged.to_string(), "color": "#10B981"}));
            }
            if modified > 0 {
                if !changes_view.is_empty() {
                    changes_view.push(json!({"type": "text", "value": " ", "color": "#F59E0B"}));
                }
                changes_view.push(json!({"type": "icon", "value": "nerd:pencil", "color": "#F59E0B"}));
                changes_view.push(json!({"type": "text", "value": modified.to_string(), "color": "#F59E0B"}));
            }
            if untracked > 0 {
                if !changes_view.is_empty() {
                    changes_view.push(json!({"type": "text", "value": " ", "color": "#6B7280"}));
                }
                changes_view.push(json!({"type": "icon", "value": "nerd:question", "color": "#6B7280"}));
                changes_view.push(json!({"type": "text", "value": untracked.to_string(), "color": "#6B7280"}));
            }
            if staged == 0 && modified == 0 && untracked == 0 {
                changes_view.push(json!({"type": "icon", "value": "nerd:check", "color": "#10B981"}));
                changes_view.push(json!({"type": "text", "value": "clean", "color": "#10B981"}));
            }

            set_action_clickable(ctx, "git_changes", &changes_view).await;

            // Remote status: ahead/behind
            let mut remote_view: Vec<serde_json::Value> = Vec::new();
            let has_upstream = status.ahead > 0 || status.behind > 0;
            if status.ahead > 0 {
                remote_view.push(json!({"type": "icon", "value": "nerd:cloud-upload-alt", "color": "#F59E0B"}));
                remote_view.push(json!({"type": "text", "value": format!("↑{}", status.ahead), "color": "#F59E0B"}));
            }
            if status.behind > 0 {
                if !remote_view.is_empty() {
                    remote_view.push(json!({"type": "text", "value": " ", "color": "#6B7280"}));
                }
                remote_view.push(json!({"type": "icon", "value": "nerd:cloud-download-alt", "color": "#3B82F6"}));
                remote_view.push(json!({"type": "text", "value": format!("↓{}", status.behind), "color": "#3B82F6"}));
            }
            if !has_upstream && !branches.is_empty() {
                remote_view.push(json!({"type": "icon", "value": "nerd:cloud", "color": "#6B7280"}));
                remote_view.push(json!({"type": "text", "value": "no upstream", "color": "#6B7280"}));
            }
            if remote_view.is_empty() {
                remote_view.push(json!({"type": "icon", "value": "nerd:cloud", "color": "#6B7280"}));
                remote_view.push(json!({"type": "text", "value": "synced", "color": "#6B7280"}));
            }

            set_action_clickable(ctx, "git_remote_status", &remote_view).await;
        }
        Err(_) => {
            set_status_placeholder(ctx, "no repo", "no repo").await;
        }
    }
}
