use std::sync::Arc;

use axum::extract::{Path, Query};
use axum::http::StatusCode;
use axum::routing::{get, post, put};
use axum::{Extension, Json, Router};
use serde::Deserialize;
use utoipa::{IntoParams, ToSchema};

use super::api_types::{
    validate_name, ApiResponse, CreateProjectBody, ListResponse, UpdateProjectBody,
};
use super::context::AppContext;
use super::guard::{check_workspace_access, Permission};
use super::helpers::{bad_request, not_found, Result};
use super::middleware::AuthUser;

use crate::types::Project;

pub fn router() -> Router<()> {
    Router::new()
        .route("/", get(list_projects).post(create_project))
        .route(
            "/{id}",
            get(get_project).put(update_project).delete(delete_project),
        )
        .route("/{id}/clone", post(clone_project))
        .route("/{id}/focused-tab", put(set_focused_tab))
}

#[derive(Deserialize, IntoParams)]
pub struct ListParams {
    workspace_id: Option<i32>,
}

#[utoipa::path(get, path = "/api/project", tag = "projects",
    params(("workspace_id" = Option<i32>, Query)),
    responses((status = 200, body = ApiResponse<ListResponse<Project>>))
)]
pub async fn list_projects(
    Extension(ctx): Extension<Arc<AppContext>>,
    Query(params): Query<ListParams>,
    auth: AuthUser,
) -> Result<Json<ApiResponse<ListResponse<Project>>>> {
    let workspace_id = params.workspace_id.unwrap_or(0);
    if workspace_id > 0 {
        check_workspace_access(&ctx, workspace_id, &auth, &Permission::Read).await?;
    }
    let mut projects = if workspace_id > 0 {
        ctx.db.list_projects_by_workspace(workspace_id).await?
    } else {
        ctx.db.list_projects().await?
    };
    super::helpers::attach_resolved_cwd(&ctx.db, &mut projects).await;
    Ok(Json(ApiResponse {
        data: ListResponse { items: projects },
    }))
}

#[utoipa::path(post, path = "/api/project", tag = "projects",
    request_body = CreateProjectBody,
    responses((status = 201, body = ApiResponse<Project>))
)]
pub async fn create_project(
    Extension(ctx): Extension<Arc<AppContext>>,
    auth: AuthUser,
    Json(body): Json<CreateProjectBody>,
) -> Result<(StatusCode, Json<ApiResponse<Project>>)> {
    validate_name(&body.name).map_err(bad_request)?;
    let workspace_id = body.workspace_id.unwrap_or(0);
    if workspace_id > 0 {
        check_workspace_access(&ctx, workspace_id, &auth, &Permission::Write).await?;

        // Validate project cwd is within workspace base_directory
        if let Some(ref cwd) = body.cwd {
            let workspace = ctx
                .db
                .get_workspace(workspace_id)
                .await?
                .ok_or_else(|| not_found("workspace not found"))?;
            crate::util::path::validate_project_cwd(cwd, workspace.base_directory.as_deref())
                .map_err(|e| bad_request(e.to_string()))?;
        }

        // Validate project base_directory is within workspace base_directory
        if let Some(ref base_dir) = body.base_directory {
            let workspace = ctx
                .db
                .get_workspace(workspace_id)
                .await?
                .ok_or_else(|| not_found("workspace not found"))?;
            crate::util::path::validate_project_base(base_dir, workspace.base_directory.as_deref())
                .map_err(|e| bad_request(e.to_string()))?;
        }
    }
    let mut project = Project::new(body.name, workspace_id);
    project.cwd = body.cwd;
    project.base_directory = body.base_directory;
    project.icon = body.icon;
    project.color = body.color.filter(|c| !c.trim().is_empty());
    let mut project = ctx.db.upsert_project(&project).await?;
    super::helpers::attach_resolved_cwd_one(&ctx.db, &mut project).await;

    let event_payload = serde_json::json!({ "project_id": project.id, "name": project.name, "workspace_id": project.workspace_id });
    ctx.addon_manager
        .fire_app_event("project_created", &event_payload)
        .await;
    ctx.broadcast_event(
        "project_created",
        &event_payload,
        Some(project.workspace_id),
    );

    tracing::info!(
        project_id = project.id,
        name = %project.name,
        workspace_id = project.workspace_id,
        user = %auth.username,
        "project created"
    );

    Ok((StatusCode::CREATED, Json(ApiResponse { data: project })))
}

#[utoipa::path(get, path = "/api/project/{id}", tag = "projects",
    responses((status = 200, body = ApiResponse<Project>), (status = 404))
)]
pub async fn get_project(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(id): Path<i32>,
    auth: AuthUser,
) -> Result<Json<ApiResponse<Project>>> {
    let mut project = ctx
        .db
        .get_project(id)
        .await?
        .ok_or_else(|| not_found("project not found"))?;
    if project.workspace_id > 0 {
        check_workspace_access(&ctx, project.workspace_id, &auth, &Permission::Read).await?;
    }
    super::helpers::attach_resolved_cwd_one(&ctx.db, &mut project).await;
    Ok(Json(ApiResponse { data: project }))
}

#[utoipa::path(put, path = "/api/project/{id}", tag = "projects",
    request_body = UpdateProjectBody,
    responses((status = 200, body = ApiResponse<Project>), (status = 404))
)]
pub async fn update_project(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(id): Path<i32>,
    auth: AuthUser,
    Json(body): Json<UpdateProjectBody>,
) -> Result<Json<ApiResponse<Project>>> {
    if let Some(ref name) = body.name {
        validate_name(name).map_err(bad_request)?;
    }
    let original = ctx
        .db
        .get_project(id)
        .await?
        .ok_or_else(|| not_found("project not found"))?;
    if original.workspace_id > 0 {
        check_workspace_access(&ctx, original.workspace_id, &auth, &Permission::Write).await?;

        // Validate project cwd is within workspace base_directory
        if let Some(ref cwd) = body.cwd {
            let workspace = ctx
                .db
                .get_workspace(original.workspace_id)
                .await?
                .ok_or_else(|| not_found("workspace not found"))?;
            crate::util::path::validate_project_cwd(cwd, workspace.base_directory.as_deref())
                .map_err(|e| bad_request(e.to_string()))?;
        }

        // Validate project base_directory is within workspace base_directory
        if let Some(ref base_dir) = body.base_directory {
            let workspace = ctx
                .db
                .get_workspace(original.workspace_id)
                .await?
                .ok_or_else(|| not_found("workspace not found"))?;
            crate::util::path::validate_project_base(base_dir, workspace.base_directory.as_deref())
                .map_err(|e| bad_request(e.to_string()))?;
        }
    }

    let old_cwd = super::helpers::resolve_project_cwd(&ctx.db, id).await;

    let mut project = original.clone();
    if let Some(name) = body.name {
        project.name = name;
    }
    if let Some(cwd) = body.cwd {
        project.cwd = Some(cwd);
    }
    if let Some(base_dir) = body.base_directory {
        project.base_directory = Some(base_dir);
    }
    if let Some(icon) = body.icon {
        project.icon = Some(icon);
    }
    if let Some(color) = body.color {
        project.color = Some(color).filter(|c| !c.trim().is_empty());
    }
    if let Some(pinned) = body.pinned {
        project.pinned = pinned;
    }
    if let Some(active_env) = body.active_environment_id {
        project.active_environment_id = Some(active_env);
    }

    let mut project = ctx.db.upsert_project(&project).await?;
    super::helpers::attach_resolved_cwd_one(&ctx.db, &mut project).await;

    let event_payload = serde_json::json!({ "project_id": project.id, "name": project.name, "workspace_id": project.workspace_id });
    ctx.addon_manager
        .fire_app_event("project_updated", &event_payload)
        .await;
    ctx.broadcast_event(
        "project_updated",
        &event_payload,
        Some(project.workspace_id),
    );

    tracing::info!(
        project_id = project.id,
        name = %project.name,
        workspace_id = project.workspace_id,
        user = %auth.username,
        "project updated"
    );

    // If the effective working directory changed, fire a dedicated
    // `project_cwd_changed` event (distinct from the generic `project_updated`)
    // so addons like the current_dir / git status items can react live, and
    // retarget the file watcher. Only the workspace's focused project drives
    // these, since that's the directory addons display and watch.
    let new_cwd = super::helpers::resolve_project_cwd(&ctx.db, id).await;
    if old_cwd != new_cwd {
        let is_focused = ctx
            .db
            .get_workspace(project.workspace_id)
            .await
            .ok()
            .flatten()
            .map(|ws| ws.focused_project_id == Some(project.id))
            .unwrap_or(false);
        let cwd = new_cwd.unwrap_or_default();
        let cwd_payload = serde_json::json!({
            "project_id": project.id,
            "cwd": cwd,
            "workspace_id": project.workspace_id,
        });
        // Broadcast to frontend clients too so open project settings dialogs
        // (and any other UI showing the project's directory) update live.
        ctx.broadcast_event(
            "project_cwd_changed",
            &cwd_payload,
            Some(project.workspace_id),
        );
        if is_focused {
            ctx.addon_manager
                .fire_app_event("project_cwd_changed", &cwd_payload)
                .await;
            if ctx.presence.has_connections(project.workspace_id).await && !cwd.is_empty() {
                ctx.file_watcher
                    .update_cwd(project.workspace_id, &cwd)
                    .await;
            }
        }
    }

    Ok(Json(ApiResponse { data: project }))
}

#[utoipa::path(delete, path = "/api/project/{id}", tag = "projects",
    responses((status = 204), (status = 404))
)]
pub async fn delete_project(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(id): Path<i32>,
    auth: AuthUser,
) -> Result<StatusCode> {
    let project = ctx.db.get_project(id).await.ok().flatten();
    if let Some(ref p) = project {
        if p.workspace_id > 0 {
            check_workspace_access(&ctx, p.workspace_id, &auth, &Permission::Write).await?;
        }
    }
    let workspace_id = project.map(|p| p.workspace_id);
    ctx.db.delete_project(id).await?;

    let event_payload = serde_json::json!({ "project_id": id, "workspace_id": workspace_id });
    ctx.addon_manager
        .fire_app_event("project_deleted", &event_payload)
        .await;
    ctx.broadcast_event("project_deleted", &event_payload, workspace_id);

    tracing::info!(
        project_id = id,
        workspace_id = workspace_id.unwrap_or(0),
        user = %auth.username,
        "project deleted"
    );

    Ok(StatusCode::NO_CONTENT)
}

/// Clone a project into the same workspace (duplicate tabs, panes, environments, tasks).
#[utoipa::path(post, path = "/api/project/{id}/clone", tag = "projects",
    responses((status = 201, body = ApiResponse<serde_json::Value>), (status = 404))
)]
pub async fn clone_project(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(id): Path<i32>,
    auth: AuthUser,
) -> Result<(StatusCode, Json<ApiResponse<serde_json::Value>>)> {
    let project = ctx
        .db
        .get_project(id)
        .await?
        .ok_or_else(|| not_found("project not found"))?;
    if project.workspace_id > 0 {
        check_workspace_access(&ctx, project.workspace_id, &auth, &Permission::Write).await?;
    }

    let new_id = crate::commands::clone::clone_project_by_id(&ctx.db, &ctx.addon_manager, id)
        .await
        .map_err(|e| super::helpers::internal_error(format!("Failed to clone project: {}", e)))?;

    let new_project = ctx
        .db
        .get_project(new_id)
        .await?
        .ok_or_else(|| not_found("cloned project not found"))?;

    let event_payload = serde_json::json!({
        "project_id": new_project.id, "name": new_project.name, "workspace_id": new_project.workspace_id,
    });
    ctx.addon_manager
        .fire_app_event("project_created", &event_payload)
        .await;
    ctx.broadcast_event(
        "project_created",
        &event_payload,
        Some(new_project.workspace_id),
    );

    tracing::info!(
        project_id = new_project.id,
        cloned_from = id,
        name = %new_project.name,
        workspace_id = new_project.workspace_id,
        user = %auth.username,
        "project cloned"
    );

    Ok((
        StatusCode::CREATED,
        Json(ApiResponse {
            data: serde_json::json!({ "id": new_id }),
        }),
    ))
}

#[derive(Deserialize, ToSchema)]
pub struct SetFocusedTabRequest {
    pub tab_id: i32,
}

/// Persist the tab a project has focused. Focus lives on the project so
/// switching projects restores the tab the user left it on.
#[utoipa::path(put, path = "/api/project/{id}/focused-tab", tag = "projects",
    request_body = SetFocusedTabRequest,
    responses((status = 200), (status = 400), (status = 404))
)]
pub async fn set_focused_tab(
    Extension(ctx): Extension<Arc<AppContext>>,
    Path(id): Path<i32>,
    auth: AuthUser,
    Json(body): Json<SetFocusedTabRequest>,
) -> Result<StatusCode> {
    let project = ctx
        .db
        .get_project(id)
        .await?
        .ok_or_else(|| not_found("project not found"))?;
    if project.workspace_id > 0 {
        check_workspace_access(&ctx, project.workspace_id, &auth, &Permission::Write).await?;
    }
    let tab = ctx
        .db
        .get_tab(body.tab_id)
        .await?
        .ok_or_else(|| not_found("tab not found"))?;
    if tab.project_id != id {
        return Err(bad_request("tab does not belong to project"));
    }
    ctx.db.set_focused_tab(id, Some(body.tab_id)).await?;
    Ok(StatusCode::OK)
}
