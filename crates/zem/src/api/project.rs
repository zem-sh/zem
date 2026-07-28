use std::sync::Arc;

use axum::extract::{Path, Query};
use axum::http::StatusCode;
use axum::routing::get;
use axum::{Extension, Json, Router};
use serde::Deserialize;
use utoipa::IntoParams;

use super::api_types::{ApiResponse, CreateProjectBody, ListResponse, UpdateProjectBody, validate_name};
use super::context::AppContext;
use super::guard::{check_workspace_access, Permission};
use super::helpers::{bad_request, not_found, Result};
use super::middleware::AuthUser;

use crate::types::Project;

pub fn router() -> Router<()> {
    Router::new()
        .route("/", get(list_projects).post(create_project))
        .route("/{id}", get(get_project).put(update_project).delete(delete_project))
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
    let projects = if workspace_id > 0 {
        ctx.db.list_projects_by_workspace(workspace_id).await?
    } else {
        ctx.db.list_projects().await?
    };
    Ok(Json(ApiResponse { data: ListResponse { items: projects } }))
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
            let workspace = ctx.db.get_workspace(workspace_id).await?
                .ok_or_else(|| not_found("workspace not found"))?;
            crate::util::path::validate_project_cwd(cwd, workspace.base_directory.as_deref())
                .map_err(|e| bad_request(e.to_string()))?;
        }

        // Validate project base_directory is within workspace base_directory
        if let Some(ref base_dir) = body.base_directory {
            let workspace = ctx.db.get_workspace(workspace_id).await?
                .ok_or_else(|| not_found("workspace not found"))?;
            crate::util::path::validate_project_base(base_dir, workspace.base_directory.as_deref())
                .map_err(|e| bad_request(e.to_string()))?;
        }
    }
    let mut project = Project::new(body.name, workspace_id);
    project.cwd = body.cwd;
    project.base_directory = body.base_directory;
    project.icon = body.icon;
    let project = ctx.db.upsert_project(&project).await?;

    let event_payload = serde_json::json!({ "project_id": project.id, "name": project.name, "workspace_id": project.workspace_id });
    ctx.addon_manager.fire_app_event("project_created", &event_payload).await;
    ctx.broadcast_event("project_created", &event_payload, Some(project.workspace_id));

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
    let project = ctx.db.get_project(id).await?
        .ok_or_else(|| not_found("project not found"))?;
    if project.workspace_id > 0 {
        check_workspace_access(&ctx, project.workspace_id, &auth, &Permission::Read).await?;
    }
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
    let original = ctx.db.get_project(id).await?
        .ok_or_else(|| not_found("project not found"))?;
    if original.workspace_id > 0 {
        check_workspace_access(&ctx, original.workspace_id, &auth, &Permission::Write).await?;

        // Validate project cwd is within workspace base_directory
        if let Some(ref cwd) = body.cwd {
            let workspace = ctx.db.get_workspace(original.workspace_id).await?
                .ok_or_else(|| not_found("workspace not found"))?;
            crate::util::path::validate_project_cwd(cwd, workspace.base_directory.as_deref())
                .map_err(|e| bad_request(e.to_string()))?;
        }

        // Validate project base_directory is within workspace base_directory
        if let Some(ref base_dir) = body.base_directory {
            let workspace = ctx.db.get_workspace(original.workspace_id).await?
                .ok_or_else(|| not_found("workspace not found"))?;
            crate::util::path::validate_project_base(base_dir, workspace.base_directory.as_deref())
                .map_err(|e| bad_request(e.to_string()))?;
        }
    }

    let mut project = original.clone();
    if let Some(name) = body.name { project.name = name; }
    if let Some(cwd) = body.cwd { project.cwd = Some(cwd); }
    if let Some(base_dir) = body.base_directory { project.base_directory = Some(base_dir); }
    if let Some(icon) = body.icon { project.icon = Some(icon); }
    if let Some(pinned) = body.pinned { project.pinned = pinned; }
    if let Some(active_env) = body.active_environment_id { project.active_environment_id = Some(active_env); }

    let project = ctx.db.upsert_project(&project).await?;

    let event_payload = serde_json::json!({ "project_id": project.id, "name": project.name, "workspace_id": project.workspace_id });
    ctx.addon_manager.fire_app_event("project_updated", &event_payload).await;
    ctx.broadcast_event("project_updated", &event_payload, Some(project.workspace_id));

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
    ctx.addon_manager.fire_app_event("project_deleted", &event_payload).await;
    ctx.broadcast_event("project_deleted", &event_payload, workspace_id);

    Ok(StatusCode::NO_CONTENT)
}
