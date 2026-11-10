use std::sync::Arc;

use axum::extract::{Extension, Path};
use axum::http::StatusCode;
use axum::routing::{delete, get, post, put};
use axum::{Json, Router};
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use super::api_types::{validate_name, ApiResponse, ListResponse};
use super::context::AppContext;
use super::guard::{check_workspace_access, Permission};
use super::helpers::{bad_request, not_found, Result};
use super::middleware::AuthUser;

use crate::types::{Workspace, WorkspaceRole, WorkspaceUser};

/// Workspace augmented with the calling user's role in it.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct WorkspaceDetail {
    #[serde(flatten)]
    pub workspace: Workspace,
    pub role: String,
    /// Derived from the focused project: the project stores its own focused tab.
    pub focused_tab_id: Option<i32>,
    /// Derived from the focused tab: the tab stores its own focused pane.
    pub focused_pane_id: Option<i32>,
}

pub fn router(ctx: Arc<AppContext>) -> Router<()> {
    Router::new()
        .route("/", get(list_workspaces).post(create_workspace))
        .route("/{id}", get(get_workspace).delete(delete_workspace))
        .route("/{id}/rename", put(rename_workspace))
        .route("/{id}/base-directory", put(set_workspace_base_directory))
        .route("/{id}/focus", put(set_workspace_focus))
        .route("/{id}/lock", post(lock_workspace))
        .route("/{id}/unlock", post(unlock_workspace))
        .route("/{id}/clone", post(clone_workspace))
        .route(
            "/{id}/users",
            get(list_workspace_users).post(add_workspace_user),
        )
        .route("/{id}/users/{user_id}", delete(remove_workspace_user))
        .layer(Extension(ctx))
}

async fn list_workspaces(
    Extension(ctx): Extension<Arc<AppContext>>,
    auth: AuthUser,
) -> Result<Json<ApiResponse<ListResponse<Workspace>>>> {
    let workspaces = ctx.db.list_user_workspaces(&auth.uuid).await?;

    Ok(Json(ApiResponse {
        data: ListResponse { items: workspaces },
    }))
}

async fn create_workspace(
    Extension(ctx): Extension<Arc<AppContext>>,
    auth: AuthUser,
    Json(body): Json<CreateWorkspaceRequest>,
) -> Result<(StatusCode, Json<ApiResponse<Workspace>>)> {
    validate_name(&body.name).map_err(bad_request)?;
    let owner_id = &auth.uuid;

    let workspace = ctx
        .db
        .create_workspace(&body.name, owner_id, body.base_directory.as_deref())
        .await?;

    // Every new workspace starts with a default project so the user lands on
    // something to work with; the project's first tab is auto-created server-side.
    let project = crate::types::Project::new("untitled".to_string(), workspace.id);
    let _ = ctx.db.upsert_project(&project).await?;

    tracing::info!(
        workspace_id = workspace.id,
        name = %workspace.name,
        user = %auth.username,
        "workspace created"
    );

    Ok((StatusCode::CREATED, Json(ApiResponse { data: workspace })))
}

async fn get_workspace(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(id): Path<i32>,
    auth: AuthUser,
) -> Result<Json<ApiResponse<WorkspaceDetail>>> {
    let ws_ctx = check_workspace_access(&ctx, id, &auth, &Permission::Read).await?;

    let workspace = ctx
        .db
        .get_workspace(id)
        .await?
        .ok_or_else(|| not_found("workspace not found"))?;

    let role = match ws_ctx.user_role {
        WorkspaceRole::Owner => "owner",
        WorkspaceRole::Editor => "editor",
        WorkspaceRole::Viewer => "viewer",
    };

    // Focus is stored on the items themselves: the project remembers its tab
    // and the tab remembers its pane.
    let focused_tab_id = match workspace.focused_project_id {
        Some(project_id) => ctx
            .db
            .get_project(project_id)
            .await?
            .and_then(|project| project.focused_tab_id),
        None => None,
    };
    let focused_pane_id = match focused_tab_id {
        Some(tab_id) => ctx
            .db
            .get_tab(tab_id)
            .await?
            .and_then(|tab| tab.focused_pane_id),
        None => None,
    };

    Ok(Json(ApiResponse {
        data: WorkspaceDetail {
            workspace,
            role: role.to_string(),
            focused_tab_id,
            focused_pane_id,
        },
    }))
}

async fn delete_workspace(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(id): Path<i32>,
    auth: AuthUser,
) -> Result<StatusCode> {
    check_workspace_access(&ctx, id, &auth, &Permission::Manage).await?;

    ctx.db.delete_workspace(id).await?;

    // Clean up workspace-scoped action state to prevent unbounded growth.
    ctx.addon_manager.clear_workspace_actions(id).await;

    tracing::info!(
        workspace_id = id,
        user = %auth.username,
        "workspace deleted"
    );

    let event_payload = serde_json::json!({ "workspace_id": id });
    ctx.broadcast_event("workspace_deleted", &event_payload, Some(id));

    Ok(StatusCode::NO_CONTENT)
}

async fn rename_workspace(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(id): Path<i32>,
    auth: AuthUser,
    Json(body): Json<RenameWorkspaceRequest>,
) -> Result<StatusCode> {
    validate_name(&body.name).map_err(bad_request)?;
    check_workspace_access(&ctx, id, &auth, &Permission::Write).await?;

    ctx.db.rename_workspace(id, &body.name).await?;
    tracing::info!(workspace_id = id, name = %body.name, user = %auth.username, "workspace renamed");
    Ok(StatusCode::OK)
}

#[derive(Deserialize, ToSchema)]
pub struct SetWorkspaceBaseDirectoryRequest {
    pub base_directory: Option<String>,
}

async fn set_workspace_base_directory(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(id): Path<i32>,
    auth: AuthUser,
    Json(body): Json<SetWorkspaceBaseDirectoryRequest>,
) -> Result<StatusCode> {
    check_workspace_access(&ctx, id, &auth, &Permission::Write).await?;

    ctx.db
        .set_workspace_base_directory(id, body.base_directory.as_deref())
        .await?;
    tracing::info!(
        workspace_id = id,
        base_directory = body.base_directory.as_deref().unwrap_or(""),
        user = %auth.username,
        "workspace base directory set"
    );
    Ok(StatusCode::OK)
}

async fn set_workspace_focus(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(id): Path<i32>,
    auth: AuthUser,
    Json(body): Json<SetWorkspaceFocusRequest>,
) -> Result<StatusCode> {
    check_workspace_access(&ctx, id, &auth, &Permission::Write).await?;

    let current = ctx
        .db
        .get_workspace(id)
        .await?
        .ok_or_else(|| not_found("workspace not found"))?;

    if let Some(project_id) = body.focused_project_id {
        if current.focused_project_id != Some(project_id) {
            ctx.db.set_focused_project(id, Some(project_id)).await?;
            tracing::info!(
                workspace_id = id,
                project_id = project_id,
                user = %auth.username,
                "workspace project focused"
            );
            let event_payload = serde_json::json!({ "workspace_id": id, "project_id": project_id });
            ctx.broadcast_event("project_focused", &event_payload, Some(id));
            // Notify addons of the new CWD for reactive status updates (e.g. git_branch).
            // Use the fully resolved CWD (project cwd → base_directory → workspace
            // base_directory) so addons see the same directory the file watcher uses.
            let cwd = super::helpers::resolve_project_cwd(&ctx.db, project_id)
                .await
                .unwrap_or_default();
            ctx.addon_manager
                .fire_app_event(
                    "cwd_changed",
                    &serde_json::json!({
                        "pane_id": 0,
                        "cwd": cwd,
                        "workspace_id": id,
                        "project_id": project_id,
                    }),
                )
                .await;

            // Update the file watcher if anyone is connected to this workspace.
            if ctx.presence.has_connections(id).await {
                let resolved = super::helpers::resolve_project_cwd(&ctx.db, project_id)
                    .await
                    .unwrap_or_default();
                if !resolved.is_empty() {
                    ctx.file_watcher.update_cwd(id, &resolved).await;
                }
            }
        }
    }
    // Focus is stored on the item it points at: the project stores its tab and
    // the tab stores its pane.
    let focused_tab_id = match current.focused_project_id {
        Some(project_id) => ctx
            .db
            .get_project(project_id)
            .await?
            .and_then(|project| project.focused_tab_id),
        None => None,
    };
    if let Some(tab_id) = body.focused_tab_id {
        if focused_tab_id != Some(tab_id) {
            if let Some(tab) = ctx.db.get_tab(tab_id).await? {
                let tab_project = ctx.db.get_project(tab.project_id).await?;
                if tab_project.map(|project| project.workspace_id) == Some(id) {
                    ctx.db.set_focused_tab(tab.project_id, Some(tab_id)).await?;
                    let event_payload =
                        serde_json::json!({ "workspace_id": id, "tab_id": tab_id });
                    ctx.broadcast_event("tab_focused", &event_payload, Some(id));
                }
            }
        }
    }
    if let Some(pane_id) = body.focused_pane_id {
        if let Some(pane) = ctx.db.get_pane(pane_id).await? {
            if let Some(tab) = ctx.db.get_tab(pane.tab_id).await? {
                let tab_project = ctx.db.get_project(tab.project_id).await?;
                if tab_project.map(|project| project.workspace_id) == Some(id) {
                    if tab.focused_pane_id != Some(pane_id) {
                        ctx.db.set_focused_pane(pane.tab_id, Some(pane_id)).await?;
                        let event_payload =
                            serde_json::json!({ "workspace_id": id, "pane_id": pane_id });
                        ctx.broadcast_event("pane_focused", &event_payload, Some(id));
                    }

                    // Focusing a pane is also the acknowledgement for work
                    // completed while it was out of view. Clear `done` even
                    // when the tab already points at this pane (for example
                    // after a reload restored focus).
                    if ctx.db.clear_pane_done_status(pane_id).await? {
                        let event_payload = serde_json::json!({
                            "pane_id": pane_id,
                            "tab_id": tab.id,
                            "workspace_id": id,
                        });
                        ctx.broadcast_event("pane_updated", &event_payload, Some(id));
                    }
                }
            }
        }
    }
    Ok(StatusCode::OK)
}

async fn lock_workspace(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(id): Path<i32>,
    auth: AuthUser,
) -> Result<StatusCode> {
    check_workspace_access(&ctx, id, &auth, &Permission::Manage).await?;

    ctx.db.lock_workspace(id).await?;
    tracing::info!(workspace_id = id, user = %auth.username, "workspace locked");
    Ok(StatusCode::OK)
}

async fn unlock_workspace(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(id): Path<i32>,
    auth: AuthUser,
) -> Result<StatusCode> {
    check_workspace_access(&ctx, id, &auth, &Permission::Manage).await?;

    ctx.db.unlock_workspace(id).await?;
    tracing::info!(workspace_id = id, user = %auth.username, "workspace unlocked");
    Ok(StatusCode::OK)
}

/// Clone a workspace (duplicate its projects, tabs, and panes into a new workspace).
#[utoipa::path(post, path = "/api/workspace/{id}/clone", tag = "workspaces",
    responses((status = 201, body = ApiResponse<serde_json::Value>), (status = 404))
)]
pub async fn clone_workspace(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(id): Path<i32>,
    auth: AuthUser,
) -> Result<(StatusCode, Json<ApiResponse<serde_json::Value>>)> {
    check_workspace_access(&ctx, id, &auth, &Permission::Manage).await?;

    let new_id =
        crate::commands::clone::clone_workspace_by_id(&ctx.db, &ctx.addon_manager, id)
            .await
            .map_err(|e| {
                super::helpers::internal_error(format!("Failed to clone workspace: {}", e))
            })?;

    let new_workspace = ctx
        .db
        .get_workspace(new_id)
        .await?
        .ok_or_else(|| not_found("cloned workspace not found"))?;

    tracing::info!(
        workspace_id = new_id,
        cloned_from = id,
        name = %new_workspace.name,
        user = %auth.username,
        "workspace cloned"
    );

    Ok((
        StatusCode::CREATED,
        Json(ApiResponse {
            data: serde_json::json!({ "id": new_id }),
        }),
    ))
}

async fn list_workspace_users(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(id): Path<i32>,
    auth: AuthUser,
) -> Result<Json<ApiResponse<ListResponse<WorkspaceUser>>>> {
    check_workspace_access(&ctx, id, &auth, &Permission::Read).await?;

    let mut users = ctx.db.list_workspace_users(id).await?;
    for user in users.iter_mut() {
        user.online = ctx.presence.is_online(id, &user.user_id).await;
    }
    Ok(Json(ApiResponse {
        data: ListResponse { items: users },
    }))
}

#[derive(Deserialize, ToSchema)]
pub struct AddWorkspaceUserRequest {
    pub user_id: String,
    pub role: String,
}

async fn add_workspace_user(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(id): Path<i32>,
    auth: AuthUser,
    Json(body): Json<AddWorkspaceUserRequest>,
) -> Result<StatusCode> {
    check_workspace_access(&ctx, id, &auth, &Permission::Manage).await?;

    ctx.db
        .add_workspace_user(id, &body.user_id, &body.role)
        .await?;
    tracing::info!(
        workspace_id = id,
        user_id = %body.user_id,
        role = %body.role,
        actor = %auth.username,
        "workspace user added"
    );
    Ok(StatusCode::CREATED)
}

async fn remove_workspace_user(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path((id, user_id)): Path<(i32, String)>,
    auth: AuthUser,
) -> Result<StatusCode> {
    check_workspace_access(&ctx, id, &auth, &Permission::Manage).await?;

    ctx.db.remove_workspace_user(id, &user_id).await?;
    tracing::info!(
        workspace_id = id,
        user_id = %user_id,
        actor = %auth.username,
        "workspace user removed"
    );
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize, ToSchema)]
pub struct CreateWorkspaceRequest {
    pub name: String,
    pub base_directory: Option<String>,
}

#[derive(Deserialize, ToSchema)]
pub struct RenameWorkspaceRequest {
    pub name: String,
}

#[derive(Deserialize, ToSchema)]
pub struct SetWorkspaceFocusRequest {
    pub focused_project_id: Option<i32>,
    pub focused_tab_id: Option<i32>,
    pub focused_pane_id: Option<i32>,
}
