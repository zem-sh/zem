use serde_json::json;

use crate::git;
use crate::github;
use crate::status;
use crate::types::*;

async fn get_github_token(ctx: &zem_addon_sdk::AddonContext) -> Option<String> {
    let settings = ctx.get_settings().await.unwrap_or(json!({}));
    settings
        .get("github_token")
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty())
        .map(String::from)
}

pub async fn handle_get_status(payload: Option<&str>) -> Result<serde_json::Value, String> {
    let p: CwdPayload = parse_payload(payload)?;
    let status = git::git_status(p.cwd)?;
    serde_json::to_value(status).map_err(|e| e.to_string())
}

pub async fn handle_stage_file(payload: Option<&str>) -> Result<serde_json::Value, String> {
    let p: FilePayload = parse_payload(payload)?;
    git::git_add(p.cwd, p.file)?;
    Ok(json!({"success": true}))
}

pub async fn handle_unstage_file(payload: Option<&str>) -> Result<serde_json::Value, String> {
    let p: FilePayload = parse_payload(payload)?;
    git::git_reset(p.cwd, p.file)?;
    Ok(json!({"success": true}))
}

pub async fn handle_stage_all(payload: Option<&str>) -> Result<serde_json::Value, String> {
    let p: CwdPayload = parse_payload(payload)?;
    git::git_add_all(p.cwd)?;
    Ok(json!({"success": true}))
}

pub async fn handle_unstage_all(payload: Option<&str>) -> Result<serde_json::Value, String> {
    let p: CwdPayload = parse_payload(payload)?;
    git::git_reset_all(p.cwd)?;
    Ok(json!({"success": true}))
}

pub async fn handle_discard_file(payload: Option<&str>) -> Result<serde_json::Value, String> {
    let p: FilePayload = parse_payload(payload)?;
    git::git_discard_file_changes(p.cwd, p.file)?;
    Ok(json!({"success": true}))
}

pub async fn handle_commit(payload: Option<&str>) -> Result<serde_json::Value, String> {
    let p: CommitPayload = parse_payload(payload)?;
    git::git_commit(p.cwd, p.message)?;
    Ok(json!({"success": true}))
}

pub async fn handle_get_log(payload: Option<&str>) -> Result<serde_json::Value, String> {
    let p: LogPayload = parse_payload(payload)?;
    let log = git::git_log(p.cwd, p.limit, p.skip)?;
    serde_json::to_value(log).map_err(|e| e.to_string())
}

pub async fn handle_get_diff(payload: Option<&str>) -> Result<serde_json::Value, String> {
    let p: DiffPayload = parse_payload(payload)?;
    let diff = git::git_diff_file(p.cwd, p.file, p.staged)?;
    serde_json::to_value(diff).map_err(|e| e.to_string())
}

pub async fn handle_get_diff_stats(payload: Option<&str>) -> Result<serde_json::Value, String> {
    let p: CwdPayload = parse_payload(payload)?;
    let stats = git::git_status_diff_stats(p.cwd)?;
    serde_json::to_value(stats).map_err(|e| e.to_string())
}

pub async fn handle_create_branch(payload: Option<&str>) -> Result<serde_json::Value, String> {
    let p: CreateBranchPayload = parse_payload(payload)?;
    git::git_create_branch(p.cwd, p.name, p.from)?;
    Ok(json!({"success": true}))
}

pub async fn handle_checkout_branch(payload: Option<&str>) -> Result<serde_json::Value, String> {
    let p: BranchPayload = parse_payload(payload)?;
    let result = git::git_checkout(p.cwd, p.branch)?;
    serde_json::to_value(result).map_err(|e| e.to_string())
}

pub async fn handle_checkout_branch_from_status(
    payload: Option<&str>,
    ctx: &mut zem_addon_sdk::AddonContext,
) -> Result<serde_json::Value, String> {
    let p: serde_json::Value = serde_json::from_str(payload.unwrap_or("{}"))
        .map_err(|e| format!("invalid payload: {}", e))?;
    let branch = p.get("format").and_then(|v| v.as_str()).unwrap_or("");
    if branch.is_empty() {
        return Err("branch name is required".to_string());
    }

    let cwd = status::get_cwd()?;
    if cwd.is_empty() {
        return Err("no working directory".to_string());
    }

    let result = git::git_checkout(cwd.clone(), branch.to_string())?;
    status::update_status_bar(ctx, &cwd).await;
    serde_json::to_value(result).map_err(|e| e.to_string())
}

pub async fn handle_delete_branch(payload: Option<&str>) -> Result<serde_json::Value, String> {
    let p: BranchPayload = parse_payload(payload)?;
    git::git_delete_branch(p.cwd, p.branch)?;
    Ok(json!({"success": true}))
}

pub async fn handle_list_branches(payload: Option<&str>) -> Result<serde_json::Value, String> {
    let p: CwdPayload = parse_payload(payload)?;
    let branches = git::git_branches(p.cwd)?;
    serde_json::to_value(branches).map_err(|e| e.to_string())
}

pub async fn handle_push(payload: Option<&str>) -> Result<serde_json::Value, String> {
    let p: RemotePayload = parse_payload(payload)?;
    let remote = p.remote.unwrap_or_else(|| "origin".to_string());
    git::git_push(p.cwd, p.branch, remote)?;
    Ok(json!({"success": true}))
}

pub async fn handle_pull(payload: Option<&str>) -> Result<serde_json::Value, String> {
    let p: RemotePayload = parse_payload(payload)?;
    let remote = p.remote.unwrap_or_else(|| "origin".to_string());
    git::git_pull(p.cwd, p.branch, remote)?;
    Ok(json!({"success": true}))
}

pub async fn handle_fetch(payload: Option<&str>) -> Result<serde_json::Value, String> {
    let p: RemotePayload = parse_payload(payload)?;
    git::git_fetch(p.cwd, p.remote)?;
    Ok(json!({"success": true}))
}

pub async fn handle_get_stashes(payload: Option<&str>) -> Result<serde_json::Value, String> {
    let p: CwdPayload = parse_payload(payload)?;
    let stashes = git::git_get_stashes(p.cwd)?;
    serde_json::to_value(stashes).map_err(|e| e.to_string())
}

pub async fn handle_create_stash(payload: Option<&str>) -> Result<serde_json::Value, String> {
    let p: StashPayload = parse_payload(payload)?;
    git::git_create_stash(p.cwd, p.message, p.include_untracked, p.files)?;
    Ok(json!({"success": true}))
}

pub async fn handle_pop_stash(payload: Option<&str>) -> Result<serde_json::Value, String> {
    let p: StashIndexPayload = parse_payload(payload)?;
    git::git_pop_stash(p.cwd, Some(p.index))?;
    Ok(json!({"success": true}))
}

pub async fn handle_drop_stash(payload: Option<&str>) -> Result<serde_json::Value, String> {
    let p: StashIndexPayload = parse_payload(payload)?;
    git::git_drop_stash(p.cwd, p.index)?;
    Ok(json!({"success": true}))
}

pub async fn handle_refresh_status(
    payload: Option<&str>,
    ctx: &mut zem_addon_sdk::AddonContext,
) -> Result<serde_json::Value, String> {
    let p: RefreshPayload = parse_payload(payload)?;
    status::update_status_bar(ctx, &p.cwd).await;
    Ok(json!({"success": true}))
}

pub async fn handle_open_vc_pane(_payload: Option<&str>) -> Result<serde_json::Value, String> {
    Ok(json!({"success": true}))
}

pub async fn handle_github_check_auth(
    _payload: Option<&str>,
    ctx: &mut zem_addon_sdk::AddonContext,
) -> Result<serde_json::Value, String> {
    let token = get_github_token(ctx).await;
    let status = github::github_check_auth(token)?;
    serde_json::to_value(status).map_err(|e| e.to_string())
}

pub async fn handle_github_list_prs(
    payload: Option<&str>,
    ctx: &mut zem_addon_sdk::AddonContext,
) -> Result<serde_json::Value, String> {
    let p: ListPrsPayload = parse_payload(payload)?;
    let token = get_github_token(ctx).await;
    let prs = github::github_list_prs(token, p.cwd, p.filter)?;
    serde_json::to_value(prs).map_err(|e| e.to_string())
}

pub async fn handle_github_get_pr_details(
    payload: Option<&str>,
    ctx: &mut zem_addon_sdk::AddonContext,
) -> Result<serde_json::Value, String> {
    let p: PrNumberPayload = parse_payload(payload)?;
    let token = get_github_token(ctx).await;
    let pr = github::github_get_pr_details(token, p.cwd, p.pr_number)?;
    serde_json::to_value(pr).map_err(|e| e.to_string())
}

pub async fn handle_github_create_pr(
    payload: Option<&str>,
    ctx: &mut zem_addon_sdk::AddonContext,
) -> Result<serde_json::Value, String> {
    let p: CreatePrPayload = parse_payload(payload)?;
    let token = get_github_token(ctx).await;
    let pr = github::github_create_pull_request(token, p.cwd, p.title, p.body, p.head, p.base)?;
    serde_json::to_value(pr).map_err(|e| e.to_string())
}

pub async fn handle_github_merge_pr(
    payload: Option<&str>,
    ctx: &mut zem_addon_sdk::AddonContext,
) -> Result<serde_json::Value, String> {
    let p: MergePrPayload = parse_payload(payload)?;
    let token = get_github_token(ctx).await;
    github::github_merge_pull_request(token, p.cwd, p.pr_number, p.method)
}

pub async fn handle_github_close_pr(
    payload: Option<&str>,
    ctx: &mut zem_addon_sdk::AddonContext,
) -> Result<serde_json::Value, String> {
    let p: PrNumberPayload = parse_payload(payload)?;
    let token = get_github_token(ctx).await;
    github::github_close_pull_request(token, p.cwd, p.pr_number)
}

pub async fn handle_github_add_pr_comment(
    payload: Option<&str>,
    ctx: &mut zem_addon_sdk::AddonContext,
) -> Result<serde_json::Value, String> {
    let p: PrCommentPayload = parse_payload(payload)?;
    let token = get_github_token(ctx).await;
    github::github_add_pr_comment(token, p.cwd, p.pr_number, p.body)
}

pub async fn handle_github_list_issues(
    payload: Option<&str>,
    ctx: &mut zem_addon_sdk::AddonContext,
) -> Result<serde_json::Value, String> {
    let p: ListIssuesPayload = parse_payload(payload)?;
    let token = get_github_token(ctx).await;
    let issues = github::github_list_issues(token, p.cwd, p.state)?;
    serde_json::to_value(issues).map_err(|e| e.to_string())
}

pub async fn handle_github_list_workflows(
    payload: Option<&str>,
    ctx: &mut zem_addon_sdk::AddonContext,
) -> Result<serde_json::Value, String> {
    let p: CwdPayload = parse_payload(payload)?;
    let token = get_github_token(ctx).await;
    let workflows = github::github_list_workflows(token, p.cwd)?;
    serde_json::to_value(workflows).map_err(|e| e.to_string())
}

pub async fn handle_github_list_workflow_runs(
    payload: Option<&str>,
    ctx: &mut zem_addon_sdk::AddonContext,
) -> Result<serde_json::Value, String> {
    let p: WorkflowRunsPayload = parse_payload(payload)?;
    let token = get_github_token(ctx).await;
    let runs = github::github_list_workflow_runs(token, p.cwd, p.per_page)?;
    serde_json::to_value(runs).map_err(|e| e.to_string())
}
